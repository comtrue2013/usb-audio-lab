import {hex,SOURCE} from './hid-register-core.mjs?v=0.26.1124.1';
import {createBankGrid} from './bank-grid-ui.mjs?v=0.26.1124.1';
import {NorIsp,parseImage,ISP_REVISION} from './isp-core.mjs?v=0.26.1124.1';
import {memoryGridAdapter,MEMORY_REVISION} from './memory-access.mjs?v=0.26.1124.1';
import {createSpiFlashPanel} from './spi-flash-ui.mjs?v=0.26.1124.1';
import {SPI_FLASH_REVISION} from './spi-flash-core.mjs?v=0.26.1124.1';
import {workspace,download} from './shared-client.mjs?v=0.26.1124.1';
const $=id=>document.getElementById(id),app=await workspace();let channel=null,busy=false,grid,spiPanel,lines=[],plan=null,engine=null,cancel=false,file=null,sha='',lastBackup=null,packets=[],firstPackets=[],lastIspOutcome=null,accessKind='REG';
app.diagnostics?.updateEnvironment({protocol:SOURCE,ispVersion:ISP_REVISION,memoryVersion:MEMORY_REVISION,spiFlashVersion:SPI_FLASH_REVISION});
const modeName=()=>app.snapshot().device?.simulation?'模擬（非實機）':channel?'實機 HID':'未連線';
function text(id,value,error=false){$(id).textContent=value;$(id).classList.toggle('error',error)}
function log(message){app.diagnostics?.record('firmware-message',{message});lines.push(`${new Date().toLocaleTimeString('zh-TW')}  ${message}`);$('log').textContent=lines.slice(-300).join('\n');$('log').scrollTop=$('log').scrollHeight}
function packetLog(item){if(item.direction){const packet={...item,time:new Date().toISOString()};packets.push(packet);if(firstPackets.length<64)firstPackets.push(packet);if(packets.length>256)packets.shift();return}log(item.message||item.event)}
function setBusy(value){busy=value;app.setBusy(value);sync()}
function sync(){text('mode',modeName());for(const id of ['ispStart'])$(id).disabled=busy||!channel||channel.faulted||(id==='ispStart'&&!file);for(const id of ['ispBrowse','ispBase','ispConfirm','ispCancelReview','ispUnlock'])$(id).disabled=busy;$('clearLog').disabled=busy;$('exportLog').disabled=busy;$('ispBackup').disabled=busy||!lastBackup;for(const el of document.querySelectorAll('input[name=access][value]'))el.disabled=busy;$('accessTarget').disabled=busy;grid?.sync();spiPanel?.sync()}
function clearPlan(){plan=null;engine=null;$('ispReview').hidden=true}
function accessContext(){const raw=accessKind==='REG'?$('gridBank').value:$('accessTarget').value;const ok=new RegExp(`^[0-9a-f]{1,${accessKind==='XRAM'?4:2}}$`,'i').test(raw.trim());return {kind:accessKind,target:ok?parseInt(raw,16):NaN}}
const targetValues={XRAM:'0700',I2C:'28'};
for(const el of document.querySelectorAll('input[name=access][value]'))el.onchange=()=>{
 if(busy)return;if(['XRAM','I2C'].includes(accessKind))targetValues[accessKind]=$('accessTarget').value;accessKind=el.value;
 $('bankLabel').hidden=accessKind!=='REG';$('accessTargetLabel').hidden=!['XRAM','I2C'].includes(accessKind);$('registerPanel').hidden=accessKind==='SPI';$('spiPanel').hidden=accessKind!=='SPI';
 if(['XRAM','I2C'].includes(accessKind))$('accessTarget').value=targetValues[accessKind];$('accessTarget').maxLength=accessKind==='XRAM'?4:2;
 text('accessTargetName',accessKind==='XRAM'?'Start Addr':'Slave (8-bit)');
 text('accessHint',accessKind==='REG'?'REG：R00 透過 Bank 欄位切換。':accessKind==='XRAM'?'XRAM：16-bit 起始位址（Hex），Read all 讀取 256 bytes；有效 RAM 範圍依晶片定義。':accessKind==='SPI'?'SPI Flash：9F / 05 讀取 ID／狀態；03 讀取內容。擦除／寫入使用 ISP。':'I²C：沿用 ctxtool 的 8-bit 寫入位址（偶數）；7-bit 14 → 填 28。使用 Bank 21 及 RAM 0660/06A0。');
 text('dataEditorTitle',accessKind==='REG'?'Register editor':`${accessKind} editor`);
 text('gridEditHint',`選格讀取 · Hex 後 Enter 寫入、Esc 取消 · bit 按鍵直接寫入${accessKind==='REG'?' · R00 使用 Bank 欄位':' · 00 格可讀寫'}`);grid.reset();sync();
};
$('accessTarget').oninput=()=>{grid.reset();sync()};
grid=createBankGrid({getChannel:()=>!channel||accessKind==='SPI'?null:accessKind==='REG'?channel:memoryGridAdapter(channel,accessKind),getAccess:accessContext,getMode:()=>`${modeName()} · ${accessKind}`,isBusy:()=>busy,setBusy,onHistory:(kind,status,result,error)=>app.addRun({kind,status,summary:error||JSON.stringify(result),result}),log:packetLog});
spiPanel=createSpiFlashPanel({getChannel:()=>channel,isBusy:()=>busy,setBusy,onHistory:run=>app.addRun(run),log,onStart:clearPlan});
app.subscribe(state=>{if(channel!==state.channel){channel=state.channel;clearPlan();spiPanel.reset();lastBackup=null;packets=[];firstPackets=[];lastIspOutcome=null;grid.reset();text('flashId','— — —');text('capacity','');text('flashResult','尚未讀取');text('ispStatus','已切換裝置，請重新檢查檔案。');$('ispProgress').value=0;if(channel)channel.log=packetLog;}busy=state.busy;sync()});
$('clearLog').onclick=()=>{lines=[];packets=[];firstPackets=[];$('log').textContent='Ready.'};
$('ispBrowse').onclick=()=>$('ispFile').click();$('ispFile').onchange=()=>{file=$('ispFile').files[0]||null;$('ispPath').value=file?.name||'';clearPlan();sync()};$('ispBase').oninput=clearPlan;
$('ispStop').onclick=()=>{cancel=true;$('ispStop').disabled=true;text('ispStatus','停止要求已送出，等待目前 Flash 操作結束。')};
function progress(p){text('ispStatus',`${p.stage} · 0x${hex(p.address,6)} · ${p.completed}/${p.total}`);$('ispProgress').max=p.total;$('ispProgress').value=p.completed}
$('ispStart').onclick=async()=>{
 if(!channel||busy||!file)return;clearPlan();cancel=false;packets=[];firstPackets=[];lastIspOutcome=null;setBusy(true);$('ispStop').disabled=false;
 try{
  const base=$('ispBase').value.trim();if(!/^[\da-f]{1,6}$/i.test(base))throw Error('起始位址請填 1–6 位 Hex。');
  if(file.size>0x2800000)throw Error('檔案過大。');const bytes=new Uint8Array(await file.arrayBuffer()),image=parseImage(bytes,file.name,parseInt(base,16));
  sha=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(x=>hex(x)).join('');
  engine=new NorIsp(channel,{onProgress:progress,shouldCancel:()=>cancel});plan=await engine.inspect(image);lastIspOutcome={stage:'inspection-complete',id:plan.id,cleanup:plan.cleanup};log('ISP v2：預檢完成，未停用／重啟 MCU，未擦除 Flash。');$('ispUnlock').checked=false;
  const device=app.snapshot().device;lastBackup={format:'usb-lab-sector-backup-v1',time:new Date().toISOString(),device,id:plan.id,sourceFile:file.name,sha256:sha,sectors:plan.sectors.map(s=>({address:s.address,hex:[...s.before].map(x=>hex(x)).join('')}))};const changed=plan.sectors.filter(s=>s.changed);
  text('ispSummary',`${device.simulation?'【模擬，非實機】\n':''}目標：${device.name} · ${device.vid}/${device.pid}\nFlash：${plan.id.map(x=>hex(x)).join(' ')} · ${2**plan.id[2]/1048576} MiB\n檔案：${file.name} · ${image.byteCount.toLocaleString()} bytes\nSHA-256：${sha}\n位址：0x${hex(image.start,6)}–0x${hex(image.end-1,6)}\n擦除：${changed.length} × 4 KiB（保留範圍外資料並驗證整區）\n分區：${changed.map(s=>'0x'+hex(s.address,6)).join(', ')||'內容相同，無需寫入'}`);$('ispReview').hidden=false;
 }catch(e){lastIspOutcome={stage:'inspection-failed',error:e.message,cleanup:e.cleanup};text('ispStatus',e.message,true);log(e.message);app.addRun({kind:'ISP 檢查',status:e.name==='AbortError'?'已停止':'失敗',summary:e.message,file:file?.name,sha256:sha});clearPlan()}
 finally{$('ispStop').disabled=true;setBusy(false)}
};
$('ispBackup').onclick=()=>{if(lastBackup)download(`flash-backup-${Date.now()}.json`,JSON.stringify(lastBackup,null,2))};
$('exportLog').onclick=()=>download(`usb-hid-isp-${Date.now()}.json`,JSON.stringify({source:{...SOURCE,ispVersion:ISP_REVISION,memoryVersion:MEMORY_REVISION,spiFlashVersion:SPI_FLASH_REVISION},diagnostics:app.diagnostics?.snapshot(),firstPackets,lastIspOutcome,device:app.snapshot().device,time:new Date().toISOString(),ispStatus:$('ispStatus').textContent,file:file?.name,sha256:sha,log:lines,packets},null,2));
$('ispCancelReview').onclick=()=>{clearPlan();text('ispStatus','已取消，未擦除 Flash。')};
$('ispConfirm').onclick=async()=>{
 if(!plan||busy)return;const selected=plan,selectedEngine=engine;cancel=false;setBusy(true);$('ispStop').disabled=false;$('ispReview').hidden=true;
 try{const r=await selectedEngine.program(selected,{unlock:$('ispUnlock').checked});lastIspOutcome={stage:'program-complete',...r};text('ispStatus',`完成：${r.verified} 區讀回驗證通過。${r.cleanup.reconnectRequired?'MCU 啟用已送出，可直接重新選取 USB 裝置。':'無需重新啟用 MCU。'}`);log(JSON.stringify(r));app.addRun({kind:'ISP',status:'通過',file:file.name,sha256:sha,summary:JSON.stringify(r)})}
 catch(e){lastIspOutcome={stage:'program-failed',error:e.message,partial:e.partialResult,cleanup:e.cleanup};const status=e.partialResult?.flashVerified?'Flash 已驗證／恢復失敗':e.name==='AbortError'?'已停止':'失敗';text('ispStatus',`${status}：${e.message}`,true);log(e.message);app.addRun({kind:'ISP',status,file:file.name,sha256:sha,summary:e.message,partial:e.partialResult})}
 finally{clearPlan();grid.reset();$('ispStop').disabled=true;setBusy(false)}
};
sync();
