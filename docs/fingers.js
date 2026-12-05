export const LONG_FINGERS=['index','middle','ring','pinky'];
// Conservative, mesh-relative offsets informed by active MCP motion studies.
// Positive lateral movement is toward the thumb in the anatomical hand frame.
export const FINGER_LIMITS={
  index:{minSide:-20,maxSide:30,cup:0},middle:{minSide:-20,maxSide:25,cup:0},
  ring:{minSide:-25,maxSide:12,cup:18},pinky:{minSide:-35,maxSide:15,cup:25}
};
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
export function sideLimits(finger,flexion=0,round=true){
  const limits=FINGER_LIMITS[finger]||FINGER_LIMITS.middle;
  // The MCP motion envelope tapers into flexion; IP joints do not splay.
  const factor=1-.67*Math.pow(clamp(flexion,0,90)/90,1.5);
  return {min:round?Math.ceil(limits.minSide*factor):limits.minSide*factor,max:round?Math.floor(limits.maxSide*factor):limits.maxSide*factor};
}
export function limitFinger(finger,values=[],round=true){
  const quantize=v=>round?Math.round(v):v;
  const numeric=i=>Number.isFinite(values[i])?quantize(values[i]):0;
  const v=[clamp(numeric(0),-15,90),clamp(numeric(1),0,110),clamp(numeric(2),-5,85),numeric(3)];
  const side=sideLimits(finger,v[0],round);v[3]=clamp(v[3],side.min,side.max);
  if(FINGER_LIMITS[finger]?.cup)v.push(clamp(numeric(4),0,FINGER_LIMITS[finger].cup));
  return v;
}
export function fingerRanges(finger,values,hand='right'){
  const side=sideLimits(finger,values[0],false);
  const controls=[
    {label:'Knuckle bend · MCP',min:-15,max:90,left:'Extended',right:'Folded',unit:'°'},
    {label:'Middle bend · PIP',min:0,max:110,left:'Extended',right:'Folded',unit:'°'},
    {label:'Tip bend · DIP',min:-5,max:85,left:'Extended',right:'Folded',unit:'°'},
    {label:'Sideways · MCP',min:side.min,max:side.max,left:hand==='right'?'Left · little-finger side':'Right · little-finger side',right:hand==='right'?'Right · thumb side':'Left · thumb side',unit:'°'}
  ];
  if(FINGER_LIMITS[finger]?.cup)controls.push({label:'Palm cup · CMC',min:0,max:FINGER_LIMITS[finger].cup,left:'Flat palm',right:'Cup inward',unit:'°'});
  return controls;
}
export function guidedCurl(finger,amount,side=0){
  const t=clamp(amount/100,0,1);
  return limitFinger(finger,[85*t,100*t,72*t,side]);
}
