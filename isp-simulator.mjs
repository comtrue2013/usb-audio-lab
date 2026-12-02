// Development-only memory device. Its results are always labelled simulation.
import {SimulatedHidDevice} from './hid-register-core.mjs?v=0.26.1124.1';
export class SimulatedNorDevice extends SimulatedHidDevice{
 constructor(options={}){super(options);this.productName='模擬 SPI NOR（非實機）';this.flash=new Uint8Array(65536).fill(255);this.flashId=[0xEF,0x40,0x10];this.status=0;this.wip=0;this.registers.set(0x0D,3);this.ignoreProgram=false}
 async sendFeatureReport(id,payload){
  await super.sendFeatureReport(id,payload);const r=this.pending;if(![0xB8,0xBA].includes(r[3]))return;
  if(r[3]!==0xB8)return;const op=r[8],address=r[9]*65536+r[10]*256+r[11];
  if(op===6){this.status|=2;return}if(!(this.status&2))throw Error('Simulator: WREN missing');
  if(op===1){this.status=r[9]&0xFC}
  else if(this.status&0x1C){this.status&=~2;return}
  else if(op===0x20){const start=Math.floor(address/4096)*4096;this.flash.fill(255,start,start+4096)}
  else if(op===2){if((address&255)+r[5]>256)throw Error('Simulator: page boundary');if(!this.ignoreProgram)for(let i=0;i<r[5];i++)this.flash[address+i]&=r[12+i]}
  else throw Error('Simulator: unknown SPI write');this.status&=~2;this.wip=2;
 }
 async receiveFeatureReport(){const r=this.pending;if(r[3]!==0xBA)return super.receiveFeatureReport();const raw=r.slice(),op=r[8];if(op===0x9F)raw.set(this.flashId,9);else if(op===5){raw[9]=this.status|(this.wip>0?1:0);if(this.wip>0)this.wip--}else if(op===3){const address=r[9]*65536+r[10]*256+r[11];raw.set(this.flash.subarray(address,address+r[5]),12)}else throw Error('Simulator: unknown SPI read');raw[3]=0xBB;raw[8]=0;return new DataView((this.omitReportId?raw.slice(1):raw).buffer)}
}
