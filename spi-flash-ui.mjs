import {SpiFlash,flashHex,flashRange,flashDump} from './spi-flash-core.mjs?v=0.26.1124.1';
import {hex} from './hid-register-core.mjs?v=0.26.1124.1';
import {download} from './shared-client.mjs?v=0.26.1124.1';

export function createSpiFlashPanel({getChannel,isBusy,setBusy,onHistory,log,onStart=()=>{}}){
 const $=id=>document.getElementById(id);let result=null,running=false,cancelled=false;
 function status(message,error=false){$('spiStatus').textContent=message;$('spiStatus').classList.toggle('error',error)}
 function clearRead(){result=null;$('spiDump').textContent='尚未讀取。';$('spiProgress').value=0;sync()}
 function sync(){
  const c=getChannel(),ready=c?.device.opened&&!c.faulted,busy=isBusy();
  for(const id of ['probe','spiRead'])$(id).disabled=busy||!ready;
  for(const id of ['spiAddress','spiLength'])$(id).disabled=busy;
  $('spiExport').disabled=busy||!result;$('spiCancel').disabled=!running||cancelled;
 }
 function showId(r){
  $('flashId').textContent=r.id.map(x=>hex(x)).join(' ');
  const capacity=2**r.id[2];$('capacity').textContent=capacity<1048576?`${capacity/1024} KiB`:`${capacity/1048576} MiB`;
  $('flashResult').textContent=`兩次 ID 一致${r.status===undefined?'':` · SR1 ${hex(r.status)}`}`;$('flashResult').classList.remove('error');
 }
 async function run(kind,fn){
  const c=getChannel();if(isBusy()||!c?.device.opened||c.faulted)return;
  cancelled=false;running=true;onStart();setBusy(true);sync();status(`${kind}…`);
  try{
   const engine=new SpiFlash(c,{shouldCancel:()=>cancelled,onProgress:p=>{
    $('spiProgress').max=p.total;$('spiProgress').value=p.completed;
    status(`0x${hex(p.address,6)} · ${p.completed.toLocaleString()} / ${p.total.toLocaleString()} bytes`);
   }});
   const r=await fn(engine);showId(r);
   const summary=r.operation==='spi-flash-read'?`0x${hex(r.address,6)} · ${r.length} bytes`:`SR1=${hex(r.status)} · WIP=${Number(r.wip)} · WEL=${Number(r.wel)}`;
   status(`${kind}完成 · ${summary} · 原 Bank／bypass 已恢復。`);
   log(`${kind} · ${summary}`);onHistory({kind:`SPI Flash ${kind}`,status:'通過',summary,result:{...r,data:undefined}});
  }catch(e){
   if(kind==='讀取範圍')clearRead();
   const partial=e.partialRead?`（已讀 ${e.partialRead.completed}/${e.partialRead.length} bytes；未產生完整檔案）`:'';
   status(`${e.message}${partial}`,true);log(`${kind} · ${e.message}`);
   if(kind==='讀取 ID／狀態'){$('flashId').textContent='— — —';$('capacity').textContent='';$('flashResult').textContent=e.message;$('flashResult').classList.add('error');$('spiSr1').textContent='尚未取得有效狀態';}
   onHistory({kind:`SPI Flash ${kind}`,status:e.name==='AbortError'?'已停止':'失敗',summary:e.message,partial:e.partialRead});
  }finally{running=false;setBusy(false);sync()}
 }
 $('probe').onclick=()=>run('讀取 ID／狀態',async engine=>{
  const r=await engine.info();$('spiSr1').textContent=`SR1 ${hex(r.status)} · bits ${r.status.toString(2).padStart(8,'0')} · WIP ${Number(r.wip)} · WEL ${Number(r.wel)}`;return r;
 });
 $('spiRead').onclick=()=>run('讀取範圍',async engine=>{
  clearRead();const address=flashHex($('spiAddress').value,'起始位址'),length=flashHex($('spiLength').value,'長度');flashRange(address,length);
  const r=await engine.readRange(address,length);result=r;
  $('spiDump').textContent=flashDump(r.data,r.address);return r;
 });
 $('spiCancel').onclick=()=>{cancelled=true;status('正在停止；完成目前傳輸後恢復 Bank／bypass。');sync()};
 for(const id of ['spiAddress','spiLength'])$(id).oninput=()=>{clearRead();status('範圍已變更，請重新讀取。')};
 $('spiExport').onclick=()=>{if(isBusy()||!result)return;download(`spi-flash-${hex(result.address,6)}-${hex(result.length,6)}.bin`,result.data,'application/octet-stream')};
 function reset(){cancelled=false;clearRead();$('spiSr1').textContent='尚未取得有效狀態';status('SPI NOR · 先讀 ID／SR1，或指定範圍讀取。')}
 reset();return {sync,reset};
}
