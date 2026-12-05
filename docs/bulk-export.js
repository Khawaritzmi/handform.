import {AGE_LABELS,BACKGROUNDS,createBulkPlan,labelsCSV} from './bulk-plan.js';
import {StoredZIP} from './bulk-zip.js';
import {BulkRenderer,captureSource} from './bulk-renderer.js';

const $=id=>document.getElementById(id),icon=name=>`<svg aria-hidden="true"><use href="#i-${name}"/></svg>`;
const wait=()=>new Promise(resolve=>setTimeout(resolve,0));
const escapeHTML=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
const slider=(key,label,min,max,value,unit='°')=>`<div class="bulk-slider"><label for="bulk-${key}">${label}<output id="bulk-${key}-value">${value}${unit}</output></label><input id="bulk-${key}" type="range" min="${min}" max="${max}" value="${value}" data-unit="${unit}"></div>`;
const range=(key,label,min,max,a,b,unit='°')=>`<div class="bulk-range"><label>${label}</label><div><label><span>Min ${unit}</span><input id="bulk-${key}-min" type="number" min="${min}" max="${max}" value="${a}" step="1"></label><label><span>Max ${unit}</span><input id="bulk-${key}-max" type="number" min="${min}" max="${max}" value="${b}" step="1"></label></div></div>`;

