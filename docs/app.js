import { HandStudio, FINGERS } from './hand.js';
import { limitThumb, thumbRanges, migrateThumb } from './thumb.js';
import {limitFinger,fingerRanges,guidedCurl,LONG_FINGERS} from './fingers.js';
import {APPEARANCE_DEFAULTS,appearanceSettings,setAppearanceDefaults} from './hand-appearance.js';
import {handPose} from './hand-pair.js';

const $ = id => document.getElementById(id);
const clone = value => JSON.parse(JSON.stringify(value));
const names = {thumb:'Thumb',index:'Index finger',middle:'Middle finger',ring:'Ring finger',pinky:'Little finger'};
const icon = name => `<svg aria-hidden="true"><use href="#i-${name}"/></svg>`;
export const PRESETS = [
  {id:'open',name:'Open palm',joints:[[0,0,0,0,0],[0,0,0,8],[0,0,0,0],[0,0,0,-6,0],[0,0,0,-12,0]]},
  {id:'fist',name:'Fist',joints:[[35,15,50,55,20],[75,95,65,0],[75,95,65,0],[80,95,65,0],[85,95,65,0]]},
  {id:'point',name:'Point',joints:[[40,15,55,55,25],[0,0,0,-3],[75,95,65,0],[80,95,65,0],[85,95,65,0]]},
  {id:'peace',name:'Peace',joints:[[45,15,60,55,25],[0,0,0,12],[0,0,0,-10],[80,95,65,0],[85,95,65,0]]},
  {id:'thumbs-up',name:'Thumbs up',joints:[[-10,-8,0,0,0],[75,95,65,0],[75,95,65,0],[80,95,65,0],[85,95,65,0]]},
  {id:'relaxed',name:'Relaxed',joints:[[8,2,15,10,5],[12,18,10,0],[18,24,14,0],[23,30,18,2,3],[28,35,20,5,5]]},
  {id:'together',name:'Fingers together',joints:[[20,0,25,35,20],[0,0,0,-6],[0,0,0,0],[0,0,0,6,0],[0,0,0,14,0]]},
  {id:'pinch',name:'Tip pinch',contact:['thumb','index'],joints:[[28,18,65,25,25],[40,65,45,-5],[0,0,0,0],[0,0,0,0,0],[0,0,0,0,0]]},
  {id:'gather',name:'All fingertips',contact:FINGERS,joints:[[45,12,70,20,20],[20,70,50,-18],[20,72,50,20],[0,72,50,10,10],[-8,52,37,15,16]]},
  {id:'heart',name:'Finger heart',joints:[[15,20,60,35,10],[25,75,35,8],[75,95,65,0],[80,95,65,0,3],[85,95,65,0,5]]}
];
const emptyJoints=()=>Object.fromEntries(FINGERS.map((f,i)=>[f,[...PRESETS[0].joints[i]]]));
const defaults={rigVersion:3,joints:emptyJoints(),finger:'index',preset:'open',contactSelection:['thumb','index'],contactActive:false,contactReached:false,rotation:-.1,age:'adult',hand:'right',skin:'#c89878',lighting:'day',intensity:100,direction:-35,background:'#e4e2eb',backgroundImage:null,shadow:true,grid:false,guides:false};
Object.assign(defaults,APPEARANCE_DEFAULTS);
Object.assign(defaults,{handCount:1,otherHand:null,pairSpacing:3.2,pairOrder:"right-first",yaw:0,pitch:0});
const storageKey='handform-scene-v1';
const backgroundColors=[{name:'Lilac',color:'#e4e2eb'},{name:'Cloud',color:'#f1f0f3'},{name:'Slate',color:'#b6c3cd'},{name:'Rose',color:'#dfc7c9'},{name:'Midnight',color:'#242334'}];
const skinColors=[{name:'Porcelain',color:'#edc6aa'},{name:'Sand',color:'#dcb08b'},{name:'Warm',color:'#c89878'},{name:'Amber',color:'#ab7654'},{name:'Umber',color:'#805239'},{name:'Espresso',color:'#4d3028'}];

