import * as THREE from 'three';
import {buildThumbnail} from './thumbnail-geometry.js';

export const APPEARANCE_DEFAULTS={handStyle:'woman',skinSurface:'realistic',skinDetail:70,veinDetail:45,muscleDetail:55,nails:true,nailLength:1};
const KEYS=Object.keys(APPEARANCE_DEFAULTS),clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),smooth=(a,b,v)=>{const t=clamp((v-a)/(b-a),0,1);return t*t*(3-2*t);};
let defaults={...APPEARANCE_DEFAULTS};
export function appearanceSettings(state={}){const out={...defaults};for(const key of KEYS)if(state[key]!==undefined)out[key]=state[key];out.handStyle=['woman','man'].includes(out.handStyle)?out.handStyle:'woman';out.skinSurface=out.skinSurface==='classic'?'classic':'realistic';for(const key of ['skinDetail','veinDetail','muscleDetail'])out[key]=clamp(Number(out[key])||0,0,100);out.nailLength=clamp(Number(out.nailLength)||0,0,3);out.nails=out.nails!==false;return out;}
export function setAppearanceDefaults(state){defaults=appearanceSettings(state);}
export function appearanceDefaults(){return {...defaults};}
const maps=new Map();let microPromise;
const random=seed=>()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};
function microTexture(){
  if(!microPromise)microPromise=new THREE.TextureLoader().loadAsync('./assets/skin-microdetail.png').then(texture=>{
    texture.wrapS=texture.wrapT=THREE.RepeatWrapping;texture.colorSpace=THREE.SRGBColorSpace;texture.anisotropy=4;
    const c=document.createElement('canvas');c.width=c.height=64;const ctx=c.getContext('2d');ctx.drawImage(texture.image,0,0,64,64);const pixels=ctx.getImageData(0,0,64,64).data;let sum=0;
    const linear=v=>{v/=255;return v<=.04045?v/12.92:Math.pow((v+.055)/1.055,2.4);};
    for(let i=0;i<pixels.length;i+=4)sum+=.2126*linear(pixels[i])+.7152*linear(pixels[i+1])+.0722*linear(pixels[i+2]);
    return {texture,mean:sum/(pixels.length/4)};
  });return microPromise;
}
function canvas(fill){const c=document.createElement('canvas');c.width=c.height=1024;const ctx=c.getContext('2d');ctx.fillStyle=`rgb(${fill},${fill},${fill})`;ctx.fillRect(0,0,1024,1024);return ctx;}
function path(ctx,points,width,value,blur=0){ctx.save();ctx.lineCap='round';ctx.lineJoin='round';ctx.strokeStyle=`rgb(${value},${value},${value})`;ctx.lineWidth=width;ctx.shadowColor=ctx.strokeStyle;ctx.shadowBlur=blur;ctx.beginPath();ctx.moveTo(...points[0]);if(points.length===4)ctx.bezierCurveTo(...points[1],...points[2],...points[3]);else for(const p of points.slice(1))ctx.lineTo(...p);ctx.stroke();ctx.restore();}
function spot(ctx,x,y,rx,ry,value){ctx.save();ctx.translate(x,y);ctx.scale(rx,ry);const gradient=ctx.createRadialGradient(0,0,0,0,0,1);gradient.addColorStop(0,`rgb(${value},${value},${value})`);gradient.addColorStop(1,'rgba(128,128,128,0)');ctx.fillStyle=gradient;ctx.beginPath();ctx.arc(0,0,1,0,Math.PI*2);ctx.fill();ctx.restore();}
function pack(channels){const data=channels.map(ctx=>ctx.getImageData(0,0,1024,1024).data),bytes=new Uint8Array(1024*1024*4);for(let i=0;i<bytes.length;i+=4)for(let k=0;k<4;k++)bytes[i+k]=data[k][i];const texture=new THREE.DataTexture(bytes,1024,1024,THREE.RGBAFormat);texture.magFilter=THREE.LinearFilter;texture.minFilter=THREE.LinearMipmapLinearFilter;texture.generateMipmaps=true;texture.needsUpdate=true;return texture;}

