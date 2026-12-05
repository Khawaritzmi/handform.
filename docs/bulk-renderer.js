import {Sphere,Vector3,TextureLoader,SRGBColorSpace} from 'three';
import {HandStudio} from './hand.js';
import {appearanceDefaults,appearanceSettings} from './hand-appearance.js';
import {handPose,rigSnapshot,restoreRig,handExportLabels} from './hand-pair.js';

const defaultState=()=>({rigVersion:3,joints:{thumb:[0,0,0,0,0],index:[0,0,0,0],middle:[0,0,0,0],ring:[0,0,0,0,0],pinky:[0,0,0,0,0]},finger:'index',preset:'custom',age:'adult',hand:'right',rotation:0,skin:'#c89878',lighting:'day',intensity:100,direction:-35,background:'#e4e2eb',backgroundImage:null,shadow:false,grid:false,guides:false,contactSelection:[],contactActive:false});
export function captureSource(){
  let studio,state,kind,title,gesture,tracked=false;
  if(window.__promptPose?.active){const p=window.__promptPose;if(p.busy)throw new Error('Wait for pose generation to finish.');if(!p.state)throw new Error('Create a pose before exporting a set.');tracked=p.viewMode==='tracked';studio=tracked?p.trackedRenderer?.studio:p.studio;state=structuredClone(p.state);kind=tracked?'prompt-mediapipe':'prompt';title=p.plan?.title||'Prompt pose';gesture=p.plan?.gesture;}
  else if(window.__liveHand?.active){const live=window.__liveHand;if(!live.lastResult||live.selectedIndex<0||!live.renderer?.retargeter?.hasPose)throw new Error('Capture a hand in Live Hand before exporting a set.');studio=live.renderer.studio;state=defaultState();state.hand=live.renderer.retargeter.lastHand==='Left'?'left':'right';kind='live';title='Captured hand';tracked=true;}
  else{if(!window.__handform?.studio?.model)throw new Error('Wait for the hand model to finish loading.');studio=window.__handform.studio;state=window.__handform.state;kind='studio';title=state.preset==='custom'?'Custom pose':state.preset;gesture=state.preset;}
  if(kind==='live')Object.assign(state,studio.appearance.current,{skin:studio.material.color.getHexString().padStart(7,'#')});
  Object.assign(state,appearanceSettings(state));if(tracked)state.handCount=studio.handCount||1;
  const direction=studio.camera.position.clone().sub(studio.controls.target);const yaw=Math.atan2(direction.x,-direction.z)*180/Math.PI,pitch=Math.asin(direction.y/direction.length())*180/Math.PI;
  const snapshot=tracked?rigSnapshot(studio):null;if(snapshot&&state.handCount===2)snapshot.other=rigSnapshot(studio.second);
  return {kind,title,gesture,state,tracked,snapshot,yaw:Math.max(-180,Math.min(180,yaw)),pitch:Math.max(-60,Math.min(60,pitch)),description:kind.startsWith('prompt')?window.__promptPose.plan?.description:undefined};
}

