import {byteHex} from './hid-register-core.mjs?v=0.26.1124.1';

export class BankGridState{
 constructor(bank=0,{allowZero=false}={}){this.allowZero=allowZero;this.reset(bank)}
 reset(bank=0){this.bank=bank;this.values=Array(256).fill(null);this.drafts=new Map();this.issues=new Map()}
 acceptRead(index,value){this.values[index]=value;this.issues.delete(index)}
 edit(index,text){
  if(index===0&&!this.allowZero)throw Error('R00 是 Bank selector，不可在 Grid 寫入。');
  const value=byteHex(text,'Grid 數值');
  if(value===this.values[index])this.drafts.delete(index);else this.drafts.set(index,value);
  this.issues.delete(index);return value;
 }
 display(index){return this.drafts.has(index)?this.drafts.get(index):this.values[index]}
 revert(index){this.drafts.delete(index);this.issues.delete(index)}
 acceptWrite({index,readback,match}){this.values[index]=readback;if(match){this.drafts.delete(index);this.issues.delete(index)}else this.issues.set(index,'讀回不一致')}
 entries(){return [...this.drafts].map(([index,value])=>({index,value})).sort((a,b)=>a.index-b.index)}
 get complete(){return this.values.every(x=>Number.isInteger(x))}
 allValues(){return this.values.map((x,i)=>this.drafts.has(i)?this.drafts.get(i):x)}
 snapshot(){return {schema:'usb-lab-bank-v1',bank:this.bank,values:[...this.values],drafts:this.entries(),issues:[...this.issues].map(([index,error])=>({index,error})),complete:this.complete}}
}
