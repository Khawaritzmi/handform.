// Classic worker intentionally: the pinned MediaPipe WASM loader uses
// importScripts. Dynamic import still gives us its published ESM exports.
let detector,mode='IMAGE',initializing;
const absolute=path=>new URL(path,self.location.href).href;
async function initialize(){
  if(detector)return;
  if(!initializing)initializing=(async()=>{
    const {FilesetResolver,HandLandmarker}=await import(absolute('./vendor/mediapipe/vision_bundle.mjs'));
    const files=await FilesetResolver.forVisionTasks(absolute('./vendor/mediapipe/wasm'));
    detector=await HandLandmarker.createFromOptions(files,{
      baseOptions:{modelAssetPath:absolute('./assets/hand_landmarker.task'),delegate:'CPU'},
      runningMode:'IMAGE',numHands:2,minHandDetectionConfidence:.55,minHandPresenceConfidence:.55,minTrackingConfidence:.5
    });
  })().catch(error=>{initializing=null;throw error;});
  await initializing;
}
async function processMessage(data){
  const {id,type,bitmap}=data;
  try{
    await initialize();
    if(type==='init'){self.postMessage({id,type:'ready'});return;}
    const next=data.mode==='camera'?'VIDEO':'IMAGE';
    if(mode!==next){await detector.setOptions({runningMode:next});mode=next;}
    const start=performance.now();
    const result=mode==='VIDEO'?detector.detectForVideo(bitmap,data.timestamp):detector.detect(bitmap);
    self.postMessage({id,type:'result',result:{landmarks:result.landmarks,worldLandmarks:result.worldLandmarks,handednesses:result.handednesses||result.handedness||[]},duration:performance.now()-start});
  }catch(error){self.postMessage({id,type:'error',message:error?.message||String(error)});}
  finally{bitmap?.close();}
}
let queue=Promise.resolve();
self.onmessage=({data})=>{queue=queue.then(()=>processMessage(data)).catch(()=>{});};
