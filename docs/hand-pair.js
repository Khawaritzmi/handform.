import * as THREE from 'three';

export const HAND_POSE_KEYS=['joints','preset','finger','rotation','yaw','pitch','contactSelection','contactActive','contactReached'];
export function handPose(state){return Object.fromEntries(HAND_POSE_KEYS.filter(k=>state[k]!==undefined).map(k=>[k,structuredClone(state[k])]));}
export function rigSnapshot(actor){return {hand:actor.trackedHand,bones:Object.fromEntries(Object.entries(actor.bones).map(([name,b])=>[name,b.quaternion.toArray()])),orientation:actor.orientation.quaternion.toArray(),modelPosition:actor.model.position.toArray(),modelScale:actor.model.scale.toArray(),pivotScale:actor.pivot.scale.toArray(),pivotRotation:actor.pivot.rotation.z,pivotEuler:actor.pivot.rotation.toArray(),pivotPosition:actor.pivot.position.toArray()};}
export function handExportLabels(state,source){
  if(source.tracked){const first=source.snapshot.hand||state.hand;return [{hand:first,source:'captured'},...(state.handCount===2?[{hand:source.snapshot.other?.hand||(first==='left'?'right':'left'),source:source.snapshot.other?'captured':'mirrored-copy'}]:[])];}
  return [{hand:state.hand,joints:structuredClone(state.joints),rotation:state.rotation,yaw:state.yaw||0,pitch:state.pitch||0},...(state.handCount===2?[{hand:state.hand==='left'?'right':'left',joints:structuredClone(state.otherHand?.joints||state.joints),rotation:state.otherHand?.rotation??state.rotation,yaw:state.otherHand?.yaw||0,pitch:state.otherHand?.pitch||0}]:[])];
}
export function restoreRig(actor,saved,scale=1,roll=0){for(const [name,q]of Object.entries(saved.bones))actor.bones[name]?.quaternion.fromArray(q);actor.orientation.quaternion.fromArray(saved.orientation);actor.model.position.fromArray(saved.modelPosition);actor.model.scale.fromArray(saved.modelScale);actor.pivot.scale.fromArray(saved.pivotScale).multiplyScalar(scale);if(saved.pivotEuler)actor.pivot.rotation.fromArray(saved.pivotEuler);else actor.pivot.rotation.set(0,0,saved.pivotRotation);actor.pivot.rotation.z+=roll;actor.pivot.position.fromArray(saved.pivotPosition||[0,0,0]).multiplyScalar(scale);}
export async function createCompanion(studio){
  const actor=Object.create(Object.getPrototypeOf(studio));actor.isActor=true;actor.scene=studio.scene;actor.markers=[];actor.guideGroup=new THREE.Group();studio.scene.add(actor.guideGroup);await actor.load();actor.pivot.visible=false;actor.guideGroup.visible=false;return actor;
}
export function applyHandPair(studio,state){
  const both=state.handCount===2&&!!studio.second;studio.handCount=both?2:1;
  if(studio.second){studio.second.pivot.visible=both;studio.second.guideGroup.visible=both&&!!state.guides;}
  if(!both){studio.pivot.position.set(0,0,0);return;}
  const other={...state,...handPose(state.otherHand||state),hand:state.hand==='left'?'right':'left',handCount:1};
  studio.second.applyActor(other);const spacing=Math.max(2.5,Math.min(5.5,Number(state.pairSpacing)||3.2));
  const order=state.pairOrder==='right-first'?-1:1;
  studio.pivot.position.set((state.hand==='left'?spacing/2:-spacing/2)*order,0,0);studio.second.pivot.position.set(-studio.pivot.position.x,0,0);studio.scene.updateMatrixWorld(true);
}
export function handBounds(studio){
  studio.scene.updateMatrixWorld(true);const result=new THREE.Box3();
  for(const actor of [studio,studio.second])if(actor?.pivot.visible!==false&&actor?.mesh){actor.mesh.skeleton.update();actor.mesh.computeBoundingBox();result.union(actor.mesh.boundingBox.clone().applyMatrix4(actor.mesh.matrixWorld));}
  return result;
}
export function fitHands(studio,margin=1.17){
  const bounds=handBounds(studio),center=bounds.getCenter(new THREE.Vector3()),direction=studio.camera.position.clone().sub(studio.controls.target).normalize();if(direction.lengthSq()<.1)direction.set(0,0,-1);
  const right=new THREE.Vector3().crossVectors(studio.camera.up,direction).normalize(),up=new THREE.Vector3().crossVectors(direction,right).normalize(),tanV=Math.tan(studio.camera.fov*Math.PI/360),tanH=tanV*studio.camera.aspect;let distance=0;
  for(const x of [bounds.min.x,bounds.max.x])for(const y of [bounds.min.y,bounds.max.y])for(const z of [bounds.min.z,bounds.max.z]){const v=new THREE.Vector3(x,y,z).sub(center),depth=v.dot(direction);distance=Math.max(distance,Math.abs(v.dot(right))/tanH+depth,Math.abs(v.dot(up))/tanV+depth);}
  studio.controls.target.copy(center);studio.camera.position.copy(center).addScaledVector(direction,Math.max(3,distance*margin));studio.controls.update();studio.dirty=true;
}
export function exportPairZoom(studio,originalZoom){
  const bounds=handBounds(studio);studio.camera.updateMatrixWorld(true);let extent=1;
  for(const x of [bounds.min.x,bounds.max.x])for(const y of [bounds.min.y,bounds.max.y])for(const z of [bounds.min.z,bounds.max.z]){const p=new THREE.Vector3(x,y,z).project(studio.camera);extent=Math.max(extent,Math.abs(p.x)/.9,Math.abs(p.y)/.9);}
  return originalZoom/extent;
}
