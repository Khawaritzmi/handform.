import * as THREE from './vendor/three.module.js';
import {HandStudio} from './hand.js';
import {appearanceDefaults} from './hand-appearance.js';

export const LANDMARK_CHAINS={thumb:[1,2,3,4],index:[5,6,7,8],middle:[9,10,11,12],ring:[13,14,15,16],pinky:[17,18,19,20]};
export const HAND_CONNECTIONS=[[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],[9,13],[13,14],[14,15],[15,16],[13,17],[0,17],[17,18],[18,19],[19,20]];
const vector=p=>new THREE.Vector3(p.x,p.y,p.z);
const finiteLandmarks=points=>Array.isArray(points)&&points.length===21&&points.every(p=>[p.x,p.y,p.z].every(Number.isFinite));

export function palmBasis(points){
  const v=points[9].clone().sub(points[0]);
  const u=points[5].clone().sub(points[17]);
  if(v.lengthSq()<1e-10||u.lengthSq()<1e-10)return null;
  v.normalize();u.addScaledVector(v,-u.dot(v));
  if(u.lengthSq()<1e-10)return null;
  u.normalize();const n=new THREE.Vector3().crossVectors(u,v).normalize();
  return new THREE.Matrix4().makeBasis(u,v,n);
}

export function trackingPoints(world,normalized,aspect=1){
  if(finiteLandmarks(world))return world.map(p=>new THREE.Vector3(p.x,-p.y,-p.z));
  if(!finiteLandmarks(normalized))return null;
  return normalized.map(p=>new THREE.Vector3(p.x*aspect,-p.y,-p.z*aspect));
}

export class LiveRetargeter{
  constructor(studio){
    this.studio=studio;this.hasPose=false;
    const k=studio.kinematics,rest=[];
    rest[0]=new THREE.Vector3().setFromMatrixPosition(k.root);
    for(const [finger,indices]of Object.entries(LANDMARK_CHAINS)){
      const pose=k.evaluate(finger,finger==='thumb'?[0,0,0,0,0]:[0,0,0,0,0]);
      indices.forEach((id,i)=>rest[id]=pose.points[finger==='thumb'?i:i+1].clone());
    }
    this.restPoints=rest;this.restWrist=rest[0].clone();
  }

  update({world,normalized,hand='Right',mirror=false,smoothing=.5,timestamp=performance.now(),snap=false,aspect=1}){
    const s=this.studio,points=trackingPoints(world,normalized,aspect);
    if(!points)return false;
    const targetBasis=palmBasis(points);if(!targetBasis)return false;
    const appearance=s.appearance.trackedState||{...appearanceDefaults(),age:window.__handform?.state.age||'adult',skin:window.__handform?.state.skin||'#c89878'};
    const size=s.appearance.applyTracked(appearance);
    const left=hand==='Left',sign=left?-1:1;
    const rest=this.restPoints.map(p=>new THREE.Vector3(p.x,p.y,p.z*sign));
    const restBasis=palmBasis(rest);if(!restBasis)return false;
    const rotation=new THREE.Quaternion().setFromRotationMatrix(targetBasis.multiply(restBasis.transpose()));
    const dt=Math.max(.008,Math.min(.1,((timestamp-(this.lastTimestamp||timestamp-33))/1000)));
    const alpha=snap||!this.hasPose?1:1-Math.exp(-dt/(.015+Math.max(0,smoothing)*.16));
    const changedHand=this.lastHand!==hand;
    s.orientation.quaternion.slerp(rotation,changedHand?1:alpha);
    s.model.scale.set(1,1,sign);
    s.model.position.set(-this.restWrist.x,-this.restWrist.y,-this.restWrist.z*sign);
    s.pivot.scale.set((mirror?-1:1)*size,size,size);s.pivot.rotation.set(0,0,0);
    const oldPosition=s.pivot.position.clone();s.pivot.position.set(0,0,0);
    s.model.updateWorldMatrix(true,true);
    for(const [finger,indices]of Object.entries(LANDMARK_CHAINS)){
      const chain=s.chains[finger],start=finger==='thumb'?0:1;
      for(let i=0;i<3;i++){
        const bone=chain[start+i],child=chain[start+i+1],restBone=s.rest.get(bone);
        const direction=points[indices[i+1]].clone().sub(points[indices[i]]);
        if(direction.lengthSq()<1e-10)continue;
        direction.normalize();if(mirror)direction.x*=-1;
        bone.parent.updateWorldMatrix(true,false);
        direction.transformDirection(bone.parent.matrixWorld.clone().invert());
        const forward=child.position.clone().multiply(bone.scale).normalize().applyQuaternion(restBone.quaternion);
        const target=new THREE.Quaternion().setFromUnitVectors(forward,direction).multiply(restBone.quaternion);
        bone.quaternion.slerp(target,changedHand?1:alpha);
        bone.updateWorldMatrix(false,true);
      }
    }
    s.model.updateWorldMatrix(true,true);
    const bounds=new THREE.Box3();
    bounds.expandByPoint(s.bones.wrist.getWorldPosition(new THREE.Vector3()));
    for(const chain of Object.values(s.chains))for(const b of chain)bounds.expandByPoint(b.getWorldPosition(new THREE.Vector3()));
    const center=bounds.getCenter(new THREE.Vector3()).negate();
    s.pivot.position.copy(oldPosition).lerp(center,alpha);
    s.scene.updateMatrixWorld(true);s.dirty=true;
    this.lastHand=hand;this.lastTimestamp=timestamp;this.hasPose=true;
    s.trackedHand=hand.toLowerCase();
    return true;
  }
}