function buildMaps(frame,age,style){
  const key=age+':'+style;if(maps.has(key))return maps.get(key);
  const back=[canvas(128),canvas(0),canvas(0),canvas(128)],palm=[canvas(128),canvas(0),canvas(0),canvas(128)];
  const rnd=random(5041+(age==='elder'?93:age==='child'?15:0)+(style==='man'?7:0));
  const point=p=>frame.uv(p).map(v=>v*1024);
  const across=frame.across,forward=frame.forward,L=frame.palmLength;
  const at=(a,t)=>point(frame.origin.clone().addScaledVector(across,a).addScaledVector(forward,L*t));
  function crease(ctx,points,width=1.2,depth=86){path(ctx,points,width,depth);path(ctx,points.map(([x,y])=>[x,y+width*1.1]),width*.65,153);}
  // Palmar transverse, thenar, and wrist flexion creases.
  crease(palm[0],[at(-.039,.83),at(-.018,1.01),at(.016,.91),at(.034,.69)],2.2);
  crease(palm[0],[at(-.041,.60),at(-.015,.73),at(.009,.63),at(.033,.47)],1.9);
  crease(palm[0],[at(.032,.90),at(.003,.75),at(-.002,.26),at(.028,.12)],2.4);
  for(let i=0;i<3;i++)crease(palm[0],[at(-.028,.10-i*.075),at(-.009,.14-i*.075),at(.013,.12-i*.075),at(.027,.08-i*.075)],i?1.2:2);
  const palmCenter=at(0,.5);spot(palm[3],...palmCenter,110,170,139);spot(palm[3],...at(.027,.42),80,170,159);spot(palm[3],...at(-.03,.42),60,170,148);
  for(const [name,digit]of Object.entries(frame.digits)){
    const points=digit.points;const start=name==='thumb'?0:1;
    for(let i=start;i<points.length-1;i++){
      const p=point(points[i]),dir=points[i+1].clone().sub(points[i]).normalize(),side=new THREE.Vector3().crossVectors(dir,frame.dorsal).normalize();
      const width=(name==='thumb'?.010:name==='pinky'?.0065:.0085),a=point(points[i].clone().addScaledVector(side,-width)),b=point(points[i].clone().addScaledVector(side,width));
      const repetitions=age==='child'?2:age==='elder'?7:4;
      for(let j=0;j<repetitions;j++){
        const shift=(j-(repetitions-1)/2)*(age==='elder'?3:2),bow=(name==='thumb'?3:2)+(rnd()*3);
        const line=[[a[0],a[1]+shift],[p[0]-4,p[1]+shift+bow],[p[0]+4,p[1]+shift+bow],[b[0],b[1]+shift]];
        crease(back[0],line,age==='elder'?1.05:.8,age==='child'?113:91);
        if(j<2)crease(palm[0],line,1.45,age==='child'?103:75);
      }
      spot(back[3],p[0],p[1],24,20,age==='elder'?157:140);
    }
    const tip=point(points.at(-1));
    for(let j=0;j<9;j++){palm[0].save();palm[0].strokeStyle='rgb(145,145,145)';palm[0].lineWidth=.55;palm[0].beginPath();palm[0].ellipse(tip[0],tip[1]+8,3+j*1.5,5+j*2.1,-.08,Math.PI*.05,Math.PI*.95);palm[0].stroke();palm[0].restore();}
    if(name!=='thumb'){
      const mcp=points[1],end=mcp.clone().lerp(frame.origin,.86),a=point(end),b=point(mcp);
      path(back[3],[a,[a[0]+2,a[1]-70],[b[0]-2,b[1]+50],b],style==='man'?12:9,age==='elder'?163:145,9);
    }
  }
  // Subcutaneous dorsal branching network; strongest in the elder profile.
  const vessels=[[[.016,-.15],[.007,.12],[-.002,.44],[-.013,.79]],[[.016,-.15],[.027,.15],[.029,.47],[.016,.83]],[[-.013,.79],[-.003,.69],[.010,.61],[.029,.65]],[[-.003,.47],[-.020,.35],[-.033,.47],[-.039,.70]],[[.024,.39],[.014,.53],[.001,.60],[-.010,.79]],[[-.022,.38],[-.018,.14],[-.008,.02],[-.004,-.15]]];
  for(const vessel of vessels){const points=vessel.map(([a,t])=>at(a,t));path(back[1],points,age==='elder'?6.2:4.5,235,5);}
  const spots=age==='elder'?155:age==='adult'?19:0;
  for(let i=0;i<spots;i++){const x=110+rnd()*800,y=100+rnd()*800,r=age==='elder'?2+rnd()*8:1+rnd()*3;back[2].save();back[2].globalAlpha=age==='elder'?.32+rnd()*.28:.12;back[2].fillStyle=`rgb(${100+rnd()*100},${100+rnd()*100},${100+rnd()*100})`;back[2].beginPath();back[2].ellipse(x,y,r,r*(.6+rnd()*.5),rnd(),0,Math.PI*2);back[2].fill();back[2].restore();}
  if(age==='elder')for(let i=0;i<230;i++){const a=-.045+rnd()*.085,t=-.08+rnd()*1.03,p=at(a,t),len=3+rnd()*14;crease(back[0],[[p[0],p[1]],[p[0]+len,p[1]+3+rnd()*4]],.65,111);}
  const result={back:pack(back),palm:pack(palm)};maps.set(key,result);return result;
}

