import {LiveHandRenderer,HAND_CONNECTIONS} from './live-retarget.js';

const $=id=>document.getElementById(id);
const icon=name=>`<svg aria-hidden="true"><use href="#i-${name}"/></svg>`;
const palette=['#f5bc91','#baa6f1','#87d7bf','#8fb9f7','#eba6c7'];

class VisionClient{
  constructor(){this.pending=new Map();this.nextId=0;}
  request(type,payload={},transfer=[]){
    if(!this.worker){
      this.worker=new Worker(new URL('./live-vision-worker.js',import.meta.url));
      this.worker.onmessage=({data})=>{const request=this.pending.get(data.id);if(!request)return;clearTimeout(request.timeout);this.pending.delete(data.id);data.type==='error'?request.reject(new Error(data.message)):request.resolve(data);};
      this.worker.onerror=()=>this.dispose(new Error('Hand tracking could not start. Reload the page and try again.'));
    }
    const id=++this.nextId;
    return new Promise((resolve,reject)=>{
      const timeout=setTimeout(()=>{this.pending.delete(id);reject(new Error('Hand tracking took too long to respond. Please try again.'));this.dispose();},90000);
      this.pending.set(id,{resolve,reject,timeout});
      try{this.worker.postMessage({id,type,...payload},transfer);}catch(error){clearTimeout(timeout);this.pending.delete(id);reject(error);}
    });
  }
  ready(){return this.initializing||=this.request('init').catch(error=>{this.initializing=null;throw error;});}
  dispose(error=new Error('Tracking stopped.')){this.worker?.terminate();this.worker=null;this.initializing=null;for(const request of this.pending.values()){clearTimeout(request.timeout);request.reject(error);}this.pending.clear();}
}