class BulkExport{
  constructor(){this.busy=false;this.mount();this.bind();window.__bulkExport=this;}
  mount(){
    const dialog=document.createElement('dialog');dialog.id='bulk-dialog';dialog.setAttribute('aria-labelledby','bulk-heading');
    dialog.innerHTML=`<div class="bulk-dialog-heading"><div><p class="eyebrow">ONE GESTURE. A WHOLE SET.</p><h2 id="bulk-heading">Automatic bulk export</h2><p id="bulk-source-label">The current hand, captured for your export.</p></div><button id="bulk-close" class="icon-button" aria-label="Close bulk export">${icon('close')}</button></div>
      <div class="bulk-layout"><div class="bulk-preview-column"><div class="bulk-preview-body"><canvas id="bulk-canvas" aria-label="Export scene preview"></canvas><span id="bulk-preview-loading">Preparing your export preview…</span></div><p class="bulk-preview-caption">Export preview · the original scene stays as you left it.</p><button id="bulk-save-preview" class="secondary-button full-width" disabled>${icon('download')}Save preview image</button><div class="bulk-status" id="bulk-status" role="status" aria-live="polite">Choose how many images to export.</div><progress id="bulk-progress" max="1" value="0" hidden aria-label="Bulk export progress"></progress><button id="bulk-download" class="secondary-button full-width" hidden>${icon('download')}Download completed images</button></div>
      <div class="bulk-settings"><fieldset id="bulk-options"><legend class="sr-only">Export settings</legend><div class="bulk-basic"><label for="bulk-count">How many images?<input id="bulk-count" type="number" min="1" max="1000" step="1" value="30" required></label><label for="bulk-size">Image size<select id="bulk-size"><option value="512">512 × 512</option><option value="1024" selected>1024 × 1024</option><option value="1920">1920 × 1920</option></select></label></div>
      <div class="bulk-stratify"><span>Stratify?</span><div role="group" aria-label="Stratify export"><label><input type="radio" name="bulk-stratify" value="yes" checked>Yes · balanced</label><label><input type="radio" name="bulk-stratify" value="no">No · random</label></div><p>Yes balances each selected hand appearance, age group, lighting condition, and background. Turn and distance ranges are spread evenly. No samples the same choices randomly.</p></div>
      <div id="bulk-summary" class="bulk-summary"></div>
      <h3>Groups to include</h3><p class="bulk-help">Each exported image uses one choice from each group.</p>
      <div class="bulk-check-group"><span>Hand appearance</span><div><label><input type="checkbox" name="bulk-hand-styles" value="woman" checked>Woman</label><label><input type="checkbox" name="bulk-hand-styles" value="man" checked>Man</label></div><small>Skin tone, surface details, and nails follow the Model settings.</small></div>
      <div class="bulk-check-group"><span>Hand age</span><div>${Object.entries(AGE_LABELS).map(([age,label])=>`<label><input type="checkbox" name="bulk-ages" value="${age}" checked>${label}</label>`).join('')}</div><small>Young uses the studio’s child proportions.</small></div>
      <div class="bulk-check-group"><span>Lighting</span><div>${['day','night','studio'].map(value=>`<label><input type="checkbox" name="bulk-lights" value="${value}" checked>${value[0].toUpperCase()+value.slice(1)}</label>`).join('')}</div></div>
      <div class="bulk-check-group"><span>Backgrounds</span><div>${BACKGROUNDS.map(bg=>`<label><input type="checkbox" name="bulk-backgrounds" value="${bg.id}" ${bg.id!=='custom'?'checked':''}><i style="background:${bg.color}"></i>${bg.name}</label>`).join('')}</div><label class="bulk-color">Custom background<input id="bulk-custom-color" type="color" value="#dfc7c9"></label></div>
      <details class="bulk-scene" open><summary>Adjust the export scene</summary><p class="bulk-help">The preview shows one example. The set uses your selected groups and the variation ranges below.</p><div class="bulk-select-grid"><label for="bulk-preview-age">Preview age<select id="bulk-preview-age"><option value="child">Young (child)</option><option value="adult" selected>Adult</option><option value="elder">Elder</option></select></label><label for="bulk-preview-light">Preview lighting<select id="bulk-preview-light"><option value="day">Day</option><option value="night">Night</option><option value="studio">Studio</option></select></label><label for="bulk-preview-bg">Preview background<select id="bulk-preview-bg">${BACKGROUNDS.map(bg=>`<option value="${bg.id}">${bg.name}</option>`).join('')}</select></label></div>
      ${slider('intensity','Light intensity',25,175,100,'%')}${slider('direction','Light direction',-180,180,-35)}${slider('yaw','Turn around the hand',-180,180,0)}${slider('pitch','Camera elevation',-60,60,0)}${slider('roll','Hand rotation',-180,180,0)}${slider('distance','Camera distance',80,200,100,'%')}<p class="bulk-help">100% distance fits the whole hand. Larger values move the camera farther away.</p><label class="bulk-shadow"><input id="bulk-shadow" type="checkbox">Ground shadow</label></details>
      <details class="bulk-variations" open><summary>Automatic variation ranges</summary><p class="bulk-help">Angles are offsets from the preview. Distance is a percentage of the preview distance.</p><div class="bulk-range-grid">${range('turn','Turn',-90,90,-40,40)}${range('elevation','Elevation',-30,30,-12,12)}${range('rotation','Hand rotation',-90,90,-15,15)}${range('zoom','Camera distance',100,180,100,145,'%')}</div></details>
      <details class="bulk-repro"><summary>Reproducibility</summary><label for="bulk-seed">Random seed<input id="bulk-seed" type="number" min="0" max="4294967295" step="1"></label><p class="bulk-help">The same pose, settings, and seed reproduce the export plan.</p></details>
      <p class="bulk-help">One ZIP includes all PNGs, labels.csv, and manifest.json with exact scene and camera settings. Age and appearance variations share the articulated hand rig, with realistic skin and nails from Model settings.</p></fieldset></div></div>
      <div class="bulk-footer"><span id="bulk-validation" role="status"></span><div><button id="bulk-cancel" class="secondary-button" hidden>Cancel export</button><button id="bulk-start" class="primary-button" disabled>${icon('download')}Export 30 images</button></div></div>`;
    document.body.append(dialog);this.dialog=dialog;
    const countGroup=document.createElement('div');countGroup.className='bulk-check-group';countGroup.innerHTML='<span>Hands in each image</span><div><label><input type="checkbox" name="bulk-hand-counts" value="1" checked>One hand</label><label><input type="checkbox" name="bulk-hand-counts" value="2">Both hands</label></div>';dialog.querySelector('.bulk-check-group').before(countGroup);
    const countPreview=document.createElement('label');countPreview.htmlFor='bulk-preview-hands';countPreview.innerHTML='Preview hands<select id="bulk-preview-hands"><option value="1">One hand</option><option value="2">Both hands</option></select>';dialog.querySelector('.bulk-select-grid').prepend(countPreview);
    const style=document.createElement('label');style.htmlFor='bulk-preview-style';style.innerHTML='Preview appearance<select id="bulk-preview-style"><option value="woman">Woman</option><option value="man">Man</option></select>';dialog.querySelector('.bulk-select-grid').prepend(style);
    const insert=(id,text,parent)=>{const button=document.createElement('button');button.id=id;button.type='button';button.className='secondary-button';button.innerHTML=icon('download')+text;parent.append(button);button.addEventListener('click',()=>this.open());return button;};
    insert('bulk-open-studio','Automatic bulk export',$('export-dialog')).classList.add('full-width','bulk-launch');
    insert('bulk-open-live','Automatic bulk export',$('tab-live')).classList.add('full-width','bulk-launch');
  }
  bind(){
    $('bulk-close').addEventListener('click',()=>this.dialog.close());this.dialog.addEventListener('close',()=>{this.previewRenderer?.studio.renderer.setAnimationLoop(null);});this.dialog.addEventListener('cancel',event=>{if(this.busy){event.preventDefault();this.cancel();}});
    $('bulk-options').addEventListener('input',event=>{if(event.target.name==='bulk-hand-counts'){const selected=[...this.dialog.querySelectorAll('[name=bulk-hand-counts]:checked')];if(selected.length===1)$('bulk-preview-hands').value=selected[0].value;}if(event.target.id==='bulk-custom-color'){$('bulk-preview-bg').value='custom';document.querySelector('[name="bulk-backgrounds"][value="custom"]').checked=true;}this.schedulePreview();});
    $('bulk-start').addEventListener('click',()=>this.run());$('bulk-cancel').addEventListener('click',()=>this.cancel());$('bulk-download').addEventListener('click',()=>this.download());$('bulk-save-preview').addEventListener('click',()=>this.savePreview());
    window.addEventListener('resize',()=>{if(this.dialog.open&&!this.busy)this.schedulePreview();});window.addEventListener('pagehide',()=>{this.cancelRequested=true;});
    const liveExport = $('live-export');
    const syncLive = () => { $('bulk-open-live').disabled = liveExport.disabled; };
    syncLive();
    new MutationObserver(syncLive).observe(liveExport, {attributes:true, attributeFilter:['disabled']});
    $('generate-dataset').addEventListener('click', () => this.open());
  }
  notify(message,type=''){const box=$('bulk-status');box.textContent=message;box.className='bulk-status '+type;}
  async open(){
    if(this.busy)return;
    try{this.source=captureSource();}catch(error){const toast=$('toast');toast.textContent=error.message;toast.hidden=false;setTimeout(()=>toast.hidden=true,4000);return;}
    $('export-dialog').close();if(!this.dialog.open)this.dialog.showModal();$('bulk-source-label').textContent=`${this.source.kind==='studio'?'Studio':this.source.kind==='live'?'Live Hand':'Prompt'} · ${this.source.title} · current gesture`;
    this.archive=null;this.rows=[];this.zipBlob=null;this.manifest=null;$('bulk-download').hidden=true;$('bulk-progress').hidden=true;$('bulk-preview-loading').hidden=false;$('bulk-start').disabled=true;
    const state=this.source.state;this.setValue('preview-hands',state.handCount||1);this.dialog.querySelectorAll('[name=bulk-hand-counts]').forEach(input=>input.checked=Number(input.value)===(state.handCount||1));this.setValue('preview-style',state.handStyle);this.setValue('preview-age',state.age);this.setValue('preview-light',state.lighting);this.setValue('intensity',state.intensity);this.setValue('direction',state.direction);this.setValue('yaw',Math.round(this.source.yaw));this.setValue('pitch',Math.round(this.source.pitch));this.setValue('roll',this.source.tracked?0:Math.round((state.rotation||0)*180/Math.PI));this.setValue('distance',100);$('bulk-seed').value=crypto.getRandomValues(new Uint32Array(1))[0];
    this.notify('Preparing the captured gesture…');
    try{if(!this.rendererPromise)this.rendererPromise=(async()=>{this.previewRenderer=new BulkRenderer();await this.previewRenderer.load($('bulk-canvas'));this.previewRenderer.onBackgroundError=error=>{this.notify(error.message,'error');$('bulk-start').disabled=true;$('bulk-save-preview').disabled=true;};return this.previewRenderer;})().catch(error=>{this.rendererPromise=null;throw error;});await this.rendererPromise;this.previewRenderer.setSource(this.source);$('bulk-preview-loading').hidden=true;this.notify('Ready. Adjust the scene or export the whole set.');this.refresh();}
    catch(error){this.notify('The export preview could not load: '+error.message,'error');}
  }
  setValue(key,value){$('bulk-'+key).value=value;}
  config(){
    const read=key=>{const el=$('bulk-'+key);return el.value.trim()===''?NaN:Number(el.value);},checked=name=>[...document.querySelectorAll(`[name="bulk-${name}"]:checked`)].map(el=>el.value);
    const backgrounds=BACKGROUNDS.filter(bg=>checked('backgrounds').includes(bg.id)).map(bg=>({...bg,color:bg.id==='custom'?$('bulk-custom-color').value:bg.color}));
    const previewBackground=BACKGROUNDS.find(bg=>bg.id===$('bulk-preview-bg').value);return {count:read('count'),size:read('size'),seed:read('seed'),stratify:document.querySelector('[name="bulk-stratify"]:checked').value==='yes',ages:checked('ages'),handStyles:checked('hand-styles'),handCounts:checked('hand-counts').map(Number),lights:checked('lights'),backgrounds,preview:{handCount:read('preview-hands'),handStyle:$('bulk-preview-style').value,age:$('bulk-preview-age').value,light:$('bulk-preview-light').value,background:previewBackground.id==='custom'?$('bulk-custom-color').value:previewBackground.color,yaw:read('yaw'),pitch:read('pitch'),roll:read('roll'),distance:read('distance'),intensity:read('intensity'),direction:read('direction'),shadow:$('bulk-shadow').checked},ranges:{yaw:[read('turn-min'),read('turn-max')],pitch:[read('elevation-min'),read('elevation-max')],roll:[read('rotation-min'),read('rotation-max')],distance:[read('zoom-min'),read('zoom-max')]}};
  }
  previewRow(p){return {handCount:p.handCount,handStyle:p.handStyle,age:p.age,lighting:p.light,background:p.background,backgroundImageURL:p.backgroundImageURL,yaw:p.yaw,pitch:p.pitch,roll:p.roll,distance:p.distance,intensity:p.intensity,direction:p.direction,shadow:p.shadow};}
  schedulePreview(){clearTimeout(this.previewTimer);this.previewTimer=setTimeout(()=>this.refresh(),60);}
  refresh(){
    if(this.busy)return;for(const el of this.dialog.querySelectorAll('input[type="range"]'))$('bulk-'+el.id.slice(5)+'-value').textContent=el.value+el.dataset.unit;
    try{const plan=createBulkPlan(this.config());this.currentPlan=plan;$('bulk-validation').textContent='';$('bulk-start').disabled=!this.previewRenderer;$('bulk-start').innerHTML=icon('download')+`Export ${plan.config.count} image${plan.config.count===1?'':'s'}`;
      $('bulk-summary').textContent=(plan.config.stratify?'Balanced age counts: ':'Planned random age counts: ')+Object.entries(plan.summary.ages).map(([age,n])=>`${AGE_LABELS[age]} ${n}`).join(' · ');
      $('bulk-summary').textContent+=' · '+Object.entries(plan.summary.handStyles).map(([style,n])=>`${style==='man'?'Man':'Woman'} ${n}`).join(' · ');
      $('bulk-summary').textContent+=' · Hands: '+Object.entries(plan.summary.handCounts).map(([count,n])=>`${count==='2'?'Both':'Single'} ${n}`).join(' · ');
      if(plan.summary.backgroundGroups)$('bulk-summary').textContent+=' · Background themes: '+Object.entries(plan.summary.backgroundGroups).map(([theme,n])=>`${theme} ${n}`).join(' · ');
      if(this.previewRenderer){this.previewRenderer.preview(this.previewRow(plan.config.preview));$('bulk-save-preview').disabled=false;}
    }catch(error){this.currentPlan=null;$('bulk-start').disabled=true;$('bulk-save-preview').disabled=true;$('bulk-validation').textContent=error.message;$('bulk-summary').textContent='';}
  }
  lock(busy){this.busy=busy;$('bulk-options').disabled=busy;$('bulk-close').disabled=busy;$('bulk-cancel').hidden=!busy;$('bulk-cancel').disabled=false;$('bulk-start').disabled=busy;$('bulk-save-preview').disabled=busy;$('bulk-download').disabled=busy;}
  async run(){
    if(this.busy||!this.previewRenderer)return;let plan;try{plan=createBulkPlan(this.config());}catch(error){$('bulk-validation').textContent=error.message;return;}
    clearTimeout(this.previewTimer);this.lock(true);this.cancelRequested=false;this.archive=new StoredZIP();this.rows=[];this.zipBlob=null;$('bulk-download').hidden=true;$('bulk-progress').hidden=false;$('bulk-progress').value=0;$('bulk-progress').max=plan.config.count;const start=performance.now();let errorMessage;
    try{
      for(const planned of plan.rows){if(this.cancelRequested)break;const {blob,details}=await this.previewRenderer.image(planned,plan.config.size);if(this.cancelRequested)break;
        const filename=`images/hand-${String(planned.index).padStart(5,'0')}-${planned.ageGroup}-${planned.lighting}-${planned.backgroundId}.png`;await this.archive.add(filename,blob);const {backgroundImageURL,...record}=planned;this.rows.push({...record,filename,gesture:this.source.gesture || 'captured',...details});$('bulk-progress').value=this.rows.length;
        this.notify(`Rendering ${this.rows.length} / ${plan.config.count} images · ${((performance.now()-start)/1000).toFixed(1)} s`);await wait();
      }
    }catch(error){errorMessage=error.message;}
    try{
      if(this.rows.length){const source=this.source,complete=this.rows.length===plan.config.count;
        const actualCounts={ages:Object.fromEntries(plan.config.ages.map(age=>[age,this.rows.filter(r=>r.age===age).length])),lighting:Object.fromEntries(plan.config.lights.map(light=>[light,this.rows.filter(r=>r.lighting===light).length])),backgrounds:Object.fromEntries(plan.config.backgrounds.map(bg=>[bg.id,this.rows.filter(r=>r.backgroundId===bg.id).length]))};
        actualCounts.handCounts=Object.fromEntries(plan.config.handCounts.map(count=>[count,this.rows.filter(row=>row.handCount===count).length]));
        actualCounts.handStyles=Object.fromEntries(plan.config.handStyles.map(style=>[style,this.rows.filter(row=>row.handStyle===style).length]));
        const {backgroundImageURL,...portablePreview}=plan.config.preview;
        const portableSettings={...plan.config,preview:portablePreview,backgrounds:plan.config.backgrounds.map(({url,...background})=>background)};
        this.manifest={version:1,created:new Date().toISOString(),complete,status:complete?'complete':errorMessage?'error':'canceled',error:errorMessage,requested:plan.config.count,exported:this.rows.length,stratified:plan.config.stratify,stratification:'Balanced marginal counts for selected hand counts, appearance, age, light, and background groups; stratified continuous angles and distances. Full Cartesian combinations are not guaranteed. Partial sets may be unbalanced.',seed:plan.config.seed,source:{kind:source.kind,title:source.title,description:source.description,hand:source.state.hand,handCount:source.state.handCount||1,otherHand:source.state.otherHand,pairSpacing:source.state.pairSpacing,tracked:source.tracked,baseJoints:source.tracked?undefined:source.state.joints,trackedRig:source.snapshot},settings:portableSettings,backgroundAssets:[],plannedCounts:plan.summary,actualCounts,images:this.rows};await this.archive.add('manifest.json',JSON.stringify(this.manifest,null,2));await this.archive.add('labels.csv',labelsCSV(this.rows));this.zipBlob=this.archive.finish();$('bulk-download').hidden=false;$('bulk-download').textContent=this.manifest.complete?'Download ZIP again':`Download ${this.rows.length} completed images`;}
      if(errorMessage)this.notify(`Export stopped: ${errorMessage}${this.rows.length?' Your completed images can still be downloaded.':''}`,'error');
      else if(this.cancelRequested)this.notify(`Canceled after ${this.rows.length} / ${plan.config.count} images.${this.rows.length?' Download the completed images below.':''}`);
      else{this.notify(`${this.rows.length} images exported in one ZIP with labels and exact settings.`,'success');this.download();}
    }catch(error){this.notify('The ZIP could not be finalized: '+error.message,'error');}
    finally{this.lock(false);this.refresh();}
  }
  cancel(){if(!this.busy)return;this.cancelRequested=true;$('bulk-cancel').disabled=true;this.notify('Stopping after the current image…');}
  download(){if(!this.zipBlob)return;this.saveBlob(this.zipBlob,`handform-${this.manifest?.stratified?'stratified':'random'}-${this.rows.length}-images.zip`);}
  saveBlob(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),10000);}
  async savePreview(){if(this.busy||!this.currentPlan)return;$('bulk-save-preview').disabled=true;try{const {blob}=await this.previewRenderer.image(this.previewRow(this.currentPlan.config.preview),this.currentPlan.config.size);this.saveBlob(blob,'handform-export-preview.png');}catch(error){this.notify(error.message,'error');}finally{this.refresh();}}
}
new BulkExport();
