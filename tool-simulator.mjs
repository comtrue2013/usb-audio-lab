import {SimulatedNorDevice} from './isp-simulator.mjs?v=0.26.1124.1';
export class SimulatedToolDevice extends SimulatedNorDevice{
 constructor(options={}){super(options);this.ram=new Uint8Array(65536);this.i2c=new Map([[0x28,new Uint8Array(256)]]);this.i2c.get(0x28)[0]=0xA5;this.i2cPending=0;this.i2cFail=false;this.i2cTimeout=false;this.ignoreRamWrite=false;this.ignoreI2cWrite=false}
 async sendFeatureReport(id,payload){const bank=this.bank;await super.sendFeatureReport(id,payload);const r=this.pending;
  if(r[3]===0xA8&&!this.ignoreRamWrite)this.ram.set(r.subarray(10,10+r[5]),r[8]*256+r[9]);
  if(r[3]===0xA0&&bank===0x21&&r[8]===0x27){
   if(!r[9]){this.i2cPending=0;this.registers.set(0x2127,0);return}
   if(!(r[9]&1))return;const get=i=>this.registers.get(0x2100+i)||0,slave=get(0x20),bus=this.i2c.get(slave),out=get(0x21)+256*get(0x22),input=get(0x23)+256*get(0x24),index=this.ram[out];
   this.i2cError=!bus||this.i2cFail;this.i2cPending=2;this.registers.set(0x2127,0);
   if(!this.i2cError){if(get(0x25)===2&&!get(0x26)){if(!this.ignoreI2cWrite)bus[index]=this.ram[out+1]}else if(get(0x25)===1&&get(0x26)===1)this.ram[input]=bus[index];else throw Error('Simulator: unsupported I2C lengths')}
  }
 }
 async receiveFeatureReport(){const r=this.pending;if(r[3]===0xAA){const raw=r.slice();raw.set(this.ram.subarray(r[8]*256+r[9],r[8]*256+r[9]+r[5]),10);raw[3]=0xAB;raw[8]=0xE2;return new DataView((this.omitReportId?raw.slice(1):raw).buffer)}
  if(r[3]===0xA2&&this.bank===0x21&&r[8]===0x27&&this.i2cPending&&!this.i2cTimeout){if(!--this.i2cPending)this.registers.set(0x2127,2|(this.i2cError?0x80:0))}
  return super.receiveFeatureReport();
 }
}