function createFrame(studio){
  const mesh=studio.mesh,inverse=mesh.matrixWorld.clone().invert();
  const position=bone=>bone.getWorldPosition(new THREE.Vector3()).applyMatrix4(inverse);
  const origin=position(studio.bones.wrist),middle=position(studio.chains.middle[1]),forward=middle.clone().sub(origin).normalize(),across=position(studio.chains.index[1]).sub(position(studio.chains.pinky[1]));across.addScaledVector(forward,-across.dot(forward)).normalize();
  const dorsal=new THREE.Vector3().crossVectors(across,forward).normalize();if(dorsal.x<0)dorsal.negate();
  const p=mesh.geometry.attributes.position;let minA=Infinity,maxA=-Infinity,minF=Infinity,maxF=-Infinity;
  for(let i=0;i<p.count;i++){const v=new THREE.Vector3().fromBufferAttribute(p,i).sub(origin),a=v.dot(across),f=v.dot(forward);minA=Math.min(minA,a);maxA=Math.max(maxA,a);minF=Math.min(minF,f);maxF=Math.max(maxF,f);}
  const digits=Object.fromEntries(Object.entries(studio.chains).map(([name,chain])=>[name,{points:chain.map(position)}]));
  return {origin,forward,across,dorsal,minA,maxA,minF,maxF,digits,palmLength:middle.distanceTo(origin),uv:point=>{const v=point.clone().sub(origin);return[(v.dot(across)-minA)/(maxA-minA),1-(v.dot(forward)-minF)/(maxF-minF)];}};
}

const declarations=`uniform float uRealSkin;uniform sampler2D uSkinBack;uniform sampler2D uSkinPalm;uniform sampler2D uSkinMicro;uniform float uMicroMean;uniform float uSkinDetail;uniform float uSkinVeins;uniform float uSkinDefinition;uniform float uSkinAge;varying vec2 vSkinUV;varying float vSkinBack;`;

