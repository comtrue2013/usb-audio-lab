import {workspace} from './shared-client.mjs?v=0.26.1124.1';
const app=await workspace(),$=id=>document.getElementById(id);let playing=null,stream=null,recorder=null,timer=null,url=null,lastTest=null,ownsBusy=false;
function busy(value){ownsBusy=value;app.setBusy(value)}
async function sink(audio){const id=app.snapshot().output;if(id){if(!audio.setSinkId)throw Error('此瀏覽器不能指定播放裝置。請使用 Chrome / Edge，或改選系統預設。');await audio.setSinkId(id)}else if(audio.setSinkId)await audio.setSinkId('')}
function stopPlay(){if(playing){playing.pause();playing.src='';playing=null;$('playStop').disabled=true;if(ownsBusy)busy(false)}}
document.querySelectorAll('[data-voice]').forEach(b=>b.onclick=async()=>{
 if(app.snapshot().busy)return;stopPlay();lastTest=null;$('heardPass').disabled=$('heardFail').disabled=true;const voice=b.dataset.voice;playing=new Audio(`audio/${voice}.wav`);playing.volume=1;busy(true);$('playStop').disabled=false;$('playStatus').classList.remove('error');
 const device=app.snapshot(),player=playing;
 try{await sink(player);player.onended=()=>{if(playing!==player)return;stopPlay();lastTest={voice,device};$('heardPass').disabled=$('heardFail').disabled=false;$('playStatus').textContent=`${b.textContent} 已播放，請回報實際聽到的聲道。`};await player.play();$('playStatus').textContent=`播放中：${b.textContent}`}
 catch(e){stopPlay();$('playStatus').textContent=e.message;$('playStatus').classList.add('error');app.addRun({kind:'播放',status:'失敗',summary:`${voice}: ${e.message}`})}
});
$('playStop').onclick=()=>{stopPlay();$('playStatus').textContent='播放已停止，未記為通過。'};
for(const [id,status] of [['heardPass','人工確認通過'],['heardFail','人工確認失敗']])$(id).onclick=()=>{if(!lastTest)return;app.addRun({kind:'聲道辨識',status,summary:`${lastTest.voice} · 使用者聆聽回報`,testedDevice:lastTest.device.device,testedOutput:lastTest.device.outputName});$('playStatus').textContent=`已儲存：${status}`;lastTest=null;$('heardPass').disabled=$('heardFail').disabled=true};
function stopRecord(){clearTimeout(timer);if(recorder&&recorder.state!=='inactive')recorder.stop();stream?.getTracks().forEach(t=>t.stop());stream=null}
$('record').onclick=async()=>{
 if(app.snapshot().busy)return;busy(true);$('recordStatus').classList.remove('error');let chunks=[],started=0,recordingError='';
 try{
  $('replay').pause();if(url){URL.revokeObjectURL(url);url=null}$('saveRecording').hidden=true;$('replay').removeAttribute('src');
  const id=app.snapshot().input;stream=await navigator.mediaDevices.getUserMedia({audio:{...(id?{deviceId:{exact:id}}:{}),echoCancellation:false,noiseSuppression:false,autoGainControl:false}});
  recorder=new MediaRecorder(stream);started=Date.now();const settings=stream.getAudioTracks()[0].getSettings();
  recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
  recorder.onerror=e=>{recordingError=e.error?.message||'錄音失敗';stopRecord()};
  recorder.onstop=async()=>{
   stream?.getTracks().forEach(t=>t.stop());stream=null;const blob=new Blob(chunks,{type:recorder.mimeType});url=URL.createObjectURL(blob);$('replay').src=url;$('saveRecording').href=url;$('saveRecording').download=`usb-recording-${Date.now()}.${blob.type.includes('ogg')?'ogg':blob.type.includes('mp4')?'mp4':blob.type.includes('webm')?'webm':'bin'}`;$('saveRecording').hidden=!blob.size;
   const duration=((Date.now()-started)/1000).toFixed(1);$('recordStatus').textContent=recordingError?`錄音失敗：${recordingError}（保留 ${blob.size} bytes 部分資料）`:`已擷取 ${duration} 秒 · ${blob.size.toLocaleString()} bytes，請回放檢查。`;
   app.addRun({kind:'錄音',status:recordingError||!blob.size?'失敗':'已擷取，待聆聽',summary:`${duration} 秒 · ${blob.size} bytes · ${recorder.mimeType}`,settings});recorder=null;busy(false);$('recordStop').disabled=true;
   try{await sink($('replay'))}catch(e){$('recordStatus').textContent+=` ${e.message}`;$('replay').removeAttribute('src')}
  };
  recorder.start();$('recordStop').disabled=false;$('recordStatus').textContent='錄音中，最多 10 秒…';timer=setTimeout(stopRecord,10000);
 }catch(e){stream?.getTracks().forEach(t=>t.stop());stream=null;recorder=null;busy(false);$('recordStatus').textContent=e.message;$('recordStatus').classList.add('error');app.addRun({kind:'錄音',status:'失敗',summary:e.message})}
};
$('recordStop').onclick=stopRecord;
app.subscribe(s=>{document.querySelectorAll('[data-voice]').forEach(b=>b.disabled=s.busy);$('record').disabled=s.busy;if(s.tab!=='audio'){$('replay').pause();if(playing)stopPlay();if(recorder)stopRecord()}if(!s.busy&&url)sink($('replay')).catch(e=>{$('recordStatus').textContent=e.message;$('replay').pause()})});
window.addEventListener('pagehide',()=>{stopPlay();stopRecord();if(url)URL.revokeObjectURL(url)});
