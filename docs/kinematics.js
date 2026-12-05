import * as THREE from './vendor/three.module.js';
import {limitThumb} from './thumb.js';
import {limitFinger,LONG_FINGERS} from './fingers.js';

const RAD=Math.PI/180;
const v3=()=>new THREE.Vector3();
const rotation=(axis,degrees)=>new THREE.Quaternion().setFromAxisAngle(axis,degrees*RAD);

export class HandKinematics{
  constructor({chains,rest,axes,thumbAxes,mesh,wrist}){
    this.data={};this.thumbAxes=thumbAxes;
    this.root=wrist.matrixWorld.clone();
    const positions=mesh.geometry.getAttribute('position');
    const skinIndex=mesh.geometry.getAttribute('skinIndex'),skinWeight=mesh.geometry.getAttribute('skinWeight');
    const jointNames=mesh.skeleton.bones.map(b=>b.name);
    for(const [finger,chain]of Object.entries(chains)){
      const tip=chain.at(-1),tipWorld=tip.getWorldPosition(v3()),distal=chain.at(-2).getWorldPosition(v3());
      const direction=tipWorld.clone().sub(distal).normalize();
      // Use the visible fingertip cap, rather than a joint inside the mesh.
      let furthest=-Infinity;const candidates=[];
      const digitNames=new Set(chain.map(b=>b.name));
      for(let i=0;i<positions.count;i++){
        let influence=0;for(let j=0;j<4;j++)if(digitNames.has(jointNames[skinIndex.array[i*4+j]]))influence+=skinWeight.array[i*4+j];
        if(influence<.75)continue;
        const p=v3().fromBufferAttribute(positions,i).applyMatrix4(mesh.matrixWorld);
        if(p.distanceTo(tipWorld)>.026)continue;
        const projection=p.clone().sub(tipWorld).dot(direction);
        candidates.push({p,projection});furthest=Math.max(furthest,projection);
      }
      const cap=candidates.filter(c=>c.projection>furthest-.00075);
      const end=cap.reduce((sum,c)=>sum.add(c.p),v3()).divideScalar(cap.length||1);
      const tipOffset=end.applyMatrix4(tip.matrixWorld.clone().invert());
      const inverse=chain[1].getWorldQuaternion(new THREE.Quaternion()).invert();
      const baseDirection=chain[2].getWorldPosition(v3()).sub(chain[1].getWorldPosition(v3()));
      const neutralSide=finger==='thumb'?0:Math.atan2(baseDirection.z,-baseDirection.y)/RAD;
      this.data[finger]={
        rest:chain.map(b=>({position:rest.get(b).position.clone(),quaternion:rest.get(b).quaternion.clone(),scale:rest.get(b).scale.clone()})),
        flex:chain.map(b=>axes.get(b).clone()),
        side:new THREE.Vector3(1,0,0).applyQuaternion(inverse),neutralSide,tipOffset,
        cupSide:new THREE.Vector3(1,0,0).applyQuaternion(chain[0].getWorldQuaternion(new THREE.Quaternion()).invert())
      };
    }
  }

  transforms(finger,input,age='adult'){
    const data=this.data[finger],values=finger==='thumb'?limitThumb(input,-1,false):limitFinger(finger,input,false);
    const transforms=data.rest.map(r=>({position:r.position.clone(),quaternion:r.quaternion.clone(),scale:r.scale.clone()}));
    if(finger==='thumb'){
      const [sweep,lift,opposition,mcp,ip]=values,a=this.thumbAxes;
      transforms[0].quaternion.multiply(rotation(a.sweep,sweep)).multiply(rotation(a.lift,lift)).multiply(rotation(a.shaft,32*opposition/100));
      transforms[1].quaternion.multiply(rotation(a.hinge,mcp));transforms[2].quaternion.multiply(rotation(a.hinge,ip));
    }else{
      if(values.length===5)transforms[0].quaternion.multiply(rotation(data.cupSide,values[4]*.5)).multiply(rotation(data.flex[0],values[4])).multiply(rotation(new THREE.Vector3(0,0,1),-values[4]*.6));
      // Splay about a fixed anatomical palm normal, then flex about the carried
      // hinge. Camera rotation and handedness never change these local axes.
      transforms[1].quaternion.multiply(rotation(data.side,values[3]+data.neutralSide));
      for(let i=1;i<=3;i++)transforms[i].quaternion.multiply(rotation(data.flex[i],values[i-1]));
    }
    const start=finger==='thumb'?0:1;
    for(let i=start;i<start+3;i++){
      if(age==='child'){if(i>start)transforms[i].position.multiplyScalar(.88);transforms[i].scale.multiply(new THREE.Vector3(1.025,1.025,.97));}
      if(age==='elder')transforms[i].scale.multiply(new THREE.Vector3(i===start?1.04:.96,i===start?1.04:.96,1.005));
    }
    return transforms;
  }

