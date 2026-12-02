// wintools-ctxtool ctapi.cpp: ct_ram_read/write, ct_i2c_init/read_one/write_one.
import {delay,hex} from './hid-register-core.mjs?v=0.26.1124.1';
export const MEMORY_REVISION='2026-11-17-xram-i2c-v1';
const I2C_OUT=0x0660,I2C_IN=0x06A0;
function integer(n,min,max,label){if(!Number.isInteger(n)||n<min||n>max)throw Error(`${label} 超出範圍。`);return n}
function range(address,length){integer(address,0,65535,'RAM 位址');integer(length,1,65536,'長度');if(address+length>65536)throw Error('RAM 範圍超出 FFFF，不允許位址回繞。')}
function byte(n){return integer(n,0,255,'Byte')}
function cancel(shouldCancel){if(shouldCancel())throw Object.assign(Error('操作已停止；已完成寫入保留。'),{name:'AbortError'})}
function writes(entries){if(!Array.isArray(entries)||!entries.length||entries.length>256)throw Error('請指定 1–256 格。');const seen=new Set();return entries.map(e=>{byte(e.index);byte(e.value);if(seen.has(e.index))throw Error('位址重複。');seen.add(e.index);return {...e}}).sort((a,b)=>a.index-b.index)}
export class MemoryAccess{
 constructor(channel,{pollMs=10,pollCount=10}={}){this.channel=channel;this.pollMs=pollMs;this.pollCount=pollCount}
 async rawRead(address,length){range(address,length);if(length>32)throw Error('單次 RAM 讀取最多 32 bytes。');try{return await this.channel.exchange(0xAA,[address>>>8,address&255],length,[],true,1)}catch(e){this.channel.faulted=true;throw e}}
 async rawWrite(address,data){range(address,data.length);if(data.length>128)throw Error('單次 RAM 寫入最多 128 bytes。');for(const v of data)byte(v);try{await this.channel.exchange(0xA8,[address>>>8,address&255],data.length,data,false,2)}catch(e){this.channel.faulted=true;throw e}}
 async readRam(address,length=1,{onProgress=()=>{},shouldCancel=()=>false}={}){
  range(address,length);const result={operation:'xram-read',address,values:Array(length).fill(null),completed:0,total:length};
  return this.channel.transaction(async()=>{try{for(let n=0;n<length;n+=32){cancel(shouldCancel);const data=await this.rawRead(address+n,Math.min(32,length-n));for(let j=0;j<data.length;j++){result.values[n+j]=data[j];result.completed++;onProgress({index:n+j,value:data[j],completed:result.completed,total:length})}}return result}catch(e){e.partialResult=result;throw e}})
 }
 async writeRam(base,entries,{onProgress=()=>{},shouldCancel=()=>false}={}){
  const list=writes(entries);range(base,list.at(-1).index+1);const result={operation:'xram-write',address:base,results:[],completed:0,total:list.length,status:'completed'};
  return this.channel.transaction(async()=>{try{for(const {index,value} of list){cancel(shouldCancel);const before=(await this.rawRead(base+index,1))[0];await this.rawWrite(base+index,[value]);const readback=(await this.rawRead(base+index,1))[0],entry={index,before,requested:value,readback,match:readback===value};result.results.push(entry);result.completed++;onProgress({...entry,completed:result.completed,total:list.length});if(!entry.match){result.status='readback-mismatch';break}}return result}catch(e){e.partialResult=result;throw e}})
 }
 async select(bank){const c=this.channel;await c.rawWrite(0,bank);if(await c.rawRead(0)!==bank)throw Error(`Bank ${hex(bank)} 選取讀回不符。`)}
 async i2cSession(slave,fn){
  byte(slave);if(slave&1)throw Error('Slave 請填 ctxtool 的 8-bit 寫入位址（偶數）；7-bit 位址請先左移 1。');
  const c=this.channel;return c.transaction(()=>c.withBank(0x21,async()=>{
   const saved=[],scratch=[];let clock,result,error;
   const saveSet=async(index,value)=>{const old=await c.rawRead(index);saved.push([index,old]);await c.rawWrite(index,value)};
   try{
    // Preserve the bridge's config and the bytes used by the native 0660/06A0 buffers.
    for(const [address,length] of [[I2C_OUT,2],[I2C_IN,1]])scratch.push([address,await this.rawRead(address,length)]);
    await this.select(0);const chip=await c.rawRead(0x71);await this.select(1);const index=chip===0x76?0x0A:0x03,mask=chip===0x76?0xC0:0x30;
    const old=await c.rawRead(index);clock={index,old};await c.rawWrite(index,(old&~mask)|(chip===0x76?0x80:0x20));
    await this.select(0x21);
    for(const [index,value] of [[0x11,4],[0x20,slave],[0x21,0x60],[0x22,6],[0x23,0xA0],[0x24,6]])await saveSet(index,value);
    for(const index of [0x25,0x26])saved.push([index,await c.rawRead(index)]);
    result=await fn();
   }catch(e){error=e}
   finally{
    if(!c.faulted)try{
     await this.select(0x21);await c.rawWrite(0x27,0);
     for(const [address,data] of scratch)await this.rawWrite(address,data);
     for(const [index,value] of saved.reverse()){await c.rawWrite(index,value);if(await c.rawRead(index)!==value)throw Error(`Bank 21 R${hex(index)} 恢復讀回不符`)}
     if(clock){await this.select(1);await c.rawWrite(clock.index,clock.old);if(await c.rawRead(clock.index)!==clock.old)throw Error('I2C 時脈設定恢復讀回不符')}
     await this.select(0x21);
    }catch(e){const wrapped=Error(`${error?error.message+'；':''}恢復 I2C 設定失敗：${e.message}`);wrapped.partialResult=error?.partialResult;error=wrapped}
   }
   if(error)throw error;return {...result,bridgeRestored:true};
  }))
 }
 async transfer(index,value){
  byte(index);if(value!==undefined)byte(value);const c=this.channel,write=value!==undefined;
  await c.rawWrite(0x25,write?2:1);await c.rawWrite(0x26,write?0:1);await this.rawWrite(I2C_OUT,write?[index,value]:[index]);
  await c.rawWrite(0x27,0);
  let status=0,finished=false;
  try{await c.rawWrite(0x27,1);for(let i=0;i<this.pollCount;i++){status=await c.rawRead(0x27);if(status&2){finished=true;break}if(this.pollMs)await delay(this.pollMs)}}
  catch(e){c.faulted=true;c.reconnectReason='I²C 傳輸結果未知，請重新選取裝置並確認匯流排狀態。';throw e}
  if(!finished){c.faulted=true;c.reconnectReason='I²C 逾時，請重新選取裝置並確認匯流排狀態。';throw Error(`I²C transfer 逾時 @ ${hex(index)}；未確認匯流排已完成，停止後續操作。`)}
  await c.rawWrite(0x27,0);if(status&0x80)throw Error(`I²C 匯流排回報失敗 @ ${hex(index)}（status ${hex(status)}），不是有效 FF 讀值。`);
  return write?undefined:(await this.rawRead(I2C_IN,1))[0];
 }
 async readI2c(slave,start=0,length=1,{onProgress=()=>{},shouldCancel=()=>false}={}){
  byte(start);integer(length,1,256,'長度');if(start+length>256)throw Error('I²C register 範圍超出 FF。');const result={operation:'i2c-read',slave,start,values:Array(length).fill(null),completed:0,total:length};
  return this.i2cSession(slave,async()=>{try{for(let i=0;i<length;i++){cancel(shouldCancel);const value=await this.transfer(start+i);result.values[i]=value;result.completed++;onProgress({index:i,value,completed:result.completed,total:length})}return result}catch(e){e.partialResult=result;throw e}})
 }
 async writeI2c(slave,entries,{onProgress=()=>{},shouldCancel=()=>false}={}){
  const list=writes(entries),result={operation:'i2c-write',slave,results:[],completed:0,total:list.length,status:'completed'};
  return this.i2cSession(slave,async()=>{try{for(const {index,value} of list){cancel(shouldCancel);const before=await this.transfer(index);await this.transfer(index,value);const readback=await this.transfer(index),entry={index,before,requested:value,readback,match:readback===value};result.results.push(entry);result.completed++;onProgress({...entry,completed:result.completed,total:list.length});if(!entry.match){result.status='readback-mismatch';break}}return result}catch(e){e.partialResult=result;throw e}})
 }
}
export function memoryGridAdapter(channel,kind){const m=new MemoryAccess(channel);return {device:channel.device,get faulted(){return channel.faulted},readRegister:async(target,index)=>{const r=kind==='XRAM'?await m.readRam(target+index):await m.readI2c(target,index);return {...r,index,value:r.values[0],bank:target}},readBank:(target,options)=>kind==='XRAM'?m.readRam(target,256,options):m.readI2c(target,0,256,options),writeBank:(target,entries,options)=>kind==='XRAM'?m.writeRam(target,entries,options):m.writeI2c(target,entries,options)}}
