import {RegisterChannel,SimulatedHidDevice,hex} from './hid-register-core.mjs?v=0.26.1124.1';
import {SimulatedToolDevice} from './tool-simulator.mjs?v=0.26.1124.1';
import {chooseControlDevice,replaceControlChannel,canSelectUsbDevice} from './usb-session.mjs?v=0.26.1124.1';
import {hidFilter,eligibleHids} from './device-detection.mjs?v=0.26.1124.1';
import {diagnostics,describeDevice} from './diagnostics-service.mjs?v=0.26.1124.1';
import {isLinuxPlatform,shouldOfferLinuxGuide} from './linux-hid-permissions.mjs?v=0.26.1124.1';
import {createLinuxPermissionGuide} from './linux-hid-permissions-ui.mjs?v=0.26.1124.1';
import {download} from './shared-client.mjs?v=0.26.1124.1';
import {activateWorkspaceTab,wireTabKeyboard} from './workspace-navigation.mjs?v=0.26.1124.1';
import {mountAbout} from './about-ui.mjs?v=0.26.1124.1';
const $=id=>document.getElementById(id),listeners=new Set();let channel=null,busy=false,tab='',mediaBusy=false,lastSelectedDevice=null;
$('permissionHelp').hidden=!isLinuxPlatform(navigator);
const RUNKEY='usb-lab-tool-runs-v1';
const permissionGuide=createLinuxPermissionGuide({getTarget:()=>{const filter=hidFilter($('vid').value),device=channel?.device||lastSelectedDevice;if(!device||device.vendorId!==filter.vendorId)throw Error('請先選取 USB 裝置，再取得該裝置的 Linux 權限設定。');return device},onRetry:()=>connect(),record:(event,detail)=>diagnostics.record(event,detail),download});
function readRuns(){try{return JSON.parse(localStorage.getItem(RUNKEY)||'[]')}catch{return []}}
function snapshot(){return {channel,busy,tab,output:$('output').value,input:$('input').value,outputName:$('output').selectedOptions[0]?.textContent,inputName:$('input').selectedOptions[0]?.textContent,device:channel?{name:channel.device.productName,vid:hex(channel.device.vendorId,4),pid:hex(channel.device.productId,4),simulation:channel.device instanceof SimulatedHidDevice,lengthMode:channel.lengthMode,layout:structuredClone(channel.layout)}:null}}
function sync(){
 permissionGuide.setBusy(busy);
 if(channel?.reconnectReason)$('connection').textContent=channel.reconnectReason;
 for(const id of ['vid','pid'])$(id).disabled=busy;
 $('connect').disabled=!canSelectUsbDevice(busy);$('connect').textContent=channel?'重新選取 USB 裝置':'選取 USB 裝置';
 for(const id of ['output','input','authorize'])$(id).disabled=busy||mediaBusy;
 $('disconnect').disabled=busy||!channel;$('simulate').disabled=busy;
 document.querySelectorAll('[data-tab]').forEach(b=>{b.setAttribute('aria-current',b.dataset.tab===tab?'page':'false');b.disabled=busy&&b.dataset.tab!==tab});
 for(const f of listeners)try{f(snapshot())}catch(e){console.error(e)}
}
window.usbLab={snapshot,diagnostics,subscribe(f){listeners.add(f);f(snapshot());return()=>listeners.delete(f)},setBusy(value){busy=value;sync()},runs:readRuns,addRun(run){diagnostics.record('tool-result',{kind:run.kind,status:run.status,summary:run.summary,sha256:run.sha256},/失敗|錯誤/.test(run.status)?'error':'info');const item={...run,id:crypto.randomUUID(),time:new Date().toISOString(),device:snapshot().device,output:snapshot().outputName,input:snapshot().inputName};try{localStorage.setItem(RUNKEY,JSON.stringify([item,...readRuns()].slice(0,300)))}catch{$('connection').textContent='紀錄儲存失敗，請匯出目前結果。'}for(const f of listeners)f(snapshot());return item}};
mountAbout(window.usbLab);
async function connect(sim=false,chosen=null){
 if(busy)return;busy=true;sync();let d,replacing=false,openFailed=false;
 try{
  const filter=hidFilter($('vid').value);diagnostics.record('device-selection-start',{filter,simulation:sim});
  if(sim)d=new SimulatedToolDevice();else if(chosen){if(!eligibleHids([chosen],filter).length)throw Error('介面與目前 VID 篩選或工具協定不符。');d=chosen}
  else{
   const {cancelled,matches}=await chooseControlDevice(navigator.hid,filter,eligibleHids);
   if(cancelled){diagnostics.record('device-selection-cancelled');return}
   if(!matches.length)throw Error('此 USB 裝置沒有相容的 Vendor FF00 / Feature Report 1 控制介面。');
   if(matches.length>1){$('candidates').replaceChildren(...matches.map(({device},i)=>{const b=document.createElement('button');b.textContent=`控制介面 ${i+1} · ${device.productName}`;b.onclick=()=>connect(false,device);return b}));$('candidates').hidden=false;return}
   d=matches[0].device;
  }
  lastSelectedDevice=d;$('pid').value=hex(d.productId,4);
  diagnostics.record('device-selected',{device:describeDevice(d),simulation:sim});
  const previous=channel;channel=null;replacing=true;
  channel=await replaceControlChannel(previous,d,device=>new RegisterChannel(device,{locks:navigator.locks||null,observe:item=>{if(item.event==='hid-open-error')openFailed=true;if(item.event==='hid-packet')diagnostics.packet(item);else{diagnostics.record(item.event,item,item.error?'error':'info');if(item.error)void diagnostics.flush()}}}));
  permissionGuide.hide();
  diagnostics.record('channel-ready',{device:describeDevice(d),layout:channel.layout,lengthMode:channel.lengthMode,timeoutMs:channel.timeoutMs,settleMs:channel.settleMs,simulation:sim});void diagnostics.flush();
  $('vid').value=hex(d.vendorId,4);$('pid').value=hex(d.productId,4);$('candidates').hidden=true;
  $('connection').textContent=`${sim?'模擬（非實機）':'USB'} · ${d.productName} · ${hex(d.vendorId,4)}/${hex(d.productId,4)} · Vendor HID 控制`;
 }catch(e){diagnostics.record('device-selection-error',{error:e,replacing},'error');if(openFailed&&d&&!sim&&shouldOfferLinuxGuide(e,navigator))permissionGuide.show(d,true);void diagnostics.flush();if(replacing)channel=null;$('connection').textContent=`${e.message}${channel&&!channel.faulted?'（保留原連線）':''}`}finally{busy=false;sync()}
}
$('connect').onclick=()=>connect();$('disconnect').onclick=async()=>{if(busy)return;diagnostics.record('user-disconnect');try{await channel?.close()}catch{}channel=null;$('connection').textContent='尚未連線';sync();void diagnostics.flush()};
if(['localhost','127.0.0.1'].includes(location.hostname)){$('simulate').hidden=false;$('simulate').onclick=()=>connect(true)}
navigator.hid?.addEventListener('connect',e=>{diagnostics.record('hid-connect',{device:describeDevice(e.device),active:channel?.device===e.device});void diagnostics.flush()});
navigator.hid?.addEventListener('disconnect',e=>{diagnostics.record('hid-disconnect',{device:describeDevice(e.device),active:channel?.device===e.device,busy},'error');void diagnostics.flush();if(channel?.device===e.device){channel.faulted=true;channel.reconnectReason='裝置已拔除或重新列舉，可直接重新選取 USB 裝置。';sync()}});
async function scan(){if(!navigator.mediaDevices?.enumerateDevices)return;try{const devices=await navigator.mediaDevices.enumerateDevices();for(const [id,kind] of [['output','audiooutput'],['input','audioinput']]){const select=$(id),old=select.value;select.replaceChildren(new Option('系統預設',''),...devices.filter(d=>d.kind===kind&&d.deviceId!=='default'&&d.deviceId!=='communications').map((d,i)=>new Option(d.label||`${id==='input'?'錄音':'播放'}裝置 ${i+1}`,d.deviceId)));if([...select.options].some(o=>o.value===old))select.value=old;}sync()}catch(e){$('mediaNote').textContent=e.message}}
$('authorize').onclick=async()=>{let stream;try{stream=await navigator.mediaDevices.getUserMedia({audio:true});await scan()}catch(e){$('mediaNote').textContent=e.message}finally{stream?.getTracks().forEach(t=>t.stop())}};
for(const id of ['input','output'])$(id).onchange=sync;navigator.mediaDevices?.addEventListener('devicechange',scan);scan();
function route(){let target=location.hash.slice(1)||'firmware';if(!['firmware','audio','records'].includes(target))target='firmware';if(busy&&tab&&target!==tab){history.replaceState(null,'',`#${tab}`);return}tab=target;activateWorkspaceTab(document,tab);sync()}
wireTabKeyboard(document);
$('skipContent').onclick=event=>{event.preventDefault();$('workspaceContent').focus()};
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{location.hash=b.dataset.tab});window.addEventListener('hashchange',route);route();
window.addEventListener('beforeunload',e=>{if(busy){e.preventDefault();e.returnValue=''}});window.addEventListener('pagehide',()=>channel?.close().catch(()=>{}));
if(!navigator.hid)$('connection').textContent='此瀏覽器未提供 WebHID；請使用連接裝置的 Chrome / Edge。';