  evaluate(finger,values,age='adult'){
    const transforms=this.transforms(finger,values,age),matrix=this.root.clone(),points=[],matrices=[];
    for(const t of transforms){matrix.multiply(new THREE.Matrix4().compose(t.position,t.quaternion,t.scale));points.push(v3().setFromMatrixPosition(matrix));matrices.push(matrix.clone());}
    const tip=this.data[finger].tipOffset.clone().applyMatrix4(matrix);
    const direction=tip.clone().sub(points.at(-2)).normalize();
    return {tip,direction,points,matrices};
  }

  apply(chains,joints,age){
    for(const [finger,chain]of Object.entries(chains)){
      const transforms=this.transforms(finger,joints[finger],age);
      transforms.forEach((t,i)=>{chain[i].position.copy(t.position);chain[i].quaternion.copy(t.quaternion);chain[i].scale.copy(t.scale);});
    }
  }
}

function linearSolve(matrix,rhs){
  const n=rhs.length,a=matrix.map((row,i)=>[...row,rhs[i]]);
  for(let c=0;c<n;c++){
    let pivot=c;for(let r=c+1;r<n;r++)if(Math.abs(a[r][c])>Math.abs(a[pivot][c]))pivot=r;
    [a[c],a[pivot]]=[a[pivot],a[c]];
    if(Math.abs(a[c][c])<1e-12)return null;
    const scale=a[c][c];for(let j=c;j<=n;j++)a[c][j]/=scale;
    for(let r=0;r<n;r++)if(r!==c){const f=a[r][c];for(let j=c;j<=n;j++)a[r][j]-=f*a[c][j];}
  }
  return a.map(row=>row[n]);
}

// Bounded Levenberg–Marquardt solver. All movement is produced by the actual
// joint chain; no fingertip, bone length, or mesh vertex is translated to cheat.
function optimize(initial,normalize,residual,iterations=80){
  let x=normalize(initial),r=residual(x),cost=r.reduce((s,v)=>s+v*v,0),damping=.3;
  for(let iteration=0;iteration<iterations;iteration++){
    const columns=[];
    for(let j=0;j<x.length;j++){
      const shifted=[...x];shifted[j]+=.35;
      const xp=normalize(shifted),difference=xp[j]-x[j];
      if(Math.abs(difference)<.00001){shifted[j]=x[j]-.35;const xm=normalize(shifted);const rm=residual(xm);columns.push(r.map((v,i)=>(v-rm[i])/.35));}
      else{const rp=residual(xp);columns.push(r.map((v,i)=>(rp[i]-v)/difference));}
    }
    const n=x.length,jtj=Array.from({length:n},()=>Array(n).fill(0)),rhs=Array(n).fill(0);
    for(let i=0;i<n;i++){
      rhs[i]=-columns[i].reduce((sum,v,k)=>sum+v*r[k],0);
      for(let j=0;j<n;j++)jtj[i][j]=columns[i].reduce((sum,v,k)=>sum+v*columns[j][k],0)+(i===j?damping:0);
    }
    const delta=linearSolve(jtj,rhs);if(!delta)break;
    const next=normalize(x.map((v,i)=>v+Math.max(-12,Math.min(12,delta[i]))));
    const nr=residual(next),nc=nr.reduce((s,v)=>s+v*v,0);
    if(nc<cost){x=next;r=nr;if(cost-nc<1e-8)break;cost=nc;damping=Math.max(.00001,damping*.5);}
    else{damping=Math.min(10000,damping*4);if(damping>=10000)break;}
  }
  return {values:x,cost};
}

