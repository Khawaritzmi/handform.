export const AGE_LABELS={child:'Young',adult:'Adult',elder:'Elder'};
export const BACKGROUNDS=[{id:'lilac',name:'Lilac',color:'#e4e2eb'},{id:'cloud',name:'Cloud',color:'#f1f0f3'},{id:'slate',name:'Slate',color:'#b6c3cd'},{id:'custom',name:'Custom',color:'#dfc7c9'}];
export function randomGenerator(seed){let state=seed>>>0;return()=>{state=(state+0x6d2b79f5)>>>0;let t=Math.imul(state^state>>>15,1|state);t^=t+Math.imul(t^t>>>7,61|t);return((t^t>>>14)>>>0)/4294967296;};}
const shuffle=(values,random)=>{for(let i=values.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[values[i],values[j]]=[values[j],values[i]];}return values;};
function number(value,label,min,max,integer=false){if(typeof value!=='number'||!Number.isFinite(value)||value<min||value>max||(integer&&!Number.isInteger(value)))throw new Error(`${label} must be ${integer?'a whole number ':''}between ${min} and ${max}.`);return value;}
function range(values,label,min,max){if(!Array.isArray(values)||values.length!==2)throw new Error('Choose a valid '+label+' range.');const result=values.map(v=>number(v,label,min,max));if(result[0]>result[1])throw new Error(label+' minimum must not exceed its maximum.');return result;}
export function validateBulkConfig(input){
  const c=structuredClone(input);number(c.count,'Image count',1,1000,true);number(c.seed,'Seed',0,4294967295,true);
  if(typeof c.stratify!=='boolean')throw new Error('Choose Yes or No for stratification.');
  c.handStyles??=[c.preview?.handStyle||'woman'];
  if(!Array.isArray(c.handStyles)||!c.handStyles.length||c.handStyles.some(v=>!['woman','man'].includes(v)))throw new Error('Select at least one hand appearance.');
  c.handStyles=[...new Set(c.handStyles)];
  c.handCounts??=[c.preview?.handCount||1];if(!Array.isArray(c.handCounts)||!c.handCounts.length||c.handCounts.some(v=>![1,2].includes(v)))throw new Error('Choose one hand, both hands, or both image groups.');c.handCounts=[...new Set(c.handCounts)];
  for(const [key,allowed]of [['ages',['child','adult','elder']],['lights',['day','night','studio']]]){if(!Array.isArray(c[key])||!c[key].length||c[key].some(v=>!allowed.includes(v)))throw new Error('Select at least one '+(key==='ages'?'age group':'lighting condition')+'.');c[key]=[...new Set(c[key])];}
  if(!Array.isArray(c.backgrounds)||!c.backgrounds.length||c.backgrounds.length>12||c.backgrounds.some(b=>{
    if(!/^#[0-9a-f]{6}$/i.test(b.color))return true;
    if(b.type==='ai')return !/^ai-[a-f0-9]{64}$/.test(b.id)||b.url!=='/api/backgrounds/images/'+b.id.slice(3)+'.png'||b.file!=='backgrounds/'+b.id.slice(3)+'.png'||!['indoor','outdoor','nature','urban','studio'].includes(b.group);
    return !BACKGROUNDS.some(v=>v.id===b.id);
  }))throw new Error('Select at least one valid background.');
  if(new Set(c.backgrounds.map(b=>b.id)).size!==c.backgrounds.length)throw new Error('Backgrounds must be unique.');
  if(![512,1024,1920].includes(c.size))throw new Error('Choose a supported image resolution.');
  const p=c.preview;if(!p)throw new Error('Scene settings are missing.');
  p.handCount??=c.handCounts[0];if(![1,2].includes(p.handCount))throw new Error('Choose a valid preview hand count.');
  p.handStyle??=c.handStyles[0];if(!['woman','man'].includes(p.handStyle))throw new Error('Choose a valid preview hand appearance.');
  number(p.yaw,'Turn',-180,180);number(p.pitch,'Elevation',-60,60);number(p.roll,'Rotation',-180,180);number(p.distance,'Camera distance',80,200);number(p.intensity,'Light intensity',25,175);number(p.direction,'Light direction',-180,180);
  if(!c.ages.includes(p.age)&&!['child','adult','elder'].includes(p.age))throw new Error('Choose a valid preview age.');
  if(!['day','night','studio'].includes(p.light)||!/^#[0-9a-f]{6}$/i.test(p.background)||typeof p.shadow!=='boolean')throw new Error('Choose valid preview scene settings.');
  c.ranges={yaw:range(c.ranges?.yaw,'Turn variation',-90,90),pitch:range(c.ranges?.pitch,'Elevation variation',-30,30),roll:range(c.ranges?.roll,'Rotation variation',-90,90),distance:range(c.ranges?.distance,'Distance variation',100,180)};
  return c;
}
function category(pool,count,stratify,random){if(!stratify)return Array.from({length:count},()=>pool[Math.floor(random()*pool.length)]);let result=[];while(result.length<count)result.push(...shuffle([...pool],random).slice(0,count-result.length));return shuffle(result,random);}
function continuous([min,max],count,stratify,random){return shuffle(Array.from({length:count},(_,i)=>min+(max-min)*(stratify?(i+random())/count:random())),random);}
function backgroundChoices(pool,count,stratify,random){
  if(!stratify)return category(pool,count,false,random);
  const groups=[...new Set(pool.map(b=>b.group||b.id))],chosen=category(groups,count,true,random),available=new Map();
  for(const group of groups){const choices=pool.filter(b=>(b.group||b.id)===group),n=chosen.filter(v=>v===group).length;available.set(group,choices.length===1?Array(n).fill(choices[0]):category(choices,n,true,random));}
  return chosen.map(group=>available.get(group).pop());
}
export function createBulkPlan(input){
  const config=validateBulkConfig(input),random=randomGenerator(config.seed),n=config.count,p=config.preview;
  const ages=category(config.ages,n,config.stratify,random),lights=category(config.lights,n,config.stratify,random),backgrounds=backgroundChoices(config.backgrounds,n,config.stratify,random);
  const values=Object.fromEntries(Object.entries(config.ranges).map(([key,value])=>[key,continuous(value,n,config.stratify,random)]));
  const handStyles=category(config.handStyles,n,config.stratify,random);
  const round=v=>Math.round(v*1000)/1000;
  const rows=Array.from({length:n},(_,i)=>{const bg=backgrounds[i];return {index:i+1,age:ages[i],ageGroup:ages[i]==='child'?'young':ages[i],ageLabel:AGE_LABELS[ages[i]],lighting:lights[i],backgroundId:bg.id,background:bg.color,backgroundType:bg.type||'color',backgroundGroup:bg.group||bg.id,backgroundImageURL:bg.url,backgroundFile:bg.file,backgroundPrompt:bg.prompt,backgroundSeed:bg.seed,intensity:p.intensity,direction:p.direction,shadow:p.shadow,yaw:round(p.yaw+values.yaw[i]),pitch:round(Math.max(-80,Math.min(80,p.pitch+values.pitch[i]))),roll:round(p.roll+values.roll[i]),distance:round(p.distance*values.distance[i]/100)};});
  const summary={ages:Object.fromEntries(config.ages.map(v=>[v,rows.filter(r=>r.age===v).length])),lighting:Object.fromEntries(config.lights.map(v=>[v,rows.filter(r=>r.lighting===v).length])),backgrounds:Object.fromEntries(config.backgrounds.map(v=>[v.id,rows.filter(r=>r.backgroundId===v.id).length]))};
  rows.forEach((row,i)=>{row.handStyle=handStyles[i];});
  const handCounts=category(config.handCounts,n,config.stratify,random);rows.forEach((row,i)=>{row.handCount=handCounts[i];});summary.handCounts=Object.fromEntries(config.handCounts.map(count=>[count,rows.filter(row=>row.handCount===count).length]));
  summary.handStyles=Object.fromEntries(config.handStyles.map(style=>[style,rows.filter(row=>row.handStyle===style).length]));
  if(config.backgrounds.some(b=>b.type==='ai'))summary.backgroundGroups=Object.fromEntries([...new Set(config.backgrounds.map(b=>b.group||b.id))].map(group=>[group,rows.filter(r=>r.backgroundGroup===group).length]));
  return {config,rows,summary};
}
export function labelsCSV(rows){const columns=['filename','gesture','handCount','handStyle','skinSurface','skin','skinDetail','veinDetail','muscleDetail','nails','nailLength','ageGroup','age','lighting','backgroundId','background','backgroundType','backgroundGroup','backgroundFile','backgroundPrompt','backgroundSeed','intensity','direction','yaw','pitch','roll','distance','contactReached'];const quote=value=>'"'+String(value??'').replaceAll('"','""')+'"';return columns.map(quote).join(',')+'\r\n'+rows.map(row=>columns.map(key=>quote(row[key])).join(',')).join('\r\n')+'\r\n';}
