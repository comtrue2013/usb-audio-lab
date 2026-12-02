// SPI NOR port of wintools-ctxtool src/native/isp_engine.cpp and src/ctapi.cpp.
import {buildFrame,parseResponse,delay,hex} from './hid-register-core.mjs?v=0.26.1124.1';
export const LIMIT=0x1000000,SECTOR=4096,CHUNK=128;
export const ISP_REVISION='2026-11-17-mcu-handoff-v2';
export function parseImage(bytes,name,base=0){
 if(!(bytes instanceof Uint8Array)||!bytes.length)throw Error('韌體檔案是空的。');
 if(!Number.isSafeInteger(base)||base<0||base>=LIMIT)throw Error('起始位址超出 24-bit 範圍。');
 const segments=[];let count=0;
 if(/\.(hex|ihx)$/i.test(name)){
  let upper=0,eof=false;
  for(const [lineIndex,line] of new TextDecoder('utf-8',{fatal:true}).decode(bytes).split(/\r?\n/).entries()){
   const s=line.trim();if(!s)continue;const fail=()=>{throw Error(`HEX 第 ${lineIndex+1} 行格式或 checksum 錯誤。`)};
   if(eof||!/^:([\da-f]{2})+$/i.test(s))fail();const r=Uint8Array.from(s.slice(1).match(/../g),x=>parseInt(x,16));
   if(r.length!==r[0]+5||r.reduce((a,b)=>a+b,0)%256)fail();const n=r[0],addr=r[1]*256+r[2],t=r[3];
   if(t===0){const address=base+upper+addr;if(address+n>LIMIT)throw Error('HEX 位址超出 24-bit 範圍。');if(n){segments.push({address,data:r.slice(4,4+n)});count+=n}}
   else if(t===1){if(n||addr)fail();eof=true}
   else if(t===2||t===4){if(n!==2||addr)fail();upper=(r[4]*256+r[5])*(t===2?16:65536)}
   else if(t===3||t===5){if(n!==4||addr)fail()}
   else fail();
  }
  if(!eof)throw Error('HEX 缺少 EOF。');
 }else if(/\.(bin|fw)$/i.test(name)){if(base+bytes.length>LIMIT)throw Error('檔案超出 24-bit 範圍。');segments.push({address:base,data:bytes.slice()});count=bytes.length}
 else throw Error('請使用 BIN、FW 原始二進位檔或 Intel HEX / IHX。');
 if(!segments.length)throw Error('檔案沒有韌體資料。');segments.sort((a,b)=>a.address-b.address);
 for(let i=1;i<segments.length;i++)if(segments[i].address<segments[i-1].address+segments[i-1].data.length)throw Error('HEX 含重疊位址。');
 return {name,segments,byteCount:count,start:segments[0].address,end:segments.reduce((end,s)=>Math.max(end,s.address+s.data.length),0)};
}
const addressBytes=a=>[a>>>16&255,a>>>8&255,a&255];
const same=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
export class NorIsp{
 constructor(channel,{onProgress=()=>{},shouldCancel=()=>false,pollMs=2}={}){this.channel=channel;this.onProgress=onProgress;this.shouldCancel=shouldCancel;this.pollMs=pollMs;this.plan=null;this.writeIssued=false}
 cancelPoint(){if(this.shouldCancel())throw Object.assign(Error('已停止；已完成的 Flash 寫入保留。'),{name:'AbortError'})}
 progress(stage,address=0,completed=0,total=1){this.onProgress({stage,address,completed,total})}
 async spi(type,command,length=0,data=[],id=1,receive=type===0xBA){
  const c=this.channel;if(c.faulted)throw Error('HID 狀態未知，請重新連線。');
  const declared=c.layout.reports.find(r=>r.id===id)?.payload;if(!declared)throw Error(`缺少 Feature Report ${id}。`);
  const size=c.lengthMode==='windows'?c.layout.maxPayload:declared;
  const raw=buildFrame(type,command,length,data,size+1,id);
  try{
  const tx={direction:'TX',reportId:id,bytes:[...raw],webHidPayloadBytes:size};c.log(tx);c.emit?.({event:'hid-packet',...tx});await c.timed(c.device.sendFeatureReport(id,raw.subarray(1)),'ISP SetFeature',{reportId:id,payloadBytes:size,commandType:type,spiOpcode:command[0]});if(c.settleMs)await delay(c.settleMs);
  if(!receive)return;const r=await c.timed(c.device.receiveFeatureReport(id),'ISP GetFeature',{reportId:id,commandType:type,spiOpcode:command[0]}),rx={direction:'RX',reportId:id,bytes:[...new Uint8Array(r.buffer,r.byteOffset,r.byteLength)]};c.log(rx);c.emit?.({event:'hid-packet',...rx});return parseResponse(r,type,command,length,id);
  }catch(e){c.emit?.({event:'isp-transfer-or-response-error',reportId:id,commandType:type,spiOpcode:command[0],error:e});c.faulted=true;throw e}
 }
 async status(){const s=(await this.spi(0xBA,[5],1))[0];if(s===255)throw Error('Flash status FF 無效。');return s}
 async ready(timeout=4000){const end=Date.now()+timeout;while(true){if(!(await this.status()&1)){this.writeIssued=false;return}if(Date.now()>=end){this.channel.faulted=true;throw Error('Flash WIP 等待逾時；寫入狀態未知，需重新連線。')}await delay(this.pollMs)}}
 async enable(){await this.spi(0xB8,[6]);if(!((await this.status())&2))throw Error('Flash WEL 未設置，停止寫入。')}
 async mutation(command,length=0,data=[],id=1){await this.enable();this.writeIssued=true;await this.spi(0xB8,command,length,data,id);await this.ready()}
 async id(){const a=await this.spi(0xBA,[0x9F],3),b=await this.spi(0xBA,[0x9F],3);if(!same(a,b)||[0,255].includes(a[0])||a[2]<0x10||a[2]>0x18)throw Error('Flash ID 無效、不一致或超出 24-bit NOR 容量。');
  // Confirmed 4 KiB-sector / 256-byte-page NOR families; NAND is deliberately rejected.
  if(!((a[0]===0xEF&&a[1]===0x40)||(a[0]===0xC2&&a[1]===0x20)||(a[0]===0xC8&&a[1]===0x40)))throw Error(`尚未建立此 Flash 型號的 NOR profile：${[...a].map(x=>hex(x)).join(' ')}。`);return [...a]}
 async read(address,length){return this.spi(0xBA,[3,...addressBytes(address)],length,[],2)}
 async sector(address){const data=new Uint8Array(SECTOR);for(let n=0;n<SECTOR;n+=CHUNK){this.cancelPoint();data.set(await this.read(address+n,CHUNK),n)}return data}
 async selectBank(bank){const c=this.channel;await c.rawWrite(0,bank);if(await c.rawRead(0)!==bank)throw Error(`ISP Bank ${hex(bank)} 選取讀回不符。`)}
 async session(fn){
  const c=this.channel;return c.transaction(async()=>{
   const bank=await c.rawRead(0);let r0d,r02,result,error,paused=false,cleanup={reconnectRequired:false,bankRestored:false};
   const pauseMcu=async()=>{
    await this.selectBank(0);r0d=await c.rawRead(0x0D);
    // REG000D bits 1:0 enable MCU1/MCU0. Resume may restart USB firmware.
    if(r0d&3){paused=true;await c.rawWrite(0x0D,0)}
    await this.selectBank(0x20);
   };
   try{await this.selectBank(0x20);r02=await c.rawRead(2);await c.rawWrite(2,0x80);result=await fn({pauseMcu})}
   catch(e){error=e}
   finally{
    if(c.faulted){error=Object.assign(Error(`${error?.message?error.message+'；':''}傳輸狀態未知，無法確認暫存器已恢復。`),{name:error?.name||'Error',cause:error});cleanup.reconnectRequired=true}
    else try{
     if(this.writeIssued)await this.ready();
     if(r02!==undefined){await this.selectBank(0x20);await c.rawWrite(2,r02);if(await c.rawRead(2)!==r02)throw Error('B20 R02 讀回不符')}
     if(paused){
      await this.selectBank(0);
      cleanup={reconnectRequired:true,bankRestored:false,originalBank:bank,bankAtMcuResume:0,mcuResume:'unknown'};
      // Final transfer: no register read, bank write, or SPI request after resume.
      // The supplied capture accepts A0 R0D=03, then rejects the next A2 R0D.
      c.reconnectReason='MCU 啟用結果待確認，可直接重新選取 USB 裝置。';
      await c.rawWrite(0x0D,r0d);cleanup.mcuResume='sent';c.reconnectReason='MCU 啟用已送出，可直接重新選取 USB 裝置。';c.faulted=true;
     }else{await this.selectBank(bank);cleanup={reconnectRequired:false,bankRestored:true,originalBank:bank,mcuResume:'not-needed'}}
    }catch(e){c.faulted=true;cleanup.reconnectRequired=true;error=Object.assign(Error(`${error?.message?error.message+'；':''}恢復設定失敗：${e.message}`),{name:error?.name||'Error',cause:error||e})}
   }
   if(error){error.cleanup=cleanup;if(result)error.partialResult=result;throw error}return Object.assign(result,{cleanup});
  });
 }
 async inspect(image){this.plan=null;return this.session(async()=>{
  const report2=this.channel.layout.reports.find(r=>r.id===2);if(!report2||report2.payload<139)throw Error('Report 2 長度不足，不能進行 ISP。');
  const id=await this.id();if(image.end>2**id[2])throw Error('韌體超出 Flash 容量。');await this.ready();const status=await this.status();
  const addresses=[...new Set(image.segments.flatMap(s=>{const a=[];for(let n=Math.floor(s.address/SECTOR)*SECTOR;n<s.address+s.data.length;n+=SECTOR)a.push(n);return a}))].sort((a,b)=>a-b);
  const sectors=[];for(const [i,address] of addresses.entries()){
   this.progress('備份／檢查',address,i,addresses.length);const before=await this.sector(address),after=before.slice();
   for(const s of image.segments){const lo=Math.max(address,s.address),hi=Math.min(address+SECTOR,s.address+s.data.length);if(lo<hi)after.set(s.data.subarray(lo-s.address,hi-s.address),lo-address)}
   sectors.push({address,before,after,changed:!same(before,after)});
  }
  const plan={image,id,status,sectors,device:this.channel.device,changed:sectors.filter(s=>s.changed).length};this.progress('檢查完成',image.start,1,1);return plan;
 }).then(plan=>{this.plan=plan;return plan})}
 async program(plan,{unlock=false}={}){
  if(!plan||plan!==this.plan||plan.device!==this.channel.device)throw Error('請重新檢查檔案與裝置。');this.plan=null;const result={id:plan.id,erased:0,programmed:0,verified:0,sectors:plan.changed};
  try{return await this.session(async({pauseMcu})=>{
   if(!same(await this.id(),plan.id))throw Error('Flash ID 已變更。');await this.ready();let originalStatus=await this.status(),statusChanged=false,operationError;const bpMask=plan.id[0]===0xC2?0x3C:0x1C;
   try{
    if(plan.changed&&(originalStatus&bpMask)&&!unlock)throw Error('Flash 已保護；需勾選解除 BP 保護後重新開始。');
    if(plan.changed)await pauseMcu();
    // Revalidate every backup before any erase. No writes on changed device contents.
    for(const s of plan.sectors){this.progress('確認備份',s.address);if(!same(await this.sector(s.address),s.before))throw Error(`Flash 內容已變更：${hex(s.address,6)}，請重新檢查。`)}
    if(plan.changed&&(originalStatus&bpMask)){if(!unlock)throw Error('Flash 已保護；需勾選解除 BP 保護後重新開始。');statusChanged=true;await this.mutation([1],1,[originalStatus&~bpMask&~3]);if(await this.status()&bpMask)throw Error('Flash 保護未解除。')}
    for(const s of plan.sectors.filter(s=>s.changed)){
     this.cancelPoint();this.progress('擦除',s.address,result.verified,plan.changed);await this.mutation([0x20],3,addressBytes(s.address));result.erased++;
     for(let n=0;n<SECTOR;n+=CHUNK){this.cancelPoint();const bytes=s.after.subarray(n,n+CHUNK);if(bytes.every(x=>x===255))continue;this.progress('寫入',s.address+n,result.verified,plan.changed);await this.mutation([2,...addressBytes(s.address+n)],bytes.length,bytes,2);result.programmed+=bytes.length}
     for(let n=0;n<SECTOR;n+=CHUNK){this.cancelPoint();this.progress('讀回驗證',s.address+n,result.verified,plan.changed);const actual=await this.read(s.address+n,CHUNK);for(let j=0;j<CHUNK;j++)if(actual[j]!==s.after[n+j])throw Error(`讀回不符 @ ${hex(s.address+n+j,6)}：預期 ${hex(s.after[n+j])} / 實際 ${hex(actual[j])}`)}result.verified++;
    }
    result.flashVerified=true;
   }catch(e){operationError=e}
   finally{if(statusChanged&&!this.channel.faulted)try{await this.mutation([1],1,[originalStatus&~3]);if((await this.status()&0xFC)!==(originalStatus&0xFC))throw Error('SR1 讀回不符')}catch(e){operationError=Error(`${operationError?.message||''}；恢復 Flash 保護失敗：${e.message}`)}}
   if(operationError)throw operationError;this.progress('完成',0,1,1);return {...result,status:'verified'};
  })}catch(e){e.partialResult={...result,flashVerified:result.flashVerified===true,cleanup:e.cleanup};throw e}
 }
}
