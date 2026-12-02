// Flash-only SPI access reuses the ISP transport and bypass/Bank restoration.
import {NorIsp,LIMIT,CHUNK} from './isp-core.mjs?v=0.26.1124.1';
import {hex} from './hid-register-core.mjs?v=0.26.1124.1';
export const SPI_FLASH_REVISION='2026-11-18-flash-read-v1';
export function flashRange(address,length){
 if(!Number.isSafeInteger(address)||address<0||address>=LIMIT||!Number.isSafeInteger(length)||length<1||length>LIMIT||address+length>LIMIT)
  throw Error('Flash 範圍須在 24-bit 位址內，長度至少 1 byte，不允許位址回繞。');
 return {address,length};
}
export function flashHex(text,label){
 const s=String(text).trim().replace(/^0x/i,'');
 if(!/^[0-9a-f]{1,7}$/i.test(s))throw Error(`${label} 請填十六進位數值。`);
 return parseInt(s,16);
}
export class SpiFlash extends NorIsp{
 async info(){return this.session(async()=>{
  this.cancelPoint();const id=await this.id(),status=await this.status();
  return {operation:'spi-flash-info',id,capacity:2**id[2],status,wip:!!(status&1),wel:!!(status&2)};
 })}
 async readRange(address,length){
  flashRange(address,length);
  // Full 128-byte reads need native header + four command bytes + data.
  const report2=this.channel.layout.reports.find(r=>r.id===2);
  if(!report2||report2.payload<139)throw Error('Report 2 長度不足，不能讀取 Flash。');
  let completed=0;
  try{return await this.session(async()=>{
   this.cancelPoint();const id=await this.id();
   if(address+length>2**id[2])throw Error('讀取範圍超出 Flash 容量。');
   await this.ready();const data=new Uint8Array(length);
   for(let n=0;n<length;n+=CHUNK){
    this.cancelPoint();const count=Math.min(CHUNK,length-n);
    data.set(await this.read(address+n,count),n);completed+=count;
    this.progress('讀取 Flash',address+n,completed,length);
   }
   return {operation:'spi-flash-read',address,length,id,data,completed};
  })}catch(e){e.partialRead={address,length,completed};throw e}
 }
}
export function flashDump(data,address=0,limit=4096){
 const lines=[];
 for(let n=0;n<Math.min(data.length,limit);n+=16){
  const row=data.subarray(n,Math.min(n+16,limit));
  lines.push(`${hex(address+n,6)}  ${[...row].map(x=>hex(x)).join(' ').padEnd(47)}  ${[...row].map(x=>x>=32&&x<=126?String.fromCharCode(x):'.').join('')}`);
 }
 if(data.length>limit)lines.push(`… 僅預覽前 ${limit} bytes；匯出包含完整 ${data.length} bytes。`);
 return lines.join('\n');
}
