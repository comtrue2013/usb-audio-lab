// Protocol reference: comtrue2013/wintools-ctxtool @ 6d27dbf, src/ctapi.cpp.
export const SOURCE={repository:'comtrue2013/wintools-ctxtool',commit:'6d27dbf313d1245ae7bb7350d520a85ccdb6ed9a',transport:'WebHID / vendor 0xCE / Feature Report 1',parserVersion:'2026-11-17-native-offset-v3',bankGridVersion:'2026-11-17-grid1',reportLayoutVersion:'2026-11-18-collection-dedup-v2'};
export const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
export const hex=(n,width=2)=>n.toString(16).toUpperCase().padStart(width,'0');
export function byteHex(text,label='數值'){const s=String(text).trim().replace(/^0x/i,'');if(!/^[0-9a-f]{1,2}$/i.test(s))throw Error(`${label} 請填 00–FF 十六進位值。`);return parseInt(s,16)}
export function wordHex(text,label='VID'){const s=String(text).trim().replace(/^0x/i,'');if(!/^[0-9a-f]{1,4}$/i.test(s))throw Error(`${label} 請填最多 4 位十六進位值。`);return parseInt(s,16)}
export function featureReports(device){
 const reports=new Map();
 function walk(collections){for(const c of collections||[]){
  for(const r of c.featureReports||[]){
   const bits=(r.items||[]).reduce((s,x)=>s+x.reportSize*x.reportCount,0);
   if(!Number.isSafeInteger(bits)||bits<0||bits%8!==0)throw Error('Feature Report 不是完整 byte 格式。');
   // Chromium propagates descendant report items to ancestors. These are
   // overlapping views of one report, not consecutive pieces to concatenate.
   // Retain the complete (largest) view for each ID, including platform padding.
   reports.set(r.reportId,Math.max(reports.get(r.reportId)||0,bits/8));
  }
  walk(c.children);
 }}
 walk(device.collections);return [...reports].map(([id,payload])=>({id,payload}));
}
export function featureLayout(device){
 const reports=featureReports(device);let vendor=false;
 function walk(collections){for(const c of collections||[]){if(c.usagePage===0xFF00)vendor=true;walk(c.children)}}walk(device.collections);
 const bytes=reports.find(r=>r.id===1)?.payload;
 if(!vendor||!bytes||bytes<9||bytes>1024)throw Error('此 HID 介面未宣告可用的 Vendor 0xFF00 / Feature Report 1，請重新選取。');
 const max=Math.max(...reports.map(r=>r.payload));if(max>1024)throw Error('Feature Report 超出此工具支援長度。');
 return {report1Payload:bytes,maxPayload:max,reports};
}
// Includes Report ID for logging/native reference; WebHID receives ID separately.
function requireByte(value){if(!Number.isInteger(value)||value<0||value>255)throw Error('值必須介於 00–FF。')}
export function buildFrame(type,command,dataLength,writeData=[],totalBytes=64,reportId=1){requireByte(dataLength);if(!command.length||command.length>255||!Number.isInteger(totalBytes)||totalBytes>1025)throw Error('封包參數不正確。');for(const x of [...command,...writeData])requireByte(x);if(![0xA0,0xA2,0xA8,0xAA,0xB8,0xBA].includes(type))throw Error('未支援的指令。');if(totalBytes<8+command.length+Math.max(dataLength,writeData.length))throw Error('Feature Report 長度不足。');const raw=new Uint8Array(totalBytes);raw.set([reportId,8,0xCE,type,command.length,dataLength,0,0]);raw.set(command,8);raw.set(writeData,8+command.length);return raw}
export function parseResponse(view,type,command,dataLength,reportId=1){
 const bytes=view instanceof Uint8Array?view:new Uint8Array(view.buffer,view.byteOffset,view.byteLength);
 let offset;
 if(bytes.length>=8&&bytes[1]===8&&bytes[2]===0xCE){if(bytes[0]!==reportId)throw Error(`回應 Report ID 不符（預期 ${reportId}）。`);offset=0;}
 else if(bytes.length>=7&&bytes[0]===8&&bytes[1]===0xCE)offset=-1;
 else throw Error('回應 header 不符（08 CE），請查看 RX 封包。');
 const at=n=>bytes[n+offset];
 if((at(3)&0xFE)!==type||at(4)!==command.length||at(5)!==dataLength)
  throw Error('回應指令或長度不符，無法視為有效讀值。');
 const start=8+command.length+offset;
 if(bytes.length<start+dataLength)throw Error('回應資料不足。');
 // Match native ctapi.cpp: ct_reg_read returns buf[9], and SPI reads
 // use buf[8 + cmd_len + i]. Neither requires an echoed command/index.
 // Actual 7035 R00 replies contain E2 at byte 8 and 00 at byte 9.
 // Header/type/length checks remain; this protocol has no sequence ID.
 return bytes.slice(start,start+dataLength);
}
export class RegisterChannel{
 constructor(device,{lengthMode='descriptor',timeoutMs=5000,settleMs=1,log=()=>{},locks=null,observe=()=>{}}={}){this.device=device;this.layout=featureLayout(device);this.lengthMode=lengthMode;this.payloadLength=lengthMode==='windows'?this.layout.maxPayload:this.layout.report1Payload;this.timeoutMs=timeoutMs;this.settleMs=settleMs;this.log=log;this.locks=locks;this.observe=observe;this.busy=false;this.faulted=false}
 emit(item){try{this.observe(item)}catch{/* Diagnostics must never change hardware behavior. */}}
 async open(){const started=performance.now();this.emit({event:'hid-open-start'});try{if(!this.device.opened)await this.device.open();this.emit({event:'hid-open-complete',durationMs:performance.now()-started})}catch(error){this.emit({event:'hid-open-error',error,durationMs:performance.now()-started});throw error}}
 async close(){this.emit({event:'hid-close-start'});try{await this.device.close();this.emit({event:'hid-close-complete'})}catch(error){this.emit({event:'hid-close-error',error});throw error}}
 async timed(promise,phase,detail={}){let timer;const started=performance.now();this.emit({event:'hid-transfer-start',phase,...detail});try{const result=await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>{this.faulted=true;reject(Error(`${phase} 逾時；結果未知，請斷線後重新連接。`))},this.timeoutMs)})]);this.emit({event:'hid-transfer-complete',phase,...detail,durationMs:performance.now()-started});return result}catch(error){this.emit({event:'hid-transfer-error',phase,...detail,durationMs:performance.now()-started,error,faulted:this.faulted});throw error}finally{clearTimeout(timer)}}
 async exchange(type,command,dataLength,writeData=[],receive=true,reportId=1){
  if(this.faulted)throw Error('傳輸狀態未知，請重新連線。');if(!this.device.opened)throw Error('HID 裝置未開啟。');
  const declared=this.layout.reports.find(r=>r.id===reportId)?.payload;if(!declared)throw Error(`缺少 Feature Report ${reportId}。`);
  const length=this.lengthMode==='windows'?this.layout.maxPayload:declared;
  const raw=buildFrame(type,command,dataLength,writeData,length+1,reportId),tx={direction:'TX',reportId,bytes:[...raw],webHidPayloadBytes:length};this.log(tx);this.emit({event:'hid-packet',...tx});
  await this.timed(this.device.sendFeatureReport(reportId,raw.subarray(1)),'SetFeature',{reportId,payloadBytes:length,commandType:type});if(this.settleMs)await delay(this.settleMs);if(!receive)return;
  const view=await this.timed(this.device.receiveFeatureReport(reportId),'GetFeature',{reportId,commandType:type});const bytes=new Uint8Array(view.buffer,view.byteOffset,view.byteLength),rx={direction:'RX',reportId,bytes:[...bytes]};this.log(rx);this.emit({event:'hid-packet',...rx});try{return parseResponse(view,type,command,dataLength,reportId)}catch(error){this.emit({event:'hid-response-error',reportId,commandType:type,receivedBytes:bytes.length,error});throw error}
 }
 async transaction(fn){if(this.busy)throw Error('上一個 HID 操作尚未結束。');if(this.faulted)throw Error('傳輸狀態未知，請重新連線。');this.busy=true;try{if(this.locks)return await this.locks.request(`usb-lab-hid-${this.device.vendorId}-${this.device.productId}`,{ifAvailable:true},async lock=>{if(!lock)throw Error('另一個分頁正在操作此 VID／PID，請稍後再試。');return fn()});return await fn()}finally{this.busy=false}}
 async rawRead(index){return (await this.exchange(0xA2,[index],1))[0]}
 async rawWrite(index,value){await this.exchange(0xA0,[index],1,[value],false)}
 async withBank(bank,fn){const previous=await this.rawRead(0);let selected=false,result,error,partialResult;try{if(previous!==bank){selected=true;await this.rawWrite(0,bank);if(await this.rawRead(0)!==bank)throw Error('Bank 選取讀回不符。')}result=await fn();}catch(e){error=e;partialResult=e.partialResult}finally{if(selected){if(this.faulted){const e=Error('傳輸狀態未知，無法確認原 Bank 已恢復。');error=error?Error(`${error.message}；${e.message}`):e}else try{await this.rawWrite(0,previous);if(await this.rawRead(0)!==previous)throw Error('原 Bank 恢復後讀回不符。')}catch(e){error=Error(`${error?error.message+'；':''}恢復原 Bank 失敗：${e.message}`)}}}if(error){if(partialResult)error.partialResult=partialResult;throw error}return {...result,originalBank:previous,bankRestored:true}}
 async readCurrentBank(){return this.transaction(async()=>({operation:'current-bank',value:await this.rawRead(0)}))}
 async readRegister(bank,index){requireByte(bank);requireByte(index);return this.transaction(()=>this.withBank(bank,async()=>({operation:'read',bank,index,value:await this.rawRead(index)})))}
 async writeRegister(bank,index,value){requireByte(bank);requireByte(index);requireByte(value);if(index===0)throw Error('R00 是 Bank selector，請使用 Bank 欄位；此頁不直接寫入 R00。');return this.transaction(()=>this.withBank(bank,async()=>{const before=await this.rawRead(index);await this.rawWrite(index,value);const readback=await this.rawRead(index);return {operation:'write-readback',bank,index,before,requested:value,readback,match:readback===value}}))}
 async readBank(bank,{onProgress=()=>{},shouldCancel=()=>false}={}){
  requireByte(bank);
  const result={operation:'bank-read',bank,values:Array(256).fill(null),completed:0,total:256};
  return this.transaction(()=>this.withBank(bank,async()=>{
   try{for(let index=0;index<256;index++){
    if(shouldCancel())throw Object.assign(Error('整 Bank 讀取已停止。'),{name:'AbortError'});
    const value=await this.rawRead(index);result.values[index]=value;result.completed++;
    onProgress({index,value,completed:result.completed,total:256});
    if(index%16===15)await delay(0);
   }}catch(e){e.partialResult=result;throw e}
   return result;
  }));
 }
 async writeBank(bank,entries,{onProgress=()=>{},shouldCancel=()=>false}={}){
  requireByte(bank);
  if(!Array.isArray(entries)||!entries.length||entries.length>255)throw Error('請指定 1–255 個要寫入的暫存器。');
  const seen=new Set(),writes=entries.map(({index,value})=>{
   requireByte(index);requireByte(value);
   if(index===0)throw Error('R00 是 Bank selector，不列入 Bank 寫入。');
   if(seen.has(index))throw Error('寫入清單有重複位址。');seen.add(index);return {index,value};
  }).sort((a,b)=>a.index-b.index);
  const result={operation:'bank-write',bank,results:[],completed:0,total:writes.length,status:'completed'};
  return this.transaction(()=>this.withBank(bank,async()=>{
   try{for(const {index,value} of writes){
    if(shouldCancel())throw Object.assign(Error('Bank 寫入已停止；已完成的寫入保留。'),{name:'AbortError'});
    const before=await this.rawRead(index);await this.rawWrite(index,value);
    const readback=await this.rawRead(index),entry={index,before,requested:value,readback,match:readback===value};
    result.results.push(entry);result.completed++;onProgress({...entry,completed:result.completed,total:writes.length});
    if(!entry.match){result.status='readback-mismatch';break}
    if(result.completed%16===0)await delay(0);
   }}catch(e){e.partialResult=result;throw e}
   return result;
  }));
 }
 async writeWholeBank(bank,values,options){
  if(!Array.isArray(values)||values.length!==256)throw Error('整 Bank 寫入需要完整 256 bytes。');
  values.forEach(requireByte);
  return this.writeBank(bank,values.slice(1).map((value,i)=>({index:i+1,value})),options);
 }
 async #flashIdSamples(count){
  const samples=[];
  for(let i=0;i<count;i++)samples.push([...(await this.exchange(0xBA,[0x9F],3))]);
  const first=samples[0];
  if(!samples.every(id=>id.every((v,i)=>v===first[i])))throw Error(`Flash ID 不一致：${samples.map(id=>id.map(x=>hex(x)).join(' ')).join(' / ')}`);
  if(first.every(x=>x===0)||first.every(x=>x===255)||[0,255].includes(first[0])||[0,255].includes(first[2]))throw Error(`Flash ID 無效：${first.map(x=>hex(x)).join(' ')}，請檢查介面、封包長度與裝置狀態。`);
  return {operation:'flash-id',id:first,samples,repeatMatch:true,capacityCandidateBytes:first[2]>=0x10&&first[2]<=0x1A?2**first[2]:null,capacityMeaning:'依 JEDEC 第三 byte 推算，未確認型號與 NOR/NAND；未執行 erase/program/status-write'};
 }
 async readFlashId(){return this.transaction(()=>this.#flashIdSamples(2))}
 async selfTest(){return this.transaction(async()=>{
  const bankReads=[];
  try{for(let i=0;i<3;i++)bankReads.push(await this.rawRead(0))}
  catch(e){throw Error(`自測 Bank 讀取失敗：${e.message}`,{cause:e})}
  let flash;
  try{flash=await this.#flashIdSamples(5)}
  catch(e){throw Error(`自測 Flash ID 失敗：${e.message}`,{cause:e})}
  return {operation:'self-test',status:'passed',bankReads,bankChanged:bankReads.some(x=>x!==bankReads[0]),flash,registerWritesPerformed:false,flashWritesPerformed:false};
 })}

}
// Runs through the same packet adapter; never connects to USB.
export class SimulatedHidDevice{
 constructor({omitReportId=false}={}){this.vendorId=0x2FC6;this.productId=0;this.productName='模擬 HID 裝置（記憶體模型）';this.opened=false;this.bank=0;this.registers=new Map();this.omitReportId=omitReportId;this.collections=[{usagePage:0xFF00,usage:1,featureReports:[{reportId:1,items:[{reportSize:8,reportCount:63}]},{reportId:2,items:[{reportSize:8,reportCount:143}]}],children:[]}];this.pending=null;this.sent=[]}
 async open(){this.opened=true}async close(){this.opened=false}
 async sendFeatureReport(id,payload){if(!this.opened)throw Error('模擬裝置已關閉');const raw=new Uint8Array(payload.length+1);raw[0]=id;raw.set(payload,1);this.sent.push([...raw]);this.pending=raw;if(raw[3]===0xA0){const index=raw[8],value=raw[9];if(index===0)this.bank=value;else this.registers.set(this.bank*256+index,value)}}
 async receiveFeatureReport(){const raw=this.pending.slice();if(raw[3]===0xA2){raw[9]=raw[8]===0?this.bank:this.registers.get(this.bank*256+raw[8])||0;raw[8]=0xE2;}else if(raw[3]===0xBA&&raw[8]===0x9F){raw[8]=0;raw.set([0xEF,0x40,0x16],9);}raw[3]|=1;return new DataView((this.omitReportId?raw.slice(1):raw).buffer)}
}