function validState(value) {
  if(!value||typeof value!=='object')return clone(defaults);
  const state=clone(defaults);
  for(const f of LONG_FINGERS)if(Array.isArray(value.joints?.[f])&&value.joints[f].length>=4)state.joints[f]=limitFinger(f,value.joints[f],false);
  const previousPreset=(value.rigVersion||1)<2?PRESETS.find(p=>p.id===value.preset)?.joints[0]:undefined;
  state.joints.thumb=migrateThumb(value.joints?.thumb,previousPreset,false);
  if(Array.isArray(value.contactSelection))state.contactSelection=FINGERS.filter(f=>value.contactSelection.includes(f));
  for(const [key,values]of Object.entries({finger:FINGERS,preset:[...PRESETS.map(p=>p.id),'custom'],age:['child','adult','elder'],hand:['left','right'],lighting:['day','night','studio']}))if(values.includes(value[key]))state[key]=value[key];
  for(const key of ['skin','background'])if(/^#[0-9a-f]{6}$/i.test(value[key]))state[key]=value[key];
  for(const key of ['shadow','grid','guides','contactActive','contactReached'])if(typeof value[key]==='boolean')state[key]=value[key];
  if(Number.isFinite(value.intensity))state.intensity=Math.max(25,Math.min(175,value.intensity));
  if(Number.isFinite(value.direction))state.direction=Math.max(-180,Math.min(180,value.direction));
  for(const key of ["yaw","pitch"])if(Number.isFinite(value[key]))state[key]=Math.max(-Math.PI,Math.min(Math.PI,value[key]));
  state.pairOrder=value.pairOrder==="left-first"?"left-first":"right-first";
  if(Number.isFinite(value.rotation))state.rotation=Math.max(-Math.PI,Math.min(Math.PI,value.rotation));
  if(typeof value.backgroundImage==='string'&&/^data:image\/(png|jpeg|webp);base64,/.test(value.backgroundImage)&&value.backgroundImage.length<2500000)state.backgroundImage=value.backgroundImage;
  Object.assign(state,appearanceSettings({...APPEARANCE_DEFAULTS,...value}));
  state.handCount=value.handCount===2?2:1;state.pairSpacing=Number.isFinite(value.pairSpacing)?Math.max(2.5,Math.min(5.5,value.pairSpacing)):3.2;
  if(value.otherHand&&typeof value.otherHand==='object')state.otherHand=handPose(validState({...value.otherHand,otherHand:null,handCount:1}));
  return state;
}
let state=clone(defaults);
try{state=validState(JSON.parse(localStorage.getItem(storageKey)));}catch{}
let studio,ready=false,toastTimer;
let history=[clone(state)],historyIndex=0;
let saveWarningShown=false;
let saveTimer;
function toast(message){clearTimeout(toastTimer);$('toast').textContent=message;$('toast').hidden=false;toastTimer=setTimeout(()=>$('toast').hidden=true,3200);}
function saveScene(){clearTimeout(saveTimer);try{localStorage.setItem(storageKey,JSON.stringify(state));}catch{if(!saveWarningShown){toast('Browser storage is full. Your current scene still works.');saveWarningShown=true;}}}
function persist(){clearTimeout(saveTimer);saveTimer=setTimeout(saveScene,200);}
window.addEventListener('pagehide',saveScene);
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')saveScene();});
function apply({sync=true}={}){setAppearanceDefaults(state);studio?.apply(state);if(sync)syncUI();persist();}
function commit(){const snapshot=clone(state);if(JSON.stringify(history[historyIndex])===JSON.stringify(snapshot))return;history=history.slice(0,historyIndex+1);history.push(snapshot);if(history.length>60)history.shift();historyIndex=history.length-1;updateHistory();}
function change(update){
  if(update.hand&&state.handCount===2&&update.hand!==state.hand){const previous=handPose(state),other=state.otherHand||previous;Object.assign(state,clone(other));state.otherHand=previous;}
  if(update.handCount===2&&!state.otherHand)state.otherHand=handPose(state);
  Object.assign(state,update);
  if(update.age&&ready&&state.contactActive&&state.contactSelection.length>=2){const result=studio.meetFingertips(state,state.contactSelection);state.joints=result.joints;setContactStatus(result);}
  else if(update.age&&ready&&state.preset==='heart')state.joints=studio.fingerHeart(state);
  if(update.age&&ready&&state.otherHand){const other={...state,...state.otherHand};if(other.preset==='heart')state.otherHand.joints=studio.fingerHeart(other);else if(other.contactActive&&other.contactSelection?.length>=2){const result=studio.meetFingertips(other,other.contactSelection);state.otherHand.joints=result.joints;state.otherHand.contactReached=result.ok;}}
  if(update.age||update.hand)renderJointControls();
  apply();if(state.handCount===2&&(update.age||update.hand))studio?.fitHands();commit();
}
function updateHistory(){$('undo').disabled=historyIndex===0;$('redo').disabled=historyIndex===history.length-1;}
function undo(){if(historyIndex>0){state=clone(history[--historyIndex]);renderJointControls();apply();updateHistory();toast('Undid last change');}}
function redo(){if(historyIndex<history.length-1){state=clone(history[++historyIndex]);renderJointControls();apply();updateHistory();toast('Redid change');}}
function setPreset(id){
  const preset=PRESETS.find(p=>p.id===id);if(!preset)return;
  state.preset=id;state.rotation=id==='thumbs-up'?-.95:-.1;
  state.contactActive=!!preset.contact;
  FINGERS.forEach((f,i)=>state.joints[f]=f==='thumb'?limitThumb(preset.joints[i]):limitFinger(f,preset.joints[i]));
  if(preset.contact&&studio){state.contactSelection=[...preset.contact];const result=studio.meetFingertips(state,preset.contact);state.joints=result.joints;setContactStatus(result);}
  else if(id==='heart'&&studio){state.joints=studio.fingerHeart(state);$('contact-status').textContent='Thumb and index cross into a small finger heart.';}
  else $('contact-status').textContent='Choose two or more fingertips to meet.';
  renderJointControls();apply();if(state.handCount===2)studio?.fitHands();commit();
}
function contactMessage(result){return result.ok?(result.fingers.length===2?'Fingertips touching. Fine-tune any joint below.':'Fingertips gathered into a touching cluster.'):'Closest reach within the joint limits. Try a different finger selection.';}
function setContactStatus(result){state.contactReached=result.ok;$('contact-status').textContent=contactMessage(result);}
function meetSelectedFingertips(){
  if(!ready)return;
  if(state.contactSelection.length<2){toast('Select at least two fingers.');return;}
  const result=studio.meetFingertips(state,state.contactSelection);
  setContactStatus(result);
  if(result.joints){state.joints=result.joints;state.preset='custom';state.contactActive=true;renderJointControls();apply();commit();}
}
const formatValue=value=>Number(value.toFixed(1)).toString();
function fillRange(input){const percent=(Number(input.value)-Number(input.min))/(Number(input.max)-Number(input.min))*100;input.style.setProperty('--range',`${percent}%`);}
function renderJointControls(){
  $('finger-title').textContent=names[state.finger];
  const controls=state.finger==='thumb'?thumbRanges(state.joints.thumb,true):fingerRanges(state.finger,state.joints[state.finger],state.hand);
  $('thumb-guidance').hidden=state.finger!=='thumb';
  $('finger-guidance').hidden=state.finger==='thumb';$('curl-control').hidden=state.finger==='thumb';
  $('joint-controls').innerHTML=controls.map((control,i)=>`<div class="joint-control"><div class="range-row"><label for="joint-${i}">${control.label}</label><output id="joint-${i}-value" for="joint-${i}">${formatValue(state.joints[state.finger][i])}${control.unit}</output></div><input type="range" id="joint-${i}" min="${control.min}" max="${control.max}" step="any" value="${state.joints[state.finger][i]}" data-joint="${i}"><div class="range-limits"><span>${control.left}</span><span>${control.right}</span></div></div>`).join('');
  $('joint-controls').querySelectorAll('input').forEach(input=>{
    fillRange(input);
    input.addEventListener('input',()=>{
      const index=Number(input.dataset.joint);state.joints[state.finger][index]=Number(input.value);state.preset='custom';state.contactActive=false;
      if(state.finger==='thumb'){
        state.joints.thumb=limitThumb(state.joints.thumb,index);
      }else state.joints[state.finger]=limitFinger(state.finger,state.joints[state.finger]);
      const ranges=state.finger==='thumb'?thumbRanges(state.joints.thumb,true):fingerRanges(state.finger,state.joints[state.finger],state.hand);
      $('joint-controls').querySelectorAll('input').forEach((slider,i)=>{slider.min=ranges[i].min;slider.max=ranges[i].max;slider.value=state.joints[state.finger][i];$(slider.id+'-value').textContent=formatValue(Number(slider.value))+ranges[i].unit;fillRange(slider);});
      $('contact-status').textContent='Custom pose. Bring tips together to reconnect.';
      apply();
    });
    input.addEventListener('change',commit);
  });
}
function focusThumbControls(){
  if(!matchMedia('(min-width: 651px)').matches)return;
  const panel=document.querySelector('.panel-scroll');
  panel.scrollTop+=$('finger-picker').getBoundingClientRect().top-panel.getBoundingClientRect().top-8;
}
function selectFinger(finger){state.finger=finger;renderJointControls();apply();focusThumbControls();}
function syncUI(){
  document.querySelectorAll('[data-hand-count]').forEach(button=>{const selected=Number(button.dataset.handCount)===state.handCount;button.classList.toggle('active',selected);button.setAttribute('aria-pressed',selected);});
  for(const [id,key]of [['hand-yaw','yaw'],['hand-pitch','pitch'],['hand-roll','rotation']]){$(id).value=Math.round((state[key]||0)*180/Math.PI);$(id+'-value').textContent=$(id).value+' deg';fillRange($(id));}
  $('pair-order').value=state.pairOrder;
  $('pair-controls').hidden=state.handCount!==2;$('pair-spacing').value=state.pairSpacing;$('pair-spacing-value').textContent=state.pairSpacing.toFixed(1);fillRange($('pair-spacing'));
  document.querySelectorAll('[data-edit-hand]').forEach(button=>{const selected=button.dataset.editHand===state.hand;button.classList.toggle('active',selected);button.setAttribute('aria-pressed',selected);});
  $('editing-hand-label').textContent=state.handCount===2?`Editing ${state.hand} hand`:'Pose your hand';
  document.querySelectorAll('[data-hand-style]').forEach(button=>{const active=button.dataset.handStyle===state.handStyle;button.classList.toggle('active',active);button.setAttribute('aria-pressed',active);});
  $('skin-surface').value=state.skinSurface;$('natural-nails').checked=state.nails;
  for(const [id,key,unit]of [['skin-detail','skinDetail','%'],['vein-detail','veinDetail','%'],['muscle-detail','muscleDetail','%'],['nail-length','nailLength',' mm']]){$(id).value=state[key];$(id+'-value').textContent=state[key]+unit;fillRange($(id));$(id).disabled=state.skinSurface==='classic'||(key==='nailLength'&&!state.nails);}
  $('natural-nails').disabled=state.skinSurface==='classic';
  document.querySelectorAll('[data-preset]').forEach(button=>{const active=button.dataset.preset===state.preset;button.classList.toggle('active',active);button.setAttribute('aria-pressed',active);const preset=PRESETS.find(p=>p.id===button.dataset.preset);button.disabled=!ready&&!!(preset?.contact||preset?.id==='heart');});
  document.querySelectorAll('[data-finger]').forEach(button=>{const active=button.dataset.finger===state.finger;button.classList.toggle('active',active);button.setAttribute('aria-pressed',active);});
  document.querySelectorAll('[data-age]').forEach(button=>{const active=button.dataset.age===state.age;button.classList.toggle('active',active);button.setAttribute('aria-pressed',active);});
  document.querySelectorAll('[data-hand]').forEach(button=>button.classList.toggle('active',button.dataset.hand===state.hand));
  document.querySelectorAll('[data-skin]').forEach(button=>{const active=button.dataset.skin===state.skin;button.classList.toggle('active',active);button.setAttribute('aria-pressed',active);});
  document.querySelectorAll('[data-light]').forEach(button=>button.classList.toggle('active',button.dataset.light===state.lighting));
  document.querySelectorAll('[data-background]').forEach(button=>button.classList.toggle('active',!state.backgroundImage&&button.dataset.background===state.background));
  $('model-label').textContent=`${state.age.charAt(0).toUpperCase()+state.age.slice(1)} \u00b7 ${state.handStyle==='man'?'Man':'Woman'} \u00b7 ${state.handCount===2?'Both hands':state.hand==='left'?'Left hand':'Right hand'}`;
  $('pose-label').textContent=PRESETS.find(p=>p.id===state.preset)?.name||'Custom pose';
  document.querySelectorAll('[data-contact-finger]').forEach(input=>input.checked=state.contactSelection.includes(input.dataset.contactFinger));
  $('meet-fingertips').disabled=!ready||state.contactSelection.length<2;
  if(state.contactActive)$('contact-status').textContent=contactMessage({ok:state.contactReached,fingers:state.contactSelection});
  else if(state.preset==='heart')$('contact-status').textContent='Thumb and index cross into a small finger heart.';
  else $('contact-status').textContent=state.preset==='custom'?'Custom pose. Bring tips together to reconnect.':'Choose two or more fingertips to meet.';
  if(state.finger!=='thumb'){$('finger-curl').value=Math.round(Math.max(0,state.joints[state.finger][1]));$('finger-curl-value').textContent=$('finger-curl').value+'%';fillRange($('finger-curl'));}
  $('light-intensity').value=state.intensity;$('light-intensity-value').textContent=state.intensity+'%';fillRange($('light-intensity'));
  $('light-direction').value=state.direction;$('light-direction-value').textContent=state.direction+'\u00b0';fillRange($('light-direction'));
  $('background-color').value=state.background;$('remove-background').hidden=!state.backgroundImage;
  $('shadow-toggle').checked=state.shadow;
  for(const [id,key]of [['toggle-joints','guides'],['toggle-grid','grid']]){$(id).classList.toggle('active',state[key]);$(id).setAttribute('aria-pressed',state[key]);}
  const color=state.background.replace('#','');const luminance=.2126*parseInt(color.slice(0,2),16)+.7152*parseInt(color.slice(2,4),16)+.0722*parseInt(color.slice(4,6),16);
  $('viewport').classList.toggle('night-scene',luminance<110);
}

function makeUI(){
  for(const [id,key]of [['hand-yaw','yaw'],['hand-pitch','pitch'],['hand-roll','rotation']]){
    $(id).addEventListener('input',()=>{state[key]=Number($(id).value)*Math.PI/180;apply();});$(id).addEventListener('change',()=>{studio?.fitHands();commit();});
  }
  $('pair-order').addEventListener('change',()=>{change({pairOrder:$('pair-order').value});studio?.fitHands();});
  for(const surface of ['palms','backs'])$('pair-'+surface).addEventListener('click',()=>{
    const yaw=surface==='backs'?Math.PI:0;
    change({handCount:2,yaw,pitch:0,rotation:0,pairOrder:surface==='backs'?'left-first':'right-first',otherHand:{...handPose(state.otherHand||state),yaw,pitch:0,rotation:0}});
    studio.resetCamera('palm');studio.fitHands();
  });

  document.querySelectorAll('[data-hand-count]').forEach(button=>button.addEventListener('click',()=>change({handCount:Number(button.dataset.handCount)})));
  document.querySelectorAll('[data-edit-hand]').forEach(button=>button.addEventListener('click',()=>change({hand:button.dataset.editHand})));
  $('copy-other-hand').addEventListener('click',()=>change({otherHand:handPose(state)}));
  $('pair-spacing').addEventListener('input',()=>{state.pairSpacing=Number($('pair-spacing').value);apply();studio?.fitHands();});$('pair-spacing').addEventListener('change',commit);
  document.querySelectorAll('[data-hand-style]').forEach(button=>button.addEventListener('click',()=>change({handStyle:button.dataset.handStyle})));
  $('skin-surface').addEventListener('change',()=>change({skinSurface:$('skin-surface').value}));
  $('natural-nails').addEventListener('change',()=>change({nails:$('natural-nails').checked}));
  for(const [id,key]of [['skin-detail','skinDetail'],['vein-detail','veinDetail'],['muscle-detail','muscleDetail'],['nail-length','nailLength']]){$(id).addEventListener('input',()=>{state[key]=Number($(id).value);apply();});$(id).addEventListener('change',commit);}
  // These small, original outline gestures show instantly, then become live 3D previews.
  $('preset-grid').innerHTML=PRESETS.slice(0,6).map(p=>`<button class="preset-card" data-preset="${p.id}" aria-pressed="false"><img id="preview-${p.id}" src="./assets/favicon.svg" alt="" width="90" height="75"><span>${p.name}</span></button>`).join('');
  $('gesture-actions').innerHTML=PRESETS.slice(6).map(p=>`<button class="gesture-button" data-preset="${p.id}" aria-pressed="false">${p.name}</button>`).join('');
  document.querySelectorAll('[data-preset]').forEach(button=>button.addEventListener('click',()=>setPreset(button.dataset.preset)));
  $('finger-picker').innerHTML=FINGERS.map(f=>`<button class="finger-button" data-finger="${f}" aria-pressed="false">${f==='pinky'?'Little':f.charAt(0).toUpperCase()+f.slice(1)}</button>`).join('');
  document.querySelectorAll('[data-finger]').forEach(button=>button.addEventListener('click',()=>selectFinger(button.dataset.finger)));
  $('contact-fingers').innerHTML=FINGERS.map(f=>`<label class="contact-finger"><input type="checkbox" data-contact-finger="${f}" ${state.contactSelection.includes(f)?'checked':''}><span>${f==='pinky'?'Little':f.charAt(0).toUpperCase()+f.slice(1)}</span></label>`).join('');
  document.querySelectorAll('[data-contact-finger]').forEach(input=>input.addEventListener('change',()=>{state.contactSelection=FINGERS.filter(f=>document.querySelector(`[data-contact-finger="${f}"]`).checked);state.contactActive=false;apply();}));
  $('meet-fingertips').addEventListener('click',meetSelectedFingertips);
  $('finger-curl').addEventListener('input',()=>{const values=state.joints[state.finger],cup=values[4];state.joints[state.finger]=guidedCurl(state.finger,Number($('finger-curl').value),values[3]);if(cup!==undefined)state.joints[state.finger][4]=cup;state.preset='custom';state.contactActive=false;renderJointControls();apply();});
  $('finger-curl').addEventListener('change',commit);
  $('age-options').innerHTML=[['child','Child','Shorter fingers, full pads, soft skin'],['adult','Adult','Natural creases, tendons and skin detail'],['elder','Elder','Fine wrinkles, age spots, visible veins']].map(([id,name,desc])=>`<button class="age-card" data-age="${id}"><span class="age-icon">${icon('hand')}</span><span><strong>${name}</strong><small>${desc}</small></span><span class="age-radio"></span></button>`).join('');
  document.querySelectorAll('[data-age]').forEach(button=>button.addEventListener('click',()=>change({age:button.dataset.age})));
  document.querySelectorAll('[data-hand]').forEach(button=>button.addEventListener('click',()=>change({hand:button.dataset.hand})));
  $('skin-tones').innerHTML=skinColors.map(s=>`<button class="swatch" data-skin="${s.color}" style="--swatch:${s.color}" aria-label="${s.name} skin tone" title="${s.name}" aria-pressed="false"></button>`).join('');
  document.querySelectorAll('[data-skin]').forEach(button=>button.addEventListener('click',()=>change({skin:button.dataset.skin})));
  $('backgrounds').innerHTML=backgroundColors.map(b=>`<button class="background-option" data-background="${b.color}" style="--swatch:${b.color}"><span></span>${b.name}</button>`).join('');
  document.querySelectorAll('[data-background]').forEach(button=>button.addEventListener('click',()=>change({background:button.dataset.background,backgroundImage:null})));
  document.querySelectorAll('[data-light]').forEach(button=>button.addEventListener('click',()=>{const lighting=button.dataset.light;change({lighting,...(!state.backgroundImage&&(lighting==='night'||state.background==='#242334')?{background:lighting==='night'?'#242334':'#e4e2eb'}:{})});}));
  document.querySelectorAll('[data-tab]').forEach(button=>button.addEventListener('click',()=>{document.querySelectorAll('[data-tab]').forEach(b=>{b.classList.toggle('active',b===button);b.setAttribute('aria-selected',b===button);});document.querySelectorAll('.tab-content').forEach(section=>section.hidden=section.id!==`tab-${button.dataset.tab}`);}));
  $('reset-pose').addEventListener('click',()=>{setPreset('open');toast('Pose reset to an open palm');});
  $('undo').addEventListener('click',undo);$('redo').addEventListener('click',redo);
  for(const [id,key]of [['light-intensity','intensity'],['light-direction','direction']]){$(id).addEventListener('input',()=>{state[key]=Number($(id).value);apply();});$(id).addEventListener('change',commit);}
  $('background-color').addEventListener('input',()=>{state.background=$('background-color').value;state.backgroundImage=null;apply();});$('background-color').addEventListener('change',commit);
  $('shadow-toggle').addEventListener('change',()=>change({shadow:$('shadow-toggle').checked}));
  $('toggle-joints').addEventListener('click',()=>change({guides:!state.guides}));
  $('toggle-grid').addEventListener('click',()=>change({grid:!state.grid}));
  $('background-upload').addEventListener('change',async event=>{
    const file=event.target.files[0];if(!file)return;
    if(!['image/png','image/jpeg','image/webp'].includes(file.type)){toast('Choose a PNG, JPG, or WebP image.');return;}
    if(file.size>20*1024*1024){toast('Choose an image smaller than 20 MB.');return;}
    try{
      const bitmap=await createImageBitmap(file);const c=document.createElement('canvas');const ratio=Math.min(1,1600/Math.max(bitmap.width,bitmap.height));c.width=Math.round(bitmap.width*ratio);c.height=Math.round(bitmap.height*ratio);c.getContext('2d').drawImage(bitmap,0,0,c.width,c.height);bitmap.close();change({backgroundImage:c.toDataURL('image/jpeg',.82)});toast('Background added');
    }catch{toast('This image could not be opened. Please choose another.');}finally{event.target.value='';}
  });
  $('remove-background').addEventListener('click',()=>change({backgroundImage:null}));
  document.querySelectorAll('[data-view]').forEach(button=>button.addEventListener('click',()=>{studio?.resetCamera(button.dataset.view);document.querySelectorAll('[data-view]').forEach(b=>b.classList.toggle('active',b===button));}));
  $('reset-view').addEventListener('click',()=>{studio?.resetCamera();document.querySelectorAll('[data-view]').forEach(b=>b.classList.toggle('active',b.dataset.view==='palm'));toast('Camera reset');});
  $('zoom-in').addEventListener('click',()=>studio?.zoom(.9));$('zoom-out').addEventListener('click',()=>studio?.zoom(1.1));
  $('fullscreen').addEventListener('click',async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await $('viewport').requestFullscreen();}catch{toast('Full screen is not supported in this browser.');}});
  for(const[id,dialog]of [['help-button','help-dialog'],['export-button','export-dialog']])$(id).addEventListener('click',()=>$(dialog).showModal());
  document.querySelectorAll('.close-dialog').forEach(button=>button.addEventListener('click',()=>button.closest('dialog').close()));
  document.querySelectorAll('dialog').forEach(dialog=>dialog.addEventListener('click',event=>{const r=dialog.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)dialog.close();}));
  $('download-image').addEventListener('click',async()=>{
    if(!ready)return;
    const button=$('download-image');button.disabled=true;button.innerHTML=icon('download')+'Creating your image…';
    try{
      const choice=$('export-size').value;const rect=$('viewport').getBoundingClientRect();const[width,height]=choice==='viewport'?[Math.round(rect.width*2),Math.round(rect.height*2)]:choice.split('x').map(Number);
      const blob=await studio.exportPNG(width,height,$('export-transparent').checked);const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=`handform-${state.age}-${state.preset}-${width}x${height}.png`;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),10000);$('export-dialog').close();toast('Your hand image is ready. Downloaded as PNG.');
    }catch(error){console.error(error);toast('Export could not finish. Please try again.');}finally{button.disabled=false;button.innerHTML=icon('download')+'Download PNG';}
  });
  let down; $('hand-canvas').addEventListener('pointerdown',e=>down=[e.clientX,e.clientY]);$('hand-canvas').addEventListener('pointerup',e=>{if(down&&Math.hypot(e.clientX-down[0],e.clientY-down[1])<5){const finger=studio?.pickFinger(e.clientX,e.clientY);if(finger){selectFinger(finger);document.querySelector('[data-tab=pose]').click();}}});
  document.addEventListener('keydown',event=>{if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='z'&&!['INPUT','TEXTAREA'].includes(event.target.tagName)){event.preventDefault();event.shiftKey?redo():undo();}});
  renderJointControls();syncUI();
}

