import { BufferGeometry, Float32BufferAttribute, Uint16BufferAttribute } from './vendor/three.module.js';

// Loop subdivision, carrying joint influences with every vertex so the smooth
// surface still follows the downloaded rig. No textures or remote tools needed.
export function smoothSkinGeometry(source, iterations=2) {
  const p=source.getAttribute('position'),si=source.getAttribute('skinIndex'),sw=source.getAttribute('skinWeight'),uv=source.getAttribute('uv');
  if(!si||!sw)return source;
  let vertices=[],triangles=[];
  const lookup=new Map(),remap=[];
  for(let i=0;i<p.count;i++){
    const position=[p.getX(i),p.getY(i),p.getZ(i)];
    const key=position.map(x=>Math.round(x*1e7)).join(',');
    if(!lookup.has(key)){
      const weights=new Map();for(let j=0;j<4;j++){const weight=sw.array[i*4+j];if(weight>0)weights.set(si.array[i*4+j],weight);}
      lookup.set(key,vertices.length);vertices.push({p:position,w:weights,uv:uv?[uv.getX(i),uv.getY(i)]:[0,0]});
    }
    remap[i]=lookup.get(key);
  }
  const index=source.getIndex();
  for(let i=0;i<(index?index.count:p.count);i+=3)triangles.push([0,1,2].map(j=>remap[index?index.getX(i+j):i+j]));
  function blend(terms){const out={p:[0,0,0],w:new Map(),uv:[0,0]};for(const[v,factor]of terms){for(let k=0;k<3;k++)out.p[k]+=v.p[k]*factor;for(let k=0;k<2;k++)out.uv[k]+=v.uv[k]*factor;for(const[j,w]of v.w)out.w.set(j,(out.w.get(j)||0)+w*factor);}const top=[...out.w].sort((a,b)=>b[1]-a[1]).slice(0,4);const total=top.reduce((sum,x)=>sum+x[1],0);out.w=new Map(top.map(([j,w])=>[j,w/total]));return out;}
  for(let iteration=0;iteration<iterations;iteration++){
    const neighbors=vertices.map(()=>new Set()),edges=new Map();
    for(const[a,b,c]of triangles)for(const[x,y,z]of [[a,b,c],[b,c,a],[c,a,b]]){neighbors[x].add(y);neighbors[y].add(x);const key=x<y?`${x},${y}`:`${y},${x}`;if(!edges.has(key))edges.set(key,{a:x,b:y,opposite:[]});edges.get(key).opposite.push(z);}
    const boundary=vertices.map(()=>[]);
    for(const edge of edges.values())if(edge.opposite.length===1){boundary[edge.a].push(edge.b);boundary[edge.b].push(edge.a);}
    const next=vertices.map((v,i)=>{const n=[...neighbors[i]];if(boundary[i].length===2)return blend([[v,.75],...boundary[i].map(j=>[vertices[j],.125])]);const beta=n.length===3?3/16:3/(8*n.length);return blend([[v,1-n.length*beta],...n.map(j=>[vertices[j],beta])]);});
    for(const edge of edges.values()){
      edge.index=next.length;
      next.push(edge.opposite.length===2?blend([[vertices[edge.a],.375],[vertices[edge.b],.375],...edge.opposite.map(j=>[vertices[j],.125])]):blend([[vertices[edge.a],.5],[vertices[edge.b],.5]]));
    }
    const edgeIndex=(a,b)=>edges.get(a<b?`${a},${b}`:`${b},${a}`).index;
    const faces=[];for(const[a,b,c]of triangles){const ab=edgeIndex(a,b),bc=edgeIndex(b,c),ca=edgeIndex(c,a);faces.push([a,ab,ca],[b,bc,ab],[c,ca,bc],[ab,bc,ca]);}
    vertices=next;triangles=faces;
  }
  const positions=[],indices=[],weights=[],uvs=[];
  for(const v of vertices){positions.push(...v.p);uvs.push(...v.uv);const influences=[...v.w];while(influences.length<4)influences.push([0,0]);for(const[j,w]of influences){indices.push(j);weights.push(w);}}
  const geometry=new BufferGeometry();
  geometry.setAttribute('position',new Float32BufferAttribute(positions,3));geometry.setAttribute('skinIndex',new Uint16BufferAttribute(indices,4));geometry.setAttribute('skinWeight',new Float32BufferAttribute(weights,4));geometry.setAttribute('uv',new Float32BufferAttribute(uvs,2));geometry.setIndex(triangles.flat());geometry.computeVertexNormals();geometry.computeBoundingSphere();return geometry;
}
