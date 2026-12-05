import * as THREE from 'three';

const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
function solve(matrix,rhs){
  const a=matrix.map((row,i)=>[...row,rhs[i]]);
  for(let i=0;i<rhs.length;i++){
    let pivot=i;for(let j=i+1;j<rhs.length;j++)if(Math.abs(a[j][i])>Math.abs(a[pivot][i]))pivot=j;
    [a[i],a[pivot]]=[a[pivot],a[i]];const d=a[i][i];if(Math.abs(d)<1e-12)throw new Error('Thumbnail surface could not be fitted.');
    for(let k=i;k<=rhs.length;k++)a[i][k]/=d;
    for(let j=0;j<rhs.length;j++)if(j!==i){const f=a[j][i];for(let k=i;k<=rhs.length;k++)a[j][k]-=f*a[i][k];}
  }
  return a.map(row=>row.at(-1));
}

// A smooth, broad plate for the thumb. A fitted height surface keeps the outline
// regular even where rays miss the rounded fingertip; vertices never collapse.
export function buildThumbnail(studio,n,state,options){
  const skin=studio.mesh.geometry,bedEnd=n.capLength-.0008,bedLength=n.capLength*.47,cuticle=bedEnd-bedLength,centerAlong=(cuticle+bedEnd)/2,l=bedLength/2,free=options.nailLength*.001*(state.age==='child'?.35:1),contactEnd=n.capLength-.004-centerAlong;
  const center=n.base.clone().addScaledVector(n.direction,centerAlong),surface=new THREE.Mesh(skin,new THREE.MeshBasicMaterial({side:THREE.DoubleSide})),ray=new THREE.Raycaster();
  const terminal=new Set(studio.chains.thumb.slice(-2).map(b=>studio.mesh.skeleton.bones.indexOf(b)));
  const hitAt=(x,y)=>{
    ray.set(center.clone().addScaledVector(n.across,x).addScaledVector(n.direction,y).addScaledVector(n.up,.035),n.up.clone().negate());
    return ray.intersectObject(surface,false).find(hit=>{let influence=0;for(const id of [hit.face.a,hit.face.b,hit.face.c])for(let k=0;k<4;k++)if(terminal.has(skin.attributes.skinIndex.array[id*4+k]))influence+=skin.attributes.skinWeight.array[id*4+k]/3;return influence>.55;});
  };
  const centerHit=hitAt(0,0);if(!centerHit)throw new Error('Thumbnail surface is missing.');
  let left=0,right=0;for(let x=.00025;x<=.012;x+=.00025){if(hitAt(-x,-l*.2))left=x;else break;}for(let x=.00025;x<=.012;x+=.00025){if(hitAt(x,-l*.2))right=x;else break;}
  const w=clamp(Math.min(left,right)*.76,.0043,.008),coords=[[0,0]],rings=9,segments=64;
  for(let ring=1;ring<=rings;ring++)for(let i=0;i<segments;i++){
    const a=i/segments*Math.PI*2,r=ring/rings,c=Math.cos(a),s=Math.sin(a);
    coords.push([w*Math.sign(c)*Math.pow(Math.abs(c),.72)*r,l*Math.sign(s)*Math.pow(Math.abs(s),.72)*r+(s>0?free*s*s*r:0)]);
  }
  const samples=[];for(const [x,y]of coords){const sy=Math.min(y,contactEnd),hit=hitAt(x,sy);if(hit)samples.push({x,y:sy,hit,z:hit.point.clone().sub(center).dot(n.up)});}
  const basis=(x,y)=>[1,x/w,y/l,(x/w)**2,(x/w)*(y/l),(y/l)**2],matrix=Array.from({length:6},()=>Array(6).fill(0)),rhs=Array(6).fill(0);
  for(const p of samples){const b=basis(p.x,p.y);for(let i=0;i<6;i++){rhs[i]+=b[i]*p.z;for(let j=0;j<6;j++)matrix[i][j]+=b[i]*b[j];}}
  for(let i=0;i<6;i++)matrix[i][i]+=1e-7;
  const coefficients=solve(matrix,rhs);coefficients[3]=Math.min(coefficients[3],-.0002);coefficients[5]=clamp(coefficients[5],-.0008,.0002);
  const height=(x,y)=>basis(x,y).reduce((sum,v,i)=>sum+v*coefficients[i],0),clearance=Math.max(0,...samples.map(p=>p.z-height(p.x,p.y)))+.00024;
  const positions=[],uv=[],skinIndices=[],skinWeights=[],indices=[];
  for(const [x,y]of coords){
    const sy=Math.min(y,contactEnd),slope=clamp((coefficients[2]+coefficients[4]*x/w+2*coefficients[5]*sy/l)/l,-.15,.15),z=height(x,sy)+clearance+(y-sy)*slope;
    const point=center.clone().addScaledVector(n.across,x).addScaledVector(n.direction,y).addScaledVector(n.up,z);positions.push(...point);uv.push((x/w+1)/2,(y+l)/(2*l+free));
    let anchor=samples[0],distance=Infinity;for(const sample of samples){const d=((sample.x-x)/w)**2+((sample.y-sy)/l)**2;if(d<distance){distance=d;anchor=sample;}}
    const tri=anchor.hit.face,p=skin.attributes.position,bary=new THREE.Vector3();THREE.Triangle.getBarycoord(anchor.hit.point,new THREE.Vector3().fromBufferAttribute(p,tri.a),new THREE.Vector3().fromBufferAttribute(p,tri.b),new THREE.Vector3().fromBufferAttribute(p,tri.c),bary);
    const weights=new Map();[tri.a,tri.b,tri.c].forEach((id,j)=>{for(let k=0;k<4;k++){const bone=skin.attributes.skinIndex.array[id*4+k],weight=skin.attributes.skinWeight.array[id*4+k]*bary.getComponent(j);weights.set(bone,(weights.get(bone)||0)+weight);}});
    const sorted=[...weights].filter(([,weight])=>weight>0).sort((a,b)=>b[1]-a[1]).slice(0,4),total=sorted.reduce((sum,[,v])=>sum+v,0);
    for(let k=0;k<4;k++){skinIndices.push(sorted[k]?.[0]||0);skinWeights.push((sorted[k]?.[1]||0)/total);}
  }
  for(let i=0;i<segments;i++){indices.push(0,1+i,1+(i+1)%segments);for(let ring=1;ring<rings;ring++){const a=1+(ring-1)*segments+i,b=1+(ring-1)*segments+(i+1)%segments,c=a+segments,d=b+segments;indices.push(a,c,b,b,c,d);}}
  const topCount=coords.length,topIndices=[...indices];
  for(let i=0;i<topCount;i++){const p=new THREE.Vector3().fromArray(positions,i*3).addScaledVector(n.up,-.0002);positions.push(...p);uv.push(uv[i*2],uv[i*2+1]);for(let k=0;k<4;k++){skinIndices.push(skinIndices[i*4+k]);skinWeights.push(skinWeights[i*4+k]);}}
  for(let i=0;i<topIndices.length;i+=3)indices.push(topIndices[i]+topCount,topIndices[i+2]+topCount,topIndices[i+1]+topCount);
  for(let i=0;i<segments;i++){const a=1+(rings-1)*segments+i,b=1+(rings-1)*segments+(i+1)%segments;indices.push(a,b,a+topCount,b,b+topCount,a+topCount);}
  const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));geometry.setAttribute('skinIndex',new THREE.Uint16BufferAttribute(skinIndices,4));geometry.setAttribute('skinWeight',new THREE.Float32BufferAttribute(skinWeights,4));geometry.setIndex(indices);geometry.computeVertexNormals();
  geometry.userData.thumbnail={width:w*2,length:bedLength+free,topCount,segments,rings,clearance,misses:coords.length-samples.length};surface.material.dispose();n.radius=centerHit.point.clone().sub(center).dot(n.up);n.width=w*2;return geometry;
}