async function initialize(){
  makeUI();
  try{
    studio=new HandStudio($('hand-canvas'),zoom=>$('zoom-label').textContent=zoom+'%');
    await studio.load();
    // Use the same loaded model and rig to generate accurate gesture previews.
    const original=clone(state);
    for(const preset of PRESETS.slice(0,6)){
      const thumbState={...clone(defaults),guides:false,grid:false,shadow:false,background:'#2a2b31'};
      FINGERS.forEach((f,i)=>thumbState.joints[f]=[...preset.joints[i]]);
      thumbState.rotation=preset.id==='thumbs-up'?-.95:-.1;
      studio.apply(thumbState);
      const oldAspect=studio.camera.aspect;
      studio.camera.aspect=1.2;studio.camera.updateProjectionMatrix();
      studio.renderer.setSize(180,150,false);
      $('preview-'+preset.id).src=studio.renderThumbnail();
      studio.camera.aspect=oldAspect;studio.camera.updateProjectionMatrix();
    }
    state=original;studio.resize();apply();
    if(state.finger==='thumb')focusThumbControls();
    $('loading').hidden=true;$('export-button').disabled=false;$('generate-dataset').disabled=false;$('render-status').textContent='Live 3D preview';ready=true;syncUI();
    window.__handform={get state(){return clone(state)},studio,presets:PRESETS,setHandCount:count=>change({handCount:count===2?2:1})};
  }catch(error){console.error('Handform initialization:',error);$('loading').innerHTML=`<strong>We couldn’t start the 3D preview.</strong><span>Check that WebGL is enabled, then reload this page.</span><button class="secondary-button" id="retry-load">Try again</button>`;$('retry-load').addEventListener('click',()=>location.reload());$('render-status').textContent='Preview unavailable';}
}
initialize();