export function solveFingertipContact(rig,state,selection){
  const fingers=['thumb',...LONG_FINGERS].filter(f=>selection.includes(f));
  if(fingers.length<2)return {ok:false,reason:'Select at least two fingers.'};
  const layout=[];let count=0;for(const f of fingers){const size=['thumb','ring','pinky'].includes(f)?5:4;layout.push({finger:f,start:count,size});count+=size;}
  const flatten=joints=>layout.flatMap(({finger})=>finger==='thumb'?limitThumb(joints[finger],-1,false):limitFinger(finger,joints[finger],false));
  const normalize=x=>layout.flatMap(({finger,start,size})=>finger==='thumb'?limitThumb(x.slice(start,start+size),-1,false):limitFinger(finger,x.slice(start,start+size),false));
  const asJoints=x=>Object.fromEntries(layout.map(({finger,start,size})=>[finger,x.slice(start,start+size)]));
  const isMulti=fingers.length>2;
  const offsets=fingers.map((f,i)=>{
    // Caps have volume: several tips form a small touching cluster instead of
    // being pushed through a single mathematical point inside each other.
    if(!isMulti)return new THREE.Vector3(0,0,(i===0?-1:1)*(fingers.includes('thumb')?.0004:.004));
    const digits=fingers.filter(f=>f!=='thumb'),index=digits.indexOf(f);
    if(f==='thumb')return new THREE.Vector3(-.004,.003,0);
    return new THREE.Vector3(0,-.002*Math.sin(Math.PI*(index+.5)/digits.length),(index-(digits.length-1)/2)*.008);
  });
  const preferred={thumb:[28,18,65,25,25],index:[40,65,45,-5],middle:[45,70,50,0],ring:[45,70,50,8,12],pinky:[45,70,50,10,20]};
  const neutral=flatten(preferred);
  const residual=x=>{
    const poses=layout.map(({finger,start,size})=>rig.evaluate(finger,x.slice(start,start+size),state.age));
    const center=poses.reduce((v,p,i)=>v.add(p.tip).sub(offsets[i]),v3()).divideScalar(fingers.length);
    const out=[];
    poses.forEach((p,i)=>{out.push(...p.tip.clone().sub(center).sub(offsets[i]).multiplyScalar(1000).toArray());});
    for(let i=0;i<x.length;i++)out.push((x[i]-neutral[i])*.006);
    layout.forEach(({finger,start})=>{if(finger!=='thumb')out.push((x[start+2]-.7*x[start+1])*.025);});
    if(fingers.length===2){const dot=poses[0].direction.dot(poses[1].direction);out.push(Math.max(0,dot+.1)*3);}
    return out;
  };
  const seeds=[flatten(state.joints),neutral];
  if(fingers.includes('thumb')){
    for(const thumb of [[45,5,80,40,35],[15,25,70,10,15],[50,10,90,55,40]])seeds.push(flatten({...preferred,thumb}));
  }
  for(const pattern of [[65,25,15],[10,90,60],[85,40,25],[40,0,0]]){
    const seed={...preferred};
    LONG_FINGERS.forEach((f,i)=>seed[f]=[...pattern,[-12,-2,8,12][i],i>1?(i===2?16:24):0]);
    seed.thumb=[40,18,70,30,25];seeds.push(flatten(seed));
  }
  let best;
  for(const seed of seeds){const result=optimize(seed,normalize,residual);if(!best||result.cost<best.cost)best=result;}
  const joints={...state.joints,...asJoints(best.values)};
  const poses=fingers.map(f=>rig.evaluate(f,joints[f],state.age));
  const center=poses.reduce((v,p,i)=>v.add(p.tip).sub(offsets[i]),v3()).divideScalar(fingers.length);
  const error=Math.max(...poses.map((p,i)=>p.tip.distanceTo(center.clone().add(offsets[i]))));
  return {ok:error<.003,joints,error,center:center.toArray(),fingers};
}

export function solveFingerHeart(rig,state){
  const index=rig.evaluate('index',state.joints.index,state.age);
  const target=index.tip.clone().addScaledVector(index.direction,-.012).add(new THREE.Vector3(-.006,0,0));
  const normalize=x=>limitThumb(x,-1,false);
  const residual=x=>{
    const tip=rig.evaluate('thumb',x,state.age).tip;
    return [...tip.sub(target).multiplyScalar(1000).toArray(),...x.map((v,i)=>(v-[25,15,70,30,10][i])*.005)];
  };
  let best;
  for(const seed of [state.joints.thumb,[25,15,70,30,10],[0,25,90,10,0]]){const result=optimize(seed,normalize,residual);if(!best||result.cost<best.cost)best=result;}
  return {...state.joints,thumb:best.values};
}