export class HandAppearance{
  static async create(studio){const appearance=new HandAppearance(studio,await microTexture());appearance.apply({...appearanceDefaults(),age:'adult',skin:'#c89878'});return appearance;}
  constructor(studio,micro){
    this.studio=studio;this.frame=createFrame(studio);this.basePositions=studio.mesh.geometry.attributes.position.array.slice();this.baseNormals=studio.mesh.geometry.attributes.normal.array.slice();this.micro=micro;this.nailGroups=[];this.sculptCache=new Map();this.nailGeometryCache=new Map();this.installCoordinates();this.installShader();this.createNails();
  }
  installCoordinates(){
    const g=this.studio.mesh.geometry,uv=[],side=[];
    for(let i=0;i<g.attributes.position.count;i++){uv.push(...this.frame.uv(new THREE.Vector3().fromBufferAttribute(g.attributes.position,i)));side.push(smooth(-.45,.45,new THREE.Vector3().fromBufferAttribute(g.attributes.normal,i).dot(this.frame.dorsal)));}
    g.setAttribute('skinUV',new THREE.Float32BufferAttribute(uv,2));g.setAttribute('skinBack',new THREE.Float32BufferAttribute(side,1));
  }
  installShader(){
    const material=this.studio.material;this.uniforms={uRealSkin:{value:1},uSkinBack:{value:null},uSkinPalm:{value:null},uSkinMicro:{value:this.micro.texture},uMicroMean:{value:this.micro.mean},uSkinDetail:{value:.7},uSkinVeins:{value:.4},uSkinDefinition:{value:.5},uSkinAge:{value:1}};
    material.onBeforeCompile=shader=>{
      Object.assign(shader.uniforms,this.uniforms);shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nattribute vec2 skinUV;attribute float skinBack;varying vec2 vSkinUV;varying float vSkinBack;').replace('#include <begin_vertex>','#include <begin_vertex>\nvSkinUV=skinUV;vSkinBack=skinBack;');
      shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\n'+declarations);
      shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`#include <map_fragment>
        float skinSide=smoothstep(0.0,1.0,vSkinBack);
        vec4 skinData=mix(texture2D(uSkinPalm,vSkinUV),texture2D(uSkinBack,vSkinUV),skinSide);
        vec2 microUV=vSkinUV*vec2(3.0,6.0);
        float skinMicro=dot(texture2D(uSkinMicro,microUV).rgb,vec3(.2126,.7152,.0722))/max(uMicroMean,.01);
        if(uRealSkin>.5){
          diffuseColor.rgb*=mix(1.0,clamp(skinMicro,.70,1.30),min(1.0,uSkinDetail)*.9);
          diffuseColor.rgb*=1.0-skinData.b*(.15+.65*uSkinAge);
          diffuseColor.rgb*=mix(vec3(1.0),vec3(.70,.88,.92),skinData.g*uSkinVeins*.60);
          diffuseColor.rgb*=mix(vec3(1.0),vec3(1.035,.995,.965),(1.0-skinSide)*.65);
          diffuseColor.rgb*=1.0-max(0.0,.5-skinData.r)*uSkinDetail*1.4;
        }`);
      shader.fragmentShader=shader.fragmentShader.replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
        if(uRealSkin>.5)roughnessFactor=clamp(roughnessFactor+(skinMicro-1.0)*.12+skinData.b*.06,.40,.92);`);
      shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_maps>',`#ifdef USE_BUMPMAP
        if(uRealSkin>.5){
          float handHeight=(skinData.r-.5)*.003*uSkinDetail+skinData.g*.004*uSkinVeins+(skinData.a-.5)*.010*uSkinDefinition+(skinMicro-1.0)*.0012*uSkinDetail;
          normal=perturbNormalArb(-vViewPosition,normal,vec2(dFdx(handHeight),dFdy(handHeight)),faceDirection);
        }else{normal=perturbNormalArb(-vViewPosition,normal,dHdxy_fwd(),faceDirection);}
        #endif`);
    };material.customProgramCacheKey=()=> 'handform-anatomical-skin-v1';
  }
  sculpt(age,style,realistic){
    const key=realistic?age+':'+style:'classic';if(this.lastSculpt===key)return;this.lastSculpt=key;const g=this.studio.mesh.geometry,f=this.frame;
    if(!this.sculptCache.has(key)){
      const array=this.basePositions.slice();
      if(realistic)for(let i=0;i<array.length;i+=3){
        const p=new THREE.Vector3(this.basePositions[i],this.basePositions[i+1],this.basePositions[i+2]),relative=p.clone().sub(f.origin),along=relative.dot(f.forward);let nearest;
        for(const [name,digit]of Object.entries(f.digits)){const points=digit.points,start=name==='thumb'?0:1;
          for(let j=start;j<points.length-1;j++){const a=points[j],dir=points[j+1].clone().sub(a),length=dir.length();dir.normalize();const t=clamp(p.clone().sub(a).dot(dir)/length,0,1),center=a.clone().addScaledVector(dir,t*length),distance=p.distanceTo(center);if(!nearest||distance<nearest.distance)nearest={name,j,t,center,dir,distance,last:j===points.length-2};}
        }
        let fingerPosition;
        if(nearest){
          const radial=p.clone().sub(nearest.center);radial.addScaledVector(nearest.dir,-radial.dot(nearest.dir));let scale=(style==='woman'?.94:1.07)*(age==='child'?1.08:age==='elder'?.94:1);
          if(age==='elder')scale+=.07*Math.exp(-Math.pow(Math.min(nearest.t,1-nearest.t)/.25,2));
          const fade=nearest.last?1-smooth(.55,1,nearest.t):1;fingerPosition=p.clone().addScaledVector(radial,(scale-1)*fade);
        }
        {
          const palm=1-smooth(f.palmLength*.65,f.palmLength*1.04,along),a=relative.dot(f.across),depth=relative.dot(f.dorsal);
          p.addScaledVector(f.across,a*(style==='man'?.035:-.025)*palm);p.addScaledVector(f.dorsal,depth*(age==='elder'?-.14:age==='child'?.06:style==='man'?.02:0)*palm);
          const side=this.baseNormals[i]*f.dorsal.x+this.baseNormals[i+1]*f.dorsal.y+this.baseNormals[i+2]*f.dorsal.z;
          const pad=Math.exp(-Math.pow((a-.022)/.019,2)-Math.pow((along/f.palmLength-.42)/.4,2));
          p.addScaledVector(f.dorsal,-pad*(age==='elder'?.0002:age==='child'?.0012:.0015)*smooth(0,-.4,side));
        }
        if(fingerPosition){const weight=smooth(f.palmLength*.66,f.palmLength*1.02,along)*(1-smooth(.012,.019,nearest.distance));p.lerp(fingerPosition,weight);}
        array[i]=p.x;array[i+1]=p.y;array[i+2]=p.z;
      }
      this.sculptCache.set(key,array);
    }
    g.attributes.position.array.set(this.sculptCache.get(key));g.attributes.position.needsUpdate=true;g.computeVertexNormals();g.computeBoundingSphere();g.computeBoundingBox();
  }
  createNails(){
    const s=this.studio;
    for(const [name,chain]of Object.entries(s.chains)){
      const bone=chain.at(-2),points=this.frame.digits[name].points,base=points.at(-2),tip=points.at(-1),length=base.distanceTo(tip);
      const cap=s.kinematics.data[name].tipOffset.clone().applyMatrix4(chain.at(-1).matrixWorld).applyMatrix4(s.mesh.matrixWorld.clone().invert());
      const direction=cap.clone().sub(base).normalize(),capLength=cap.distanceTo(base);
      // The thumb is rolled relative to the palm. Its nail faces the distal
      // bone's dorsal (+Y) axis, rather than the palm's dorsal normal.
      const dorsal=name==='thumb'?new THREE.Vector3(0,1,0).transformDirection(s.mesh.matrixWorld.clone().invert().multiply(bone.matrixWorld)):this.frame.dorsal;
      const up=dorsal.clone().addScaledVector(direction,-dorsal.dot(direction)).normalize(),across=new THREE.Vector3().crossVectors(direction,up).normalize();
      const group=new THREE.Group();group.name='nail-'+name;bone.add(group);
      this.nailGroups.push({name,bone,group,base,direction,up,across,length,capLength});
    }
  }
  nailTexture(age){
    const c=document.createElement('canvas');c.width=256;c.height=512;const ctx=c.getContext('2d'),rnd=random(age==='elder'?39:21);ctx.fillStyle='#e7b8ad';ctx.fillRect(0,0,256,512);
    for(let x=0;x<256;x+=2){ctx.strokeStyle=`rgba(255,255,255,${.025+rnd()*.06})`;ctx.lineWidth=.5+rnd();ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x+rnd()*3,512);ctx.stroke();}
    ctx.fillStyle='rgba(255,247,228,.45)';ctx.beginPath();ctx.ellipse(128,490,65,53,0,Math.PI,Math.PI*2);ctx.fill();ctx.fillStyle='#eee1cc';ctx.fillRect(0,0,256,22);const texture=new THREE.CanvasTexture(c);texture.colorSpace=THREE.SRGBColorSpace;return texture;
  }
  updateNails(state,options){
    const key=[state.age,options.handStyle,options.nailLength,options.skinSurface].join(':');this.nailGroups.forEach(n=>n.group.visible=options.skinSurface==='realistic'&&options.nails);if(this.lastNails===key){this.nailMaterial?.color.copy(new THREE.Color(state.skin||'#c89878').lerp(new THREE.Color('#fff1e9'),.80));return;}this.lastNails=key;
    const texture=this.nailTexture(state.age),skin=new THREE.Color(state.skin||'#c89878'),color=skin.clone().lerp(new THREE.Color('#fff1e9'),.80);
    if(this.nailMaterial){this.nailMaterial.map.dispose();this.nailMaterial.dispose();}this.nailMaterial=new THREE.MeshPhysicalMaterial({color,map:texture,roughness:state.age==='elder'?.46:.33,clearcoat:.24,clearcoatRoughness:.38,side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1});
    const cached=this.nailGeometryCache.get(key),geometries=[];
    if(!cached&&this.nailGeometryCache.size>=24){const oldest=this.nailGeometryCache.keys().next().value;this.nailGeometryCache.get(oldest).forEach(g=>g.dispose());this.nailGeometryCache.delete(oldest);}
    for(const [index,n]of this.nailGroups.entries()){n.group.clear();
      if(cached){this.attachNail(n,cached[index]);continue;}
      if(n.name==='thumb'){const geometry=buildThumbnail(this.studio,n,state,options);geometries.push(geometry);this.attachNail(n,geometry);continue;}
      // The visible cap extends beyond the internal tip joint. Seat the nail bed
      // along that whole terminal surface, then extend only its free edge.
      const skinGeometry=this.studio.mesh.geometry,bedEnd=n.capLength-.0007,cuticle=bedEnd-n.capLength*(n.name==='thumb'?.60:.58),centerAlong=(cuticle+bedEnd)/2;
      const surface=new THREE.Mesh(skinGeometry,new THREE.MeshBasicMaterial({side:THREE.DoubleSide})),ray=new THREE.Raycaster(),center=n.base.clone().addScaledVector(n.direction,centerAlong);
      const hitAt=(x,y)=>{const origin=center.clone().addScaledVector(n.across,x).addScaledVector(n.direction,y).addScaledVector(n.up,.035);ray.set(origin,n.up.clone().negate());return ray.intersectObject(surface,false)[0];};
      const centerHit=hitAt(0,0),radius=centerHit?centerHit.point.clone().sub(center).dot(n.up):.006;
      const w=clamp(radius*.74,.0028,.006),l=(bedEnd-cuticle)/2,free=options.nailLength*.001*(state.age==='child'?.35:1),contactEnd=n.capLength-Math.max(.0014,radius*.38)-centerAlong,positions=[],uv=[],indices=[],skinIndices=[],skinWeights=[],rings=6,segments=40;
      const vertex=(x,y)=>{
        const contactY=Math.min(y,contactEnd);let hit=hitAt(x,contactY);
        for(const factor of [.85,.65,.4,0]){if(hit)break;hit=hitAt(x*factor,contactY);}
        let point=hit?.point.clone()||center.clone().addScaledVector(n.across,x).addScaledVector(n.direction,contactY).addScaledVector(n.up,radius);
        if(y>contactY)point.addScaledVector(n.direction,y-contactY);
        point.addScaledVector(n.up,.00030);positions.push(...point);uv.push((x/w+1)/2,(y+l)/(2*l+free));
        // Interpolate the skin's influences, so age changes and bent joints move
        // the plate with the fingertip surface instead of a rigid offset.
        const influences=new Map();
        if(hit){const tri=hit.face,p=skinGeometry.attributes.position,a=new THREE.Vector3().fromBufferAttribute(p,tri.a),b=new THREE.Vector3().fromBufferAttribute(p,tri.b),c=new THREE.Vector3().fromBufferAttribute(p,tri.c),bary=new THREE.Vector3();THREE.Triangle.getBarycoord(hit.point,a,b,c,bary);
          [tri.a,tri.b,tri.c].forEach((id,j)=>{for(let k=0;k<4;k++){const bone=skinGeometry.attributes.skinIndex.array[id*4+k],weight=skinGeometry.attributes.skinWeight.array[id*4+k]*bary.getComponent(j);influences.set(bone,(influences.get(bone)||0)+weight);}});
        }else influences.set(this.studio.mesh.skeleton.bones.indexOf(n.bone),1);
        const sorted=[...influences].filter(([,weight])=>weight>0).sort((a,b)=>b[1]-a[1]).slice(0,4),total=sorted.reduce((sum,[,weight])=>sum+weight,0);
        for(let k=0;k<4;k++){skinIndices.push(sorted[k]?.[0]||0);skinWeights.push((sorted[k]?.[1]||0)/total);}
      };
      vertex(0,0);
      for(let ring=1;ring<=rings;ring++)for(let i=0;i<segments;i++){const a=i/segments*Math.PI*2,r=ring/rings,c=Math.cos(a),sn=Math.sin(a),x=w*Math.sign(c)*Math.pow(Math.abs(c),.7)*r,y=l*Math.sign(sn)*Math.pow(Math.abs(sn),.7)*r+(sn>0?free*Math.pow(sn,2)*r:0);vertex(x,y);}
      for(let i=0;i<segments;i++){indices.push(0,1+i,1+(i+1)%segments);for(let ring=1;ring<rings;ring++){const a=1+(ring-1)*segments+i,b=1+(ring-1)*segments+(i+1)%segments,c=a+segments,d=b+segments;indices.push(a,c,b,b,c,d);}}
      const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));geometry.setAttribute('skinIndex',new THREE.Uint16BufferAttribute(skinIndices,4));geometry.setAttribute('skinWeight',new THREE.Float32BufferAttribute(skinWeights,4));geometry.setIndex(indices);geometry.computeVertexNormals();surface.material.dispose();
      geometries.push(geometry);this.attachNail(n,geometry);n.radius=radius;n.width=w*2;
    }
    this.nailGeometryCache.delete(key);this.nailGeometryCache.set(key,cached||geometries);
  }
  attachNail(n,geometry){const mesh=new THREE.SkinnedMesh(geometry,this.nailMaterial);mesh.name='natural-nail-'+n.name;mesh.frustumCulled=false;mesh.castShadow=true;mesh.receiveShadow=true;n.group.add(mesh);mesh.bind(this.studio.mesh.skeleton,this.studio.mesh.bindMatrix);}
  apply(state={}){
    const options=appearanceSettings(state),age=['child','adult','elder'].includes(state.age)?state.age:'adult',realistic=options.skinSurface==='realistic',s=this.studio,textureSet=buildMaps(this.frame,age,options.handStyle);
    this.current={...options,age,skin:state.skin||'#c89878'};this.sculpt(age,options.handStyle,realistic);
    this.uniforms.uRealSkin.value=realistic?1:0;this.uniforms.uSkinBack.value=textureSet.back;this.uniforms.uSkinPalm.value=textureSet.palm;this.uniforms.uSkinDetail.value=options.skinDetail/100*(age==='child'?.32:age==='elder'?1.45:.78);this.uniforms.uSkinVeins.value=options.veinDetail/100*(age==='child'?.05:age==='elder'?1.65:1)*(options.handStyle==='man'?1.08:.82);this.uniforms.uSkinDefinition.value=options.muscleDetail/100*(age==='child'?.20:age==='elder'?1.5:1);this.uniforms.uSkinAge.value=age==='elder'?1:age==='adult'?.35:0;
    if(realistic){s.material.bumpMap=textureSet.back;s.material.clearcoat=.025;s.material.clearcoatRoughness=.65;}else{s.material.bumpMap=s.getSkinTexture(age);s.material.bumpScale=age==='elder'?.0018:age==='child'?.00015:.0006;s.material.clearcoat=.04;s.material.clearcoatRoughness=.7;}
    this.updateNails({...state,age},options);s.material.needsUpdate=true;s.dirty=true;
  }
  applyTracked(state){
    const age=state.age||'adult';if(this.lastTrackedAge!==age){for(const [finger,chain]of Object.entries(this.studio.chains)){const transforms=this.studio.kinematics.transforms(finger,[],age);transforms.forEach((value,i)=>{chain[i].position.copy(value.position);chain[i].scale.copy(value.scale);});}this.lastTrackedAge=age;}
    this.studio.material.color.set(state.skin||'#c89878');this.studio.material.roughness=age==='child'?.49:age==='elder'?.88:.63;this.apply(state);return age==='child'?.88:1;
  }
}
