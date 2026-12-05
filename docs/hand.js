import * as THREE from 'three';
import { GLTFLoader } from './vendor/GLTFLoader.js';
import { OrbitControls } from './vendor/OrbitControls.js';
import { smoothSkinGeometry } from './subdivide.js';
import { HandKinematics, solveFingertipContact, solveFingerHeart } from './kinematics.js';
import { HandAppearance } from './hand-appearance.js';
import {createCompanion,applyHandPair,handBounds,fitHands,exportPairZoom} from './hand-pair.js';

export const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'];
const PREFIX = {thumb:'thumb',index:'index-finger',middle:'middle-finger',ring:'ring-finger',pinky:'pinky-finger'};
const RAD = Math.PI / 180;

export class HandStudio {
  constructor(canvas, onViewChange) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({canvas,antialias:true,alpha:true,preserveDrawingBuffer:true});
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.2;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(33,1,.05,100);
    this.controls = new OrbitControls(this.camera,canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = .09;
    this.controls.minDistance = 3;
    this.controls.maxDistance = 35;
    this.controls.maxPolarAngle = Math.PI * .95;
    this.controls.addEventListener('change', () => {
      this.dirty = true;
      onViewChange?.(Math.round(8.5 / this.camera.position.distanceTo(this.controls.target) * 100));
    });
    this.resetCamera();
    this.ambient = new THREE.HemisphereLight(0xfff6ed,0x665376,2);
    this.key = new THREE.DirectionalLight(0xffefdc,3.5);
    this.key.position.set(-3,5,5);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(2048,2048);
    Object.assign(this.key.shadow.camera,{left:-4,right:4,top:5,bottom:-4,near:.1,far:20});
    this.key.shadow.bias = -.0005;
    this.key.shadow.normalBias = .025;
    this.key.shadow.radius = 5;
    this.fill = new THREE.DirectionalLight(0xd7c5ff,1.2);
    this.fill.position.set(4,1,2);
    this.rim = new THREE.DirectionalLight(0xffffff,2.4);
    this.rim.position.set(1,3,-3);
    this.scene.add(this.ambient,this.key,this.fill,this.rim);
    this.floor = new THREE.Mesh(new THREE.PlaneGeometry(200,200),new THREE.ShadowMaterial({color:0x514454,opacity:.17}));
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.position.y = -1.95;
    this.floor.receiveShadow = true;
    this.scene.add(this.floor);
    this.grid = new THREE.GridHelper(14,28,0x9e93ad,0xb6acbf);
    this.grid.position.y = -1.945;
    this.grid.material.transparent = true;
    this.grid.material.opacity = .35;
    this.grid.visible = false;
    this.scene.add(this.grid);
    this.guideGroup = new THREE.Group();
    this.guideGroup.visible = false;
    this.scene.add(this.guideGroup);
    this.markers = [];
    this.raycaster = new THREE.Raycaster();
    this.dirty = true;
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas.parentElement);
    this.resize();
    this.renderer.setAnimationLoop(() => {
      this.controls.update();
      if (this.dirty) {this.updateGuides();this.renderer.render(this.scene,this.camera);this.dirty=false;}
    });
  }

  async load() {
    const gltf = await new GLTFLoader().loadAsync('./assets/right.glb');
    this.model = gltf.scene;
    this.model.updateMatrixWorld(true);
    this.bones = {};
    this.model.traverse(o => {if(o.isBone)this.bones[o.name]=o;if(o.isSkinnedMesh)this.mesh=o;});
    if (!this.mesh || Object.keys(this.bones).length < 25) throw new Error('The hand model is missing its joint rig.');
    // WebXR models have sibling joints. Restore an articulated hierarchy while
    // preserving world transforms and the original skin bind matrices.
    this.chains = {};
    const wrist = this.bones.wrist;
    for (const finger of FINGERS) {
      const suffixes = finger === 'thumb' ? ['metacarpal','phalanx-proximal','phalanx-distal','tip'] : ['metacarpal','phalanx-proximal','phalanx-intermediate','phalanx-distal','tip'];
      const chain = suffixes.map(s => this.bones[`${PREFIX[finger]}-${s}`]);
      wrist.attach(chain[0]);
      for(let i=1;i<chain.length;i++) chain[i-1].attach(chain[i]);
      this.chains[finger] = chain;
    }
    this.model.updateMatrixWorld(true);
    this.rest = new Map();
    this.axes = new Map();
    for (const bone of Object.values(this.bones)) {
      this.rest.set(bone,{position:bone.position.clone(),quaternion:bone.quaternion.clone(),scale:bone.scale.clone()});
      const worldQ=bone.getWorldQuaternion(new THREE.Quaternion());
      // The palm faces -X in the downloaded model. A hinge perpendicular to
      // the finger and the palm normal makes positive angles curl inward.
      const dir = bone.children.find(c=>c.isBone)?.getWorldPosition(new THREE.Vector3()).sub(bone.getWorldPosition(new THREE.Vector3())).normalize() || new THREE.Vector3(0,-1,0);
      const axis = new THREE.Vector3().crossVectors(dir,new THREE.Vector3(-1,0,0)).normalize();
      this.axes.set(bone,axis.applyQuaternion(worldQ.clone().invert()));
    }
    const thumbBase=this.chains.thumb[0];
    const thumbWorldQ=thumbBase.getWorldQuaternion(new THREE.Quaternion());
    const thumbDirection=this.chains.thumb[1].getWorldPosition(new THREE.Vector3()).sub(thumbBase.getWorldPosition(new THREE.Vector3())).normalize();
    const inverseThumbQ=thumbWorldQ.clone().invert();
    this.thumbAxes={
      sweep:new THREE.Vector3(-1,0,0).applyQuaternion(inverseThumbQ),
      lift:new THREE.Vector3().crossVectors(thumbDirection,new THREE.Vector3(-1,0,0)).normalize().applyQuaternion(inverseThumbQ),
      shaft:new THREE.Vector3(0,0,1),
      // WebXR's local X is the transverse hinge axis. Thumb flexion uses -X;
      // deriving it from the palm normal incorrectly makes the thumb droop.
      hinge:new THREE.Vector3(-1,0,0)
    };
    this.material = new THREE.MeshPhysicalMaterial({color:0xc89a7c,roughness:.63,metalness:0,clearcoat:.04,clearcoatRoughness:.7});
    this.mesh.material = this.material;
    const originalGeometry=this.mesh.geometry;
    this.mesh.geometry=smoothSkinGeometry(originalGeometry,2);
    originalGeometry.dispose();
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.geometry.computeVertexNormals();
    this.kinematics=new HandKinematics({chains:this.chains,rest:this.rest,axes:this.axes,thumbAxes:this.thumbAxes,mesh:this.mesh,wrist});
    this.pivot = new THREE.Group();
    this.orientation = new THREE.Group();
    this.orientation.quaternion.setFromRotationMatrix(new THREE.Matrix4().set(0,0,1,0, 0,-1,0,0, 1,0,0,0, 0,0,0,1));
    this.model.position.set(-.027,.025,-.001);
    this.orientation.scale.setScalar(18);
    this.orientation.add(this.model);
    this.pivot.add(this.orientation);
    this.scene.add(this.pivot);
    this.pivot.rotation.z = -.10;
    const ball = new THREE.SphereGeometry(.025,12,8);
    for (const finger of FINGERS) {
      for (const bone of this.chains[finger].slice(1,-1)) {
        const marker=new THREE.Mesh(ball,new THREE.MeshBasicMaterial({color:0x8260b3,depthTest:false,transparent:true,opacity:.9}));
        marker.renderOrder=10;marker.userData={finger,bone};
        this.markers.push(marker);this.guideGroup.add(marker);
      }
    }
    this.model.updateWorldMatrix(true,true);
    this.appearance=await HandAppearance.create(this);
    if(!this.isActor)this.second=await createCompanion(this);
    this.dirty=true;
  }

  applyActor(state) {
    if(!this.model) return;
    for (const [bone,rest] of this.rest) {bone.position.copy(rest.position);bone.quaternion.copy(rest.quaternion);bone.scale.copy(rest.scale);}
    this.kinematics.apply(this.chains,state.joints,state.age);
    const size=state.age==='child'?.88:1;
    this.pivot.scale.set(state.hand==='left'?-size:size,size,size);
    this.pivot.rotation.set(state.pitch||0,state.yaw||0,state.rotation??-.1);
    this.material.color.set(state.skin);
    this.material.roughness=state.age==='child'?.49:state.age==='elder'?.88:.63;
    const bump=this.getSkinTexture(state.age);
    this.material.bumpMap=bump;
    this.material.bumpScale=state.age==='elder'?.0018:state.age==='child'?.00015:.0006;
    this.material.needsUpdate=true;
    this.guideGroup.visible=state.guides;
    this.selectedFinger=state.finger;
    this.appearance?.apply(state);
    this.model.updateMatrixWorld(true);
    this.dirty=true;
  }

  apply(state){if(!this.model)return;const previous=this.handCount||1;this.applyActor(state);this.setLighting(state);this.setBackground(state);this.floor.visible=state.shadow;this.grid.visible=state.grid;applyHandPair(this,state);if(previous!==this.handCount)this.fitHands();this.scene.updateMatrixWorld(true);}
  handBounds(){return handBounds(this);}
  fitHands(){fitHands(this);}

  meetFingertips(state,selection){return solveFingertipContact(this.kinematics,state,selection);}
  fingerHeart(state){return solveFingerHeart(this.kinematics,state);}

  getSkinTexture(age) {
    this.skinTextures ||= {};
    if(this.skinTextures[age]) return this.skinTextures[age];
    const c=document.createElement('canvas');c.width=c.height=512;
    const ctx=c.getContext('2d');ctx.fillStyle='#888';ctx.fillRect(0,0,512,512);
    let seed=1469;const random=()=>{seed=(seed*16807)%2147483647;return(seed-1)/2147483646;};
    for(let i=0;i<18000;i++){const v=Math.floor(random()*65+95);ctx.fillStyle=`rgb(${v},${v},${v})`;ctx.fillRect(random()*512,random()*512,1,1);}
    if(age==='elder')for(let i=0;i<170;i++){const x=random()*512,y=random()*512;ctx.strokeStyle=`rgba(40,40,40,${.15+random()*.2})`;ctx.lineWidth=.4+random()*.6;ctx.beginPath();ctx.moveTo(x,y);ctx.quadraticCurveTo(x+9,y-6,x+20+random()*15,y+random()*4);ctx.stroke();}
    const texture=new THREE.CanvasTexture(c);texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
    this.skinTextures[age]=texture;return texture;
  }

  setLighting(state) {
    const light={day:{ambient:2,key:3.5,fill:1.2,rim:2.4,keyColor:0xffeedb,fillColor:0xddd4ff,sky:0xfff8ef,ground:0x6e5771,exposure:1.15},night:{ambient:.45,key:2.1,fill:1.7,rim:3,keyColor:0xa9c2ff,fillColor:0xc397ec,sky:0x9aafff,ground:0x251b3f,exposure:1},studio:{ambient:1.65,key:3,fill:2,rim:2.6,keyColor:0xffffff,fillColor:0xe6dfff,sky:0xffffff,ground:0x77707e,exposure:1.15}}[state.lighting];
    const power=state.intensity/100;
    this.ambient.intensity=light.ambient*power;this.ambient.color.set(light.sky);this.ambient.groundColor.set(light.ground);
    this.key.intensity=light.key*power;this.key.color.set(light.keyColor);
    const theta=state.direction*RAD;this.key.position.set(Math.sin(theta)*6,4.5,Math.cos(theta)*6);
    this.fill.intensity=light.fill*power;this.fill.color.set(light.fillColor);this.rim.intensity=light.rim*power;
    this.renderer.toneMappingExposure=light.exposure;
    this.floor.material.opacity=state.lighting==='night'?.3:.17;
  }

  setBackground(state) {
    if(state.backgroundImage && this.backgroundImage===state.backgroundImage && this.backgroundTexture){this.scene.background=this.backgroundTexture;return;}
    if(state.backgroundImage && this.backgroundImage!==state.backgroundImage){
      this.backgroundImage=state.backgroundImage;
      new THREE.TextureLoader().load(state.backgroundImage,texture=>{if(this.backgroundImage!==state.backgroundImage){texture.dispose();return;}this.backgroundTexture?.dispose();texture.colorSpace=THREE.SRGBColorSpace;this.backgroundTexture=texture;this.scene.background=texture;this.dirty=true;},undefined,()=>{this.scene.background=new THREE.Color(state.background);});
    } else if(!state.backgroundImage) {this.backgroundImage=null;this.scene.background=new THREE.Color(state.background);}
  }

  resize() {
    const {width,height}=this.canvas.parentElement.getBoundingClientRect();
    if(width<1||height<1)return;
    this.renderer.setSize(width,height,false);this.camera.aspect=width/height;this.camera.updateProjectionMatrix();this.dirty=true;
    if(this.handCount===2)this.fitHands();
  }
  resetCamera(view='palm') {
    this.controls.target.set(0,.06,0);
    const positions={palm:[.9,.45,-8.45],back:[-.9,.45,8.45],side:[8.45,.45,.5]};
    this.camera.position.set(...positions[view]);
    this.controls.update();this.dirty=true;
    if(this.handCount===2)this.fitHands();
  }
  zoom(factor) {this.camera.position.sub(this.controls.target).multiplyScalar(factor).add(this.controls.target);this.controls.update();this.dirty=true;}
  updateGuides(){if(this.second?.pivot.visible)this.second.updateGuides();if(!this.guideGroup.visible)return;this.pivot?.updateMatrixWorld(true);this.markers.forEach(marker=>{marker.userData.bone.getWorldPosition(marker.position);marker.material.color.set(marker.userData.finger===this.selectedFinger?0x7544b5:0x9382a5);marker.scale.setScalar(marker.userData.finger===this.selectedFinger?1.5:1);});}
  pickFinger(x,y){if(!this.guideGroup.visible)return null;const r=this.canvas.getBoundingClientRect();this.raycaster.setFromCamera(new THREE.Vector2((x-r.left)/r.width*2-1,-(y-r.top)/r.height*2+1),this.camera);return this.raycaster.intersectObjects(this.markers)[0]?.object.userData.finger;}

  renderThumbnail(pose) {
    const canvas=document.createElement('canvas');canvas.width=180;canvas.height=150;
    const ctx=canvas.getContext('2d');
    this.renderer.render(this.scene,this.camera);
    const size=this.renderer.getSize(new THREE.Vector2());
    ctx.drawImage(this.canvas,0,0,this.canvas.width,this.canvas.height,0,0,180,150);
    return canvas.toDataURL('image/png');
  }

  async exportPNG(width,height,transparent) {
    const renderer=this.renderer;
    const size=renderer.getSize(new THREE.Vector2()),pixelRatio=renderer.getPixelRatio(),aspect=this.camera.aspect;
    const bg=this.scene.background,shadow=this.floor.visible,grid=this.grid.visible,guides=this.guideGroup.visible;
    const otherGuides=this.second?.guideGroup.visible;
    const originalZoom=this.camera.zoom;
    try {
      renderer.setPixelRatio(1);renderer.setSize(width,height,false);
      this.camera.aspect=width/height;this.camera.updateProjectionMatrix();
      // Maintain vertical framing in portrait output, and fit the width too.
      this.camera.zoom=this.handCount===2?exportPairZoom(this,originalZoom):Math.min(1,(width/height)/.83)*originalZoom;this.camera.updateProjectionMatrix();
      this.grid.visible=false;this.guideGroup.visible=false;
      if(this.second)this.second.guideGroup.visible=false;
      if(transparent){this.scene.background=null;this.floor.visible=false;renderer.setClearColor(0,0);}
      renderer.render(this.scene,this.camera);
      this.camera.zoom=originalZoom;
      return await new Promise((resolve,reject)=>this.canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('Image could not be created.')),'image/png'));
    } finally {
      this.scene.background=bg;this.floor.visible=shadow;this.grid.visible=grid;this.guideGroup.visible=guides;
      if(this.second)this.second.guideGroup.visible=otherGuides;
      renderer.setPixelRatio(pixelRatio);renderer.setSize(size.x,size.y,false);this.camera.aspect=aspect;this.camera.zoom=originalZoom;this.camera.updateProjectionMatrix();this.dirty=true;
    }
  }
}