export class BulkRenderer{
  async load(canvas){this.studio=new HandStudio(canvas);await this.studio.load();this.studio.renderer.setAnimationLoop(null);this.studio.controls.enableDamping=false;this.studio.controls.enabled=false;this.textures=new Map();this.previewVersion=0;this.base={orientation:this.studio.orientation.quaternion.clone(),modelPosition:this.studio.model.position.clone(),modelScale:this.studio.model.scale.clone()};return this;}
  setSource(source){this.source=structuredClone(source);this.ageCache=new Map();const s=this.studio;s.orientation.quaternion.copy(this.base.orientation);s.model.position.copy(this.base.modelPosition);s.model.scale.copy(this.base.modelScale);s.pivot.position.set(0,0,0);s.second.orientation.quaternion.copy(this.base.orientation);s.second.model.position.copy(this.base.modelPosition);s.second.model.scale.copy(this.base.modelScale);s.second.pivot.position.set(0,0,0);}
  stateForAge(age){
    if(this.ageCache.has(age))return structuredClone(this.ageCache.get(age));
    const state={...appearanceDefaults(),...defaultState(),...structuredClone(this.source.state),age,backgroundImage:null,grid:false,guides:false};
    let contactReached=null;
    if(!this.source.tracked&&this.source.gesture==='heart'){
      state.joints=this.studio.fingerHeart(state);
      const index=this.studio.kinematics.evaluate('index',state.joints.index,age),target=index.tip.clone().addScaledVector(index.direction,-.012).add(new Vector3(-.006,0,0));
      contactReached=this.studio.kinematics.evaluate('thumb',state.joints.thumb,age).tip.distanceTo(target)<.003;
    }
    else if(!this.source.tracked&&state.contactActive&&state.contactSelection?.length>=2){const solved=this.studio.meetFingertips(state,state.contactSelection);state.joints=solved.joints;contactReached=solved.ok;}
    if(state.otherHand&&!this.source.tracked){const other={...state,...state.otherHand};if(other.preset==='heart')other.joints=this.studio.fingerHeart(other);else if(other.contactActive&&other.contactSelection?.length>=2)other.joints=this.studio.meetFingertips(other,other.contactSelection).joints;state.otherHand=handPose(other);}
    const result={state,contactReached};this.ageCache.set(age,result);return structuredClone(result);
  }
  apply(row,aspect=1){
    const s=this.studio,{state,contactReached}=this.stateForAge(row.age);if(row.handStyle)state.handStyle=row.handStyle;if(row.handCount)state.handCount=row.handCount;Object.assign(state,{rotation:(row.roll||0)*Math.PI/180,lighting:row.lighting,intensity:row.intensity,direction:row.direction,background:row.background,shadow:row.shadow});if(state.otherHand)state.otherHand.rotation=(state.otherHand.rotation||0)+state.rotation-(this.source.state.rotation||0);s.apply(state);
    if(this.source.tracked){const saved=this.source.snapshot,size=(row.age==='child'?.88:1)/(this.source.state.age==='child'?.88:1),roll=(row.roll||0)*Math.PI/180;restoreRig(s,saved,size,roll);if(state.handCount===2){if(saved.other)restoreRig(s.second,saved.other,size,roll);else{restoreRig(s.second,saved,size,roll);s.second.model.scale.z*=-1;s.second.model.position.z*=-1;s.pivot.position.set(-1.6,0,0);s.second.pivot.position.set(1.6,0,0);}}}
    s.renderer.shadowMap.enabled=row.shadow;s.mesh.castShadow=row.shadow;s.mesh.receiveShadow=row.shadow;
    s.scene.updateMatrixWorld(true);const bounds=s.handBounds(),sphere=bounds.getBoundingSphere(new Sphere());
    const vertical=s.camera.fov*Math.PI/180,horizontal=2*Math.atan(Math.tan(vertical/2)*aspect),distance=sphere.radius/Math.sin(Math.min(vertical,horizontal)/2)*1.35*row.distance/100;
    const yaw=row.yaw*Math.PI/180,pitch=row.pitch*Math.PI/180,center=sphere.center;
    s.camera.aspect=aspect;s.camera.position.set(center.x+Math.sin(yaw)*Math.cos(pitch)*distance,center.y+Math.sin(pitch)*distance,center.z-Math.cos(yaw)*Math.cos(pitch)*distance);s.controls.target.copy(center);s.camera.lookAt(center);s.camera.updateProjectionMatrix();s.dirty=true;
    return {...appearanceSettings(state),skin:state.skin,handCount:s.handCount||1,hands:handExportLabels(state,this.source),contactReached,camera:{position:s.camera.position.toArray(),target:center.toArray(),fov:s.camera.fov,distance},joints:this.source.tracked?undefined:structuredClone(state.joints)};
  }
  texture(url){
    if(!/^\/api\/backgrounds\/images\/[a-f0-9]{64}\.png$/.test(url))return Promise.reject(new Error('Invalid local background image.'));
    if(!this.textures.has(url)){
      if(this.textures.size>=24){const oldest=this.textures.keys().next().value;this.textures.get(oldest)?.texture?.dispose();this.textures.delete(oldest);}
      const entry={};entry.promise=new TextureLoader().loadAsync(url).then(texture=>{texture.colorSpace=SRGBColorSpace;entry.texture=texture;return texture;}).catch(()=>{this.textures.delete(url);throw new Error('A generated background is missing. Generate it again before exporting.');});this.textures.set(url,entry);
    }
    return this.textures.get(url).promise;
  }
  preview(row){
    const version=++this.previewVersion;this.studio.resize();const details=this.apply(row,this.studio.camera.aspect),s=this.studio;
    const render=texture=>{if(version!==this.previewVersion)return;if(texture)s.scene.background=texture;s.renderer.render(s.scene,s.camera);};
    if(row.backgroundImageURL){const entry=this.textures.get(row.backgroundImageURL);if(entry?.texture)render(entry.texture);else this.texture(row.backgroundImageURL).then(render).catch(error=>{if(version===this.previewVersion)this.onBackgroundError?.(error);});}
    else render();return details;
  }
  async image(row,size){++this.previewVersion;const texture=row.backgroundImageURL?await this.texture(row.backgroundImageURL):null;const details=this.apply(row,1);if(texture)this.studio.scene.background=texture;const blob=await this.studio.exportPNG(size,size,false);return {blob,details};}
}