class LiveHand{
  constructor(){
    this.mode='camera';this.active=false;this.generation=0;this.frames=0;this.mirrors={camera:true,image:false};
    this.rawFrames={camera:document.createElement('canvas'),image:document.createElement('canvas')};this.sourceExists={camera:false,image:false};
    this.vision=new VisionClient();this.video=document.createElement('video');this.video.autoplay=true;this.video.muted=true;this.video.playsInline=true;
    this.mount();this.bind();
    window.__liveHand=this;
  }
  mount(){
    const tab=document.createElement('button');tab.className='tab';tab.dataset.tab='live';tab.setAttribute('aria-selected','false');tab.innerHTML=icon('camera')+'Live Hand';
    document.querySelector('.panel-tabs').append(tab);
    const panel=document.createElement('section');panel.id='tab-live';panel.className='tab-content';panel.hidden=true;
    panel.innerHTML=`<div class="section-heading"><h2>Live capture</h2><span>MediaPipe</span></div><p class="section-description">Your real hand, brought into 3D.</p>
      <div class="live-source-modes" aria-label="Live Hand input"><button id="live-mode-camera" class="active" aria-pressed="true">${icon('camera')}Camera</button><button id="live-mode-image" aria-pressed="false">${icon('layers')}Hand image</button></div>
      <div id="live-camera-controls" class="live-control-stack"><div class="live-field"><label for="live-camera-device">Camera</label><div class="live-select"><select id="live-camera-device"><option value="">Default camera</option></select>${icon('chevron')}</div></div><div class="live-camera-actions"><button class="primary-button" id="live-start">${icon('camera')}Start camera</button><button class="live-stop" id="live-stop" disabled>Stop</button></div><p class="live-hint">Keep your whole hand in view with your fingers clearly visible. Good light helps.</p></div>
      <div id="live-image-controls" hidden><label class="live-upload">${icon('plus')}<strong>Choose a hand image</strong><small>JPG, PNG, or WebP · up to 20 MB</small><input id="live-image-file" type="file" accept="image/jpeg,image/png,image/webp" aria-label="Choose a hand image"></label><p id="live-image-name" class="live-image-name">A clear photo of one or two hands works best.</p></div>
      <div id="live-status" class="live-status" role="status" aria-live="polite"><strong>Ready when you are</strong><p>Start your camera or choose a hand image.</p></div>
      <div class="section-divider"></div><details class="live-options" id="live-options" open><summary>Tracking options ${icon('chevron')}</summary><div class="live-controls-settings"><div class="live-field"><label for="live-hand-choice">Hand to follow</label><div class="live-select"><select id="live-hand-choice"><option value="auto">Auto</option><option value="both">Both hands</option><option value="Left">Left hand</option><option value="Right">Right hand</option></select>${icon('chevron')}</div></div>
      <div class="live-smoothing"><div class="range-row"><label for="live-smoothing">Motion smoothing</label><output id="live-smoothing-value">50%</output></div><input id="live-smoothing" type="range" min="0" max="85" value="50"></div></div>
      <label class="toggle-row live-check-row"><span>Mirror preview</span><input id="live-mirror" type="checkbox" checked><span class="toggle-track"></span></label><label class="toggle-row live-numbers"><span>Show joint numbers</span><input id="live-numbers" type="checkbox"><span class="toggle-track"></span></label></details>
      <button class="secondary-button full-width live-export" id="live-export" disabled>${icon('download')}Save 3D image</button><div class="section-divider"></div><p class="live-hint">Processed on your device. Camera frames and images stay in this browser.</p><div class="live-key-legend"><span><i style="--dot:${palette[0]}"></i>Thumb</span><span><i style="--dot:${palette[1]}"></i>Index</span><span><i style="--dot:${palette[2]}"></i>Middle</span><span><i style="--dot:${palette[3]}"></i>Ring</span><span><i style="--dot:${palette[4]}"></i>Little</span></div>`;
    document.querySelector('.panel-scroll').append(panel);
    if(matchMedia('(max-width: 650px)').matches)$('live-options').open=false;
    const stage=document.createElement('section');stage.id='live-stage';stage.className='live-stage';stage.hidden=true;stage.setAttribute('aria-label','Live Hand capture results');
    const view=(title,kind,body,footer)=>`<article class="live-view"><div class="live-view-heading"><h3>${icon(kind)}${title}</h3><span>${footer}</span></div>${body}</article>`;
    const empty=(id,kind,title,detail)=>`<div class="live-empty" id="${id}">${icon(kind)}<strong>${title}</strong><span>${detail}</span></div>`;
    stage.innerHTML=`<div class="live-stage-heading"><div><p class="eyebrow">FROM YOUR HAND TO YOUR CANVAS</p><h2>Live Hand<span class="brand-period">.</span></h2><p>See the source, the joints, and the movement together.</p></div><span class="live-local-badge">${icon('check')}On-device tracking</span></div>
      <div class="live-panels">
      ${view('Original','camera',`<div class="live-view-body"><canvas id="live-source-canvas" aria-label="Original camera video or uploaded hand image"></canvas>${empty('live-source-empty','camera','A little movement starts here.','Start the camera or choose a hand image.')}</div><div class="live-view-footer" id="live-source-caption">Camera or image input</div>`,'YOUR INPUT')}
      ${view('Keypoints','joints',`<div class="live-view-body"><canvas id="live-points-canvas" aria-label="Detected hand skeleton with 21 joint keypoints"></canvas>${empty('live-points-empty','joints','Every joint, connected.','21 keypoints will trace your hand here.')}</div><div class="live-view-footer" id="live-points-caption">Waiting for a hand</div>`,'HAND LANDMARKS')}
      <article class="live-view"><div class="live-view-heading"><h3>${icon('hand')}3D result</h3><div class="live-model-actions"><button id="live-reset-view" aria-label="Reset Live Hand 3D view" title="Reset view">${icon('reset')}</button></div></div><div class="live-view-body live-model-body"><canvas id="live-3d-canvas" aria-label="3D hand following the detected hand pose"></canvas>${empty('live-3d-empty','hand','Your gesture, in 3D.','The model will follow the detected joints.')}</div><div class="live-view-footer" id="live-3d-caption">Drag to orbit · scroll to zoom</div></article>
      </div><div class="live-summary"><div class="live-stat"><span>Tracked hand</span><strong id="live-tracked-hand">—</strong></div><div class="live-stat"><span>Detected keypoints</span><strong id="live-landmark-count">0 / 21</strong></div><div class="live-stat"><span>Capture rate</span><strong id="live-capture-rate">—</strong></div></div><div class="live-tips">${icon('info')}<p>Show the whole hand and avoid covering your fingers. A single photo estimates depth, so overlapping fingers can be less accurate. The 3D view can be rotated independently.</p></div>`;
    document.querySelector('.workspace').append(stage);
  }
  bind(){
    document.querySelector('.panel-tabs').addEventListener('click',event=>{
      const button=event.target.closest('[data-tab]');if(!button)return;
      if(button.dataset.tab==='live'){event.preventDefault();event.stopImmediatePropagation();this.show();}
      else this.hide();
    },true);
    $('live-mode-camera').addEventListener('click',()=>this.setMode('camera'));
    $('live-mode-image').addEventListener('click',()=>this.setMode('image'));
    $('live-start').addEventListener('click',()=>this.startCamera());
    $('live-stop').addEventListener('click',()=>this.stopCamera());
    $('live-camera-device').addEventListener('change',()=>{if(this.stream)this.startCamera();});
    $('live-image-file').addEventListener('change',event=>{const file=event.target.files[0];if(file)this.loadImage(file);event.target.value='';});
    $('live-hand-choice').addEventListener('change',()=>{this.selection=null;this.renderer?.resetTracking();if(this.lastResult)this.displayResult(this.lastResult,true);else this.clearDetection();});
    $('live-mirror').addEventListener('change',()=>{this.mirrors[this.mode]=$('live-mirror').checked;this.renderer?.resetTracking();this.paintSource();if(this.lastResult)this.displayResult(this.lastResult,true);});
    $('live-numbers').addEventListener('change',()=>{if(this.lastResult)this.drawKeypoints(this.lastResult.result,this.selectedIndex);});
    $('live-smoothing').addEventListener('input',()=>{$('live-smoothing-value').textContent=$('live-smoothing').value+'%';$('live-smoothing').style.setProperty('--range',$('live-smoothing').value/85*100+'%');});
    $('live-smoothing').dispatchEvent(new Event('input'));
    $('live-reset-view').addEventListener('click',()=>this.renderer?.resetView());
    $('live-export').addEventListener('click',()=>this.exportImage());
    window.addEventListener('pagehide',()=>{this.stopCamera(false);this.vision.dispose();this.sourceImage?.close();});
    document.addEventListener('visibilitychange',()=>{if(document.hidden)this.stopCamera();});
  }
  async show(){
    if(this.active)return;
    this.active=true;this.manualScroll=document.querySelector('.panel-scroll').scrollTop;
    document.body.classList.add('live-active');
    document.querySelectorAll('.tab-content').forEach(section=>section.hidden=section.id!=='tab-live');
    document.querySelectorAll('[data-tab]').forEach(button=>{const active=button.dataset.tab==='live';button.classList.toggle('active',active);button.setAttribute('aria-selected',active);});
    document.querySelector('.stage-section').hidden=true;$('live-stage').hidden=false;document.querySelector('.panel-scroll').scrollTop=0;
    try{await this.ensureRenderer();if(this.active){this.renderer.resume();if(this.lastResult)this.displayResult(this.lastResult,true);}}catch(error){this.status('3D preview unavailable','Check that WebGL is enabled, then reload.','error');console.error('Live Hand 3D:',error);}
  }
  hide(){
    if(!this.active)return;
    this.active=false;this.stopCamera();this.renderer?.pause();
    document.body.classList.remove('live-active');$('tab-live').hidden=true;$('live-stage').hidden=true;document.querySelector('.stage-section').hidden=false;
    document.querySelector('.panel-scroll').scrollTop=this.manualScroll||0;
  }
  async ensureRenderer(){
    if(!this.rendererPromise)this.rendererPromise=(async()=>{this.renderer=new LiveHandRenderer();await this.renderer.load($('live-3d-canvas'));if(!this.active)this.renderer.pause();return this.renderer;})().catch(error=>{this.rendererPromise=null;throw error;});
    return this.rendererPromise;
  }
  status(title,detail,type=''){
    const box=$('live-status');box.className='live-status'+(type?' '+type:'');box.querySelector('strong').textContent=title;box.querySelector('p').textContent=detail;
  }
  setMode(mode){
    if(this.mode===mode)return;
    this.stopCamera(false);this.generation++;this.mode=mode;this.lastResult=null;this.selection=null;this.renderer?.resetTracking();
    $('live-camera-controls').hidden=mode!=='camera';$('live-image-controls').hidden=mode!=='image';
    for(const source of ['camera','image']){$('live-mode-'+source).classList.toggle('active',mode===source);$('live-mode-'+source).setAttribute('aria-pressed',mode===source);}
    $('live-mirror').checked=this.mirrors[mode];this.clearDetection();
    $('live-source-empty').hidden=false;
    if(mode==='image'&&this.sourceImage){this.paintSource();this.analyzeImage(this.generation);}
    else this.status(mode==='camera'?'Camera ready':'Choose a hand image',mode==='camera'?'Press Start camera to begin.':'Use a clear JPG, PNG, or WebP photo.');
  }
  async startCamera(){
    if(!this.active||this.mode!=='camera')return;
    if(!navigator.mediaDevices?.getUserMedia){this.status('Camera unavailable','Open this app on localhost or HTTPS in a browser that supports camera capture.','error');return;}
    this.stopCamera(false);const token=++this.generation;
    $('live-start').disabled=true;$('live-stop').disabled=false;this.status('Starting camera','Allow camera access when your browser asks.','busy');
    try{
      const device=$('live-camera-device').value;
      const stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{width:{ideal:960},height:{ideal:720},frameRate:{ideal:30,max:30},...(device?{deviceId:{exact:device}}:{facingMode:'user'})}});
      if(token!==this.generation||!this.active){stream.getTracks().forEach(track=>track.stop());return;}
      this.stream=stream;this.video.srcObject=stream;await this.video.play();
      stream.getVideoTracks()[0].addEventListener('ended',()=>{if(this.stream===stream){this.stopCamera(false);this.status('Camera disconnected','Reconnect your camera and press Start camera.','error');}});
      this.status('Preparing hand tracking','Loading the on-device model. The first start takes a moment.','busy');
      await Promise.all([this.vision.ready(),this.ensureRenderer(),this.listCameras()]);
      if(token!==this.generation||!this.active)return;
      this.lastVideoTime=-1;this.lastSubmit=-1;this.rateTimes=[];this.selection=null;this.renderer.resetTracking();this.lastResult=null;
      this.status('Camera is live','Show your whole hand in the frame.');this.loop();
    }catch(error){
      if(token!==this.generation)return;
      this.stopCamera(false);
      const messages={NotAllowedError:['Camera access denied','Allow camera access in your browser, then try again.'],NotFoundError:['No camera found','Connect a camera, or use Hand image.'],NotReadableError:['Camera is busy','Close other apps using the camera, then try again.'],OverconstrainedError:['Camera could not start','Choose another camera or try the default camera.']};
      const message=messages[error.name]||['Tracking could not start',error.message||'Reload this page and try again.'];this.status(...message,'error');
    }finally{if(token===this.generation)$('live-start').disabled=false;}
  }
  async listCameras(){
    try{const selected=$('live-camera-device').value,devices=await navigator.mediaDevices.enumerateDevices();const select=$('live-camera-device');select.replaceChildren(new Option('Default camera',''));devices.filter(device=>device.kind==='videoinput').forEach((device,i)=>select.add(new Option(device.label||`Camera ${i+1}`,device.deviceId)));select.value=selected;}catch{}
  }
  stopCamera(showStatus=true){
    const wasRunning=!!this.stream||$('live-start').disabled;
    this.generation++;cancelAnimationFrame(this.animationFrame);this.frameTicket=null;
    this.stream?.getTracks().forEach(track=>track.stop());this.stream=null;this.video.pause();this.video.srcObject=null;
    $('live-start').disabled=false;$('live-stop').disabled=true;
    if(wasRunning){$('live-capture-rate').textContent='Paused';if(showStatus)this.status('Camera stopped','Your last captured pose is kept. Press Start camera to continue.');}
  }
  loop(){
    if(!this.active||!this.stream||this.mode!=='camera')return;
    this.animationFrame=requestAnimationFrame(timestamp=>{this.loop();if(this.frameTicket||timestamp-this.lastSubmit<33||this.video.readyState<2||this.video.currentTime===this.lastVideoTime)return;this.lastVideoTime=this.video.currentTime;this.lastSubmit=timestamp;this.captureFrame(timestamp);});
  }
  async captureFrame(timestamp){
    const ticket={generation:this.generation};this.frameTicket=ticket;
    try{
      const bitmap=await createImageBitmap(this.video);
      if(ticket.generation!==this.generation){bitmap.close();return;}
      this.sourceWidth=bitmap.width;this.sourceHeight=bitmap.height;
      this.drawSource(bitmap);$('live-source-caption').textContent='Camera'+(this.mirrors.camera?' · mirrored':'');
      const result=await this.vision.request('detect',{bitmap,mode:'camera',timestamp},[bitmap]);
      if(ticket.generation!==this.generation)return;
      this.frames++;this.rateTimes.push(performance.now());this.rateTimes=this.rateTimes.filter(t=>performance.now()-t<1000);
      $('live-capture-rate').textContent=this.rateTimes.length+' fps';
      this.displayResult({...result,timestamp},false);
    }catch(error){if(ticket.generation===this.generation){this.stopCamera(false);this.status('Tracking interrupted',error.message||'Please restart the camera.','error');}}
    finally{if(this.frameTicket===ticket)this.frameTicket=null;}
  }
  async loadImage(file){
    if(!['image/jpeg','image/png','image/webp'].includes(file.type)){this.status('Unsupported image','Choose a JPG, PNG, or WebP image.','error');return;}
    if(file.size>20*1024*1024){this.status('Image is too large','Choose an image smaller than 20 MB.','error');return;}
    if(this.mode!=='image')this.setMode('image');
    this.stopCamera(false);const token=++this.generation;this.lastResult=null;this.selection=null;this.clearDetection();
    this.status('Reading your hand image','Preparing the on-device hand tracker.','busy');
    try{
      const original=await createImageBitmap(file);
      const scale=Math.min(1,1600/Math.max(original.width,original.height));
      const bitmap=scale<1?await createImageBitmap(original,{resizeWidth:Math.round(original.width*scale),resizeHeight:Math.round(original.height*scale),resizeQuality:'high'}):original;
      if(bitmap!==original)original.close();
      if(token!==this.generation){bitmap.close();return;}
      this.sourceImage?.close();this.sourceImage=bitmap;this.sourceWidth=bitmap.width;this.sourceHeight=bitmap.height;
      this.imageFilename=file.name;this.drawSource(bitmap);$('live-image-name').textContent=`${file.name} · ${bitmap.width} × ${bitmap.height}`;$('live-source-caption').textContent=file.name;
      await this.analyzeImage(token);
    }catch(error){if(token===this.generation)this.status('Image could not be analyzed',error.message||'Choose another clear hand photo.','error');}
  }
  async analyzeImage(token){
    try{
      this.status('Analyzing hand image','Finding the hand and its 21 keypoints.','busy');
      await Promise.all([this.vision.ready(),this.ensureRenderer()]);if(token!==this.generation)return;
      this.paintSource();$('live-source-caption').textContent=this.imageFilename||'Hand image';
      const copy=await createImageBitmap(this.sourceImage);
      const result=await this.vision.request('detect',{bitmap:copy,mode:'image'},[copy]);if(token!==this.generation)return;
      this.renderer.resetTracking();$('live-capture-rate').textContent='Still image';this.displayResult({...result,timestamp:performance.now()},true);
    }catch(error){if(token===this.generation)this.status('Image could not be analyzed',error.message||'Choose another clear hand photo.','error');}
  }
  drawSource(source){
    const raw=this.rawFrames[this.mode];raw.width=source.width||source.videoWidth;raw.height=source.height||source.videoHeight;raw.getContext('2d').drawImage(source,0,0,raw.width,raw.height);this.sourceExists[this.mode]=true;this.paintSource();
  }
  paintSource(){
    if(!this.sourceExists[this.mode])return;
    const raw=this.rawFrames[this.mode],canvas=$('live-source-canvas');canvas.width=raw.width;canvas.height=raw.height;this.sourceWidth=raw.width;this.sourceHeight=raw.height;
    const ctx=canvas.getContext('2d');ctx.save();if(this.mirrors[this.mode]){ctx.translate(canvas.width,0);ctx.scale(-1,1);}ctx.drawImage(raw,0,0);ctx.restore();$('live-source-empty').hidden=true;
  }
  pickHand(result){
    const choice=$('live-hand-choice').value;
    const candidates=result.landmarks.map((landmarks,index)=>({index,landmarks,category:result.handednesses[index]?.[0]})).filter(hand=>choice==='auto'||hand.category?.categoryName===choice);
    if(!candidates.length)return null;
    if(this.selection)candidates.sort((a,b)=>{
      const distance=hand=>Math.hypot(hand.landmarks[0].x-this.selection.x,hand.landmarks[0].y-this.selection.y)+(hand.category?.categoryName===this.selection.hand?0:.3);
      return distance(a)-distance(b);
    });
    const selected=candidates[0];this.selection={x:selected.landmarks[0].x,y:selected.landmarks[0].y,hand:selected.category?.categoryName};return selected;
  }
  displayResult(frame,snap){
    if($('live-hand-choice').value==='both')return this.displayBoth(frame,snap);
    this.lastResult=frame;const result=frame.result,selected=this.pickHand(result);this.selectedIndex=selected?.index??-1;
    this.drawKeypoints(result,this.selectedIndex);
    if(!selected){
      this.clearDetection(false);this.renderer?.resetTracking();
      const choice=$('live-hand-choice').value;
      this.status(choice==='auto'?'No hand detected':`No ${choice.toLowerCase()} hand detected`,this.mode==='camera'?'Show your whole hand clearly, with good light.':'Try a clearer photo, or choose Auto for the hand to follow.');return;
    }
    const index=selected.index,hand=selected.category?.categoryName||'Right';
    const tracked=this.renderer?.update({world:result.worldLandmarks?.[index],normalized:selected.landmarks,hand,mirror:this.mirrors[this.mode],smoothing:Number($('live-smoothing').value)/100,timestamp:frame.timestamp,snap:snap||this.mode==='image',aspect:this.sourceWidth/this.sourceHeight});
    if(!tracked){this.clearDetection(false);this.status('Hand pose is unclear','Keep the entire hand visible and try a different angle.');return;}
    $('live-points-empty').hidden=true;$('live-3d-empty').hidden=true;$('live-export').disabled=false;
    $('live-tracked-hand').textContent=hand+' hand';$('live-landmark-count').textContent='21 / 21';
    $('live-points-caption').textContent=`${result.landmarks.length} hand${result.landmarks.length===1?'':'s'} · ${Math.round(frame.duration)} ms tracking`;
    $('live-3d-caption').textContent=hand+' hand · drag to orbit';
    this.status(this.mode==='camera'?'Following your '+hand.toLowerCase()+' hand':hand+' hand captured','21 joints detected. '+(this.mode==='camera'?'Move naturally to pose the 3D hand.':'The 3D hand matches the detected pose.'));
  }
  displayBoth(frame,snap){
    this.lastResult=frame;const result=frame.result,count=Math.min(2,result.landmarks.length);this.selectedIndex=count?0:-1;this.selectedIndices=Array.from({length:count},(_,i)=>i);this.drawKeypoints(result,-2);
    if(!count){this.clearDetection(false);this.renderer?.resetTracking();this.status('No hands detected','Show both hands clearly, or choose another image.');return;}
    const items=this.selectedIndices.map(index=>({world:result.worldLandmarks?.[index],normalized:result.landmarks[index],hand:result.handednesses[index]?.[0]?.categoryName||(index?'Left':'Right'),mirror:this.mirrors[this.mode],smoothing:Number($('live-smoothing').value)/100,timestamp:frame.timestamp,snap:snap||this.mode==='image',aspect:this.sourceWidth/this.sourceHeight}));
    if(!this.renderer?.updateBoth(items)){this.clearDetection(false);return;}
    $('live-points-empty').hidden=true;$('live-3d-empty').hidden=true;$('live-export').disabled=false;$('live-tracked-hand').textContent=count===2?'Both hands':items[0].hand+' hand';$('live-landmark-count').textContent=`${count*21} / 42`;$('live-points-caption').textContent=`${count} hands · ${Math.round(frame.duration)} ms tracking`;$('live-3d-caption').textContent=`${count===2?'Both hands':'One hand detected'} · drag to orbit`;this.status(count===2?'Following both hands':'One hand detected',count===2?'42 detected joints drive two separate 3D hands.':'Show the other hand to capture both. The visible hand remains available.');
  }
  clearDetection(clearPoints=true){
    if(this.renderer?.studio.second){this.renderer.studio.second.pivot.visible=false;this.renderer.studio.handCount=1;}
    $('live-tracked-hand').textContent='—';$('live-landmark-count').textContent=$('live-hand-choice').value==='both'?'0 / 42':'0 / 21';$('live-points-empty').hidden=false;$('live-3d-empty').hidden=false;$('live-export').disabled=true;
    $('live-points-caption').textContent='Waiting for a hand';
    if(clearPoints){const canvas=$('live-points-canvas');canvas.getContext('2d').clearRect(0,0,canvas.width,canvas.height);}
  }
  drawKeypoints(result,selectedIndex){
    const canvas=$('live-points-canvas');canvas.width=this.sourceWidth||640;canvas.height=this.sourceHeight||480;
    const ctx=canvas.getContext('2d');ctx.fillStyle='#11161c';ctx.fillRect(0,0,canvas.width,canvas.height);
    const mirror=this.mirrors[this.mode];const xy=p=>[(mirror?1-p.x:p.x)*canvas.width,p.y*canvas.height];
    result.landmarks.forEach((points,hand)=>{
      ctx.globalAlpha=selectedIndex===-2||hand===selectedIndex?1:.4;ctx.lineWidth=Math.max(2,Math.min(6,canvas.width*.004));ctx.lineCap='round';
      for(const [a,b]of HAND_CONNECTIONS){const finger=b<5?0:b<9?1:b<13?2:b<17?3:4;ctx.strokeStyle=palette[finger];ctx.beginPath();ctx.moveTo(...xy(points[a]));ctx.lineTo(...xy(points[b]));ctx.stroke();}
      points.forEach((point,index)=>{const [x,y]=xy(point),finger=index===0?0:Math.floor((index-1)/4);ctx.fillStyle=palette[finger];ctx.strokeStyle='#15202a';ctx.lineWidth=2;ctx.beginPath();ctx.arc(x,y,Math.max(3,Math.min(7,canvas.width*.006)),0,2*Math.PI);ctx.fill();ctx.stroke();if($('live-numbers').checked){ctx.font=`${Math.max(12,canvas.width*.017)}px Inter, sans-serif`;ctx.fillStyle='#f5efff';ctx.fillText(String(index),x+8,y-8);}});
    });ctx.globalAlpha=1;
  }
  async exportImage(){
    if(!this.renderer||$('live-export').disabled)return;
    $('live-export').disabled=true;
    try{const blob=await this.renderer.exportImage(),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='handform-live-hand.png';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),10000);}catch(error){this.status('Image export could not finish',error.message,'error');}finally{$('live-export').disabled=$('live-3d-empty').hidden===false;}
  }
}

new LiveHand();
