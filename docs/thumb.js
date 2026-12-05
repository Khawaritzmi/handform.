// Artistic thumb workspace calibrated to the bundled rig's open rest pose.
// CMC offsets are not clinical goniometer readings. Sources and rationale:
// ../THUMB-MOVEMENT.md. Opposition is a coupled motion, never a free axial spin.
export const THUMB_CONTROLS = [
  {label:'Across palm · CMC',min:-15,max:55,left:'Open outward',right:'Across fingers',unit:'°'},
  {label:'Lift from palm · CMC',min:-15,max:35,left:'Toward palm',right:'Away from palm',unit:'°'},
  {label:'Opposition',min:0,max:100,left:'Reposed',right:'Pad turns inward',unit:'%'},
  {label:'Knuckle bend · MCP',min:-10,max:60,left:'Extended',right:'Folded',unit:'°'},
  {label:'Tip bend · IP',min:-10,max:85,left:'Extended',right:'Folded',unit:'°'}
];

const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
export function limitThumb(values=[],changedIndex=-1,round=true) {
  const quantize=v=>round?Math.round(v):v;
  const v=THUMB_CONTROLS.map((control,i)=>clamp(Number.isFinite(values[i])?quantize(values[i]):0,control.min,control.max));
  // Opposition brings the metacarpal forward and across the palm. Full inward
  // opposition cannot be combined with maximal outward/backward extension.
  const opposition=v[2]/100;
  v[0]=Math.max(v[0],round?Math.ceil(-15+25*opposition):-15+25*opposition);
  v[1]=Math.max(v[1],round?Math.ceil(-15+15*opposition):-15+15*opposition);
  // An oblique, bounded CMC workspace avoids stacking maximum rotations as if
  // the saddle joint were an unrestricted ball joint. Preserve the edited axis.
  const x=Math.max(0,v[0])/70,y=Math.max(0,v[1])/45;
  if(x*x+y*y>1){
    if(changedIndex===0){const bound=45*Math.sqrt(Math.max(0,1-x*x));v[1]=Math.min(v[1],round?Math.floor(bound):bound);}
    else if(changedIndex===1){const bound=70*Math.sqrt(Math.max(0,1-y*y));v[0]=Math.min(v[0],round?Math.floor(bound):bound);}
    else{const scale=1/Math.hypot(x,y);v[0]=round?Math.floor(v[0]*scale):v[0]*scale;v[1]=round?Math.floor(v[1]*scale):v[1]*scale;}
  }
  return v;
}

export function thumbRanges(values,continuous=false) {
  const v=limitThumb(values,-1,!continuous),opposition=v[2]/100;
  const lower=v=>continuous?v:Math.ceil(v),upper=v=>continuous?v:Math.floor(v);
  return THUMB_CONTROLS.map((control,i)=>({...control,
    min:i===0?lower(-15+25*opposition):i===1?lower(-15+15*opposition):control.min,
    max:i===0?Math.min(55,upper(70*Math.sqrt(Math.max(0,1-(Math.max(0,v[1])/45)**2)))):i===1?Math.min(35,upper(45*Math.sqrt(Math.max(0,1-(Math.max(0,v[0])/70)**2)))):control.max
  }));
}

export function migrateThumb(values,preset,round=true) {
  if(Array.isArray(values)&&values.length===5)return limitThumb(values,-1,round);
  if(preset)return limitThumb(preset);
  // Preserve custom scenes approximately when upgrading the original four-axis
  // rig, whose first axis incorrectly curled the CMC like a finger hinge.
  const old=Array.isArray(values)?values:[];
  return limitThumb([(old[0]||0)*.4-(old[3]||0),(old[0]||0)*.35,(old[0]||0)*.8,old[1]||0,old[2]||0]);
}