export class LiveHandRenderer{
  async load(canvas){
    this.studio=new HandStudio(canvas);
    const s=this.studio;await s.load();
    s.scene.background=new THREE.Color('#e4e2eb');
    s.material.color.set('#c89878');s.floor.visible=false;
    s.mesh.receiveShadow=false;s.mesh.castShadow=false;s.renderer.shadowMap.enabled=false;
    s.guideGroup.visible=false;s.grid.visible=false;
    this.retargeter=new LiveRetargeter(s);this.secondRetargeter=new LiveRetargeter(s.second);this.resetView();
    return this;
  }
  resetView(){const s=this.studio;s.controls.target.set(0,0,0);s.camera.position.set(0,.1,8.7);s.controls.update();if(s.handCount===2)s.fitHands();s.dirty=true;}
  update(data){const s=this.studio;s.handCount=1;s.second.pivot.visible=false;s.second.guideGroup.visible=false;return this.retargeter.update(data);}
  updateBoth(items){
    const s=this.studio,previous=s.handCount||1,valid=items.slice(0,2);if(!valid.length)return false;
    if(!this.retargeter.update(valid[0]))return false;
    const second=valid[1]&&this.secondRetargeter.update(valid[1]);s.second.pivot.visible=!!second;s.second.guideGroup.visible=false;s.handCount=second?2:1;
    if(second){
      const aspect=valid[0].aspect||1,scales=valid.map(data=>{const p=data.normalized;return p?1.65/Math.max(.08,Math.hypot((p[9].x-p[0].x)*aspect,p[9].y-p[0].y)):8;}),scale=(scales[0]+scales[1])/2;
      [s,s.second].forEach((actor,i)=>{const data=valid[i],w=data.normalized?.[0],current=actor.bones.wrist.getWorldPosition(new THREE.Vector3());if(w){const target=new THREE.Vector3((data.mirror ? .5-w.x : w.x-.5)*aspect*scale,(.5-w.y)*scale,0);actor.pivot.position.add(target.sub(current));}});
      s.scene.updateMatrixWorld(true);if(previous!==2)s.fitHands();
    }
    s.dirty=true;return true;
  }
  setAppearance(state){for(const actor of [this.studio,this.studio.second]){actor.appearance.trackedState={...state};actor.appearance.lastTrackedAge=null;}}
  resetTracking(){if(this.retargeter)this.retargeter.hasPose=false;if(this.secondRetargeter)this.secondRetargeter.hasPose=false;}
  pause(){this.studio?.renderer.setAnimationLoop(null);}
  resume(){const s=this.studio;if(!s)return;s.resize();s.renderer.setAnimationLoop(()=>{s.controls.update();if(s.dirty){s.renderer.render(s.scene,s.camera);s.dirty=false;}});}
  async exportImage(){return this.studio.exportPNG(1920,1920,false);}
}
