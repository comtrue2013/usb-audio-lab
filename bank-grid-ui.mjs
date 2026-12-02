import {byteHex,hex,SOURCE} from './hid-register-core.mjs?v=0.26.1124.1';
import {BankGridState} from './bank-grid-state.mjs?v=0.26.1124.1';

export function createBankGrid({getChannel,getMode,isBusy,setBusy,onHistory,log,getAccess=null}){
 const $=id=>document.getElementById(id),state=new BankGridState();
 let selected=0,running=false,cancelled=false,invalid=false;
 const cells=[];let pendingHex='';
 const disable=(id,value)=>{const el=$(id);if(el)el.disabled=value};
 const status=(text,error=false)=>{$('gridStatus').textContent=text;$('gridStatus').classList.toggle('error',error)};
 const access=()=>getAccess?getAccess():{kind:'REG',target:byteHex($('gridBank').value,'Grid Bank')};
 function bank(){const a=access();if(!Number.isInteger(a.target)||a.target<0||a.target>(a.kind==='XRAM'?0xFF00:255))throw Error('目標位址超出範圍。');return a.target}
 const isReg=()=>{try{return access().kind==='REG'}catch{return true}};
 const reserved=i=>i===0&&isReg();
 const prefix=()=>{let a;try{a=access()}catch{a={kind:'REG'}};return a.kind==='REG'?`B${hex(state.bank)}`:a.kind==='XRAM'?`XRAM ${hex(state.bank,4)}`:`I²C ${hex(state.bank)}`};
 const cellName=i=>(getAccess?.().kind||'REG')==='XRAM'?`X${hex(state.bank+i,4)}`:`R${hex(i)}`;
 function connected(){const c=getChannel();return !!c&&c.device.opened&&!c.faulted}
 function updateCell(i){
  const b=cells[i],v=state.display(i);b.textContent=v===null?'—':hex(v);
  b.classList.toggle('selected',i===selected);b.classList.toggle('draft',state.drafts.has(i));b.classList.toggle('mismatch',state.issues.has(i));
  b.setAttribute('aria-pressed',String(i===selected));b.tabIndex=i===selected?0:-1;b.setAttribute('aria-label',`${cellName(i)} ${v===null?'未讀取':hex(v)}${state.drafts.has(i)?' 待寫入':''}${reserved(i)?' Bank selector，透過 Grid Bank 切換':''}`);
  b.title=`${cellName(i)}${reserved(i)?' · Bank selector，透過 Grid Bank 切換':''}${state.issues.has(i)?' · 讀回不一致':''}`;
 }
 function updateBits(){const v=state.display(selected);[...$('gridBits').children].forEach((b,i)=>{b.setAttribute('aria-pressed',String(v!==null&&!!(v&(1<<(7-i)))))});}
 function selection(){
  $('gridSelected').textContent=`${prefix()} / ${cellName(selected)}`;
  const v=state.display(selected);$('gridValue').value=v===null?'':hex(v);invalid=false;$('gridValue').removeAttribute('aria-invalid');
  $('gridBinary').textContent=v===null?'尚未讀取':v.toString(2).padStart(8,'0');
  updateBits();
 }
 function sync(){
  const busy=isBusy(),ready=connected();let validBank=true;try{bank()}catch{validBank=false}
  $('gridBank').disabled=busy;
  for(const id of ['gridReadAll','gridReadOne'])disable(id,busy||!ready||!validBank);
  disable('gridWriteDirty',busy||!ready||!state.drafts.size||invalid||!validBank);
  disable('gridWriteAll',busy||!ready||!state.complete||invalid||!validBank);
  $('gridValue').disabled=busy||!ready||reserved(selected)||!validBank;
  disable('gridWriteOne',busy||!ready||reserved(selected)||!state.drafts.has(selected)||invalid||!validBank);
  $('gridCancel').disabled=!running||cancelled;
  disable('gridExport',busy);
  for(const b of cells)b.disabled=busy||!ready||!validBank;
  for(const b of $('gridBits').children)b.disabled=busy||!ready||reserved(selected)||invalid||state.display(selected)===null;
  if($('gridWriteDirty'))$('gridWriteDirty').textContent=`寫入變更（${state.drafts.size}）`;
  $('gridLoaded').textContent=`${prefix()} · 已讀 ${state.values.filter(x=>x!==null).length}/256 · 待寫 ${state.drafts.size}`;
 }
 function render(){try{state.allowZero=!isReg()}catch{}cells.forEach((_,i)=>updateCell(i));selection();sync()}
 function reset(){let target=0;try{target=bank()}catch{}state.reset(target);selected=0;cancelled=false;$('gridProgress').value=0;status('尚未讀取。點選格子讀取，或 Read all 讀取 256 格。');render()}
 function prepare(){const target=bank();if(target!==state.bank){state.reset(target);render()}return target}
 async function run(kind,fn){
  if(isBusy()||!connected())return;
  let target;try{target=prepare()}catch(e){status(e.message,true);return}
  const focusEditor=document.activeElement===$('gridValue');cancelled=false;running=true;setBusy(true);sync();status(`${getMode()} · ${kind}執行中…`);
  $('gridProgress').value=0;
  try{
   const result=await fn(getChannel(),target);
   const mismatch=result.status==='readback-mismatch';
   onHistory(`Grid ${kind}`,mismatch?'readback-mismatch':'completed',result);log({event:'GRID RESULT',message:JSON.stringify(result)});
   status(`${getMode()} · ${prefix()} ${kind}完成${result.total?` ${result.completed}/${result.total}`:''}；${mismatch?'讀回不一致，已停止後續寫入':'完成讀回／傳輸檢查'}。${result.bankRestored?'原 Bank 已恢復。':''}`,mismatch);
  }catch(e){
   const partial=e.partialResult||null;
   onHistory(`Grid ${kind}`,e.name==='AbortError'?'cancelled':'error',partial,e.message);
   log({event:'GRID ERROR',message:JSON.stringify({error:e.message,partial})});
   status(`${getMode()} · ${e.message}${partial?`（已完成 ${partial.completed}/${partial.total}）`:''}`,true);
  }finally{running=false;setBusy(false);render();if(connected()){if(focusEditor&&!reserved(selected))$('gridValue').focus();else cells[selected]?.focus()}}
 }
 const options=()=>({shouldCancel:()=>cancelled,onProgress:p=>{
  if('readback' in p)state.acceptWrite(p);else state.acceptRead(p.index,p.value);
  updateCell(p.index);$('gridProgress').max=p.total;$('gridProgress').value=p.completed;
  $('gridLoaded').textContent=`${prefix()} · ${p.completed}/${p.total} · R${hex(p.index)}`;
 }});
 async function readOne(){await run('單格讀取',async(c,b)=>{const r=await c.readRegister(b,selected);state.acceptRead(selected,r.value);return r})}
 async function writeEntries(entries){await run('寫入＋讀回', (c,b)=>c.writeBank(b,entries,options()))}
 async function commitSelected(){if(isBusy()||!connected()||reserved(selected)||invalid||!state.drafts.has(selected))return;pendingHex='';await writeEntries(state.entries().filter(e=>e.index===selected))}
 $('gridReadAll').onclick=()=>run('256 格讀取',async(c,b)=>{
  // Keep intentional drafts, but clear old reads so a failed scan cannot look complete.
  state.values.fill(null);state.issues.clear();cells.forEach((_,i)=>updateCell(i));
  return c.readBank(b,options());
 });
 if($('gridReadOne'))$('gridReadOne').onclick=readOne;
 if($('gridWriteDirty'))$('gridWriteDirty').onclick=()=>writeEntries(state.entries());
 if($('gridWriteOne'))$('gridWriteOne').onclick=()=>writeEntries(state.entries().filter(e=>e.index===selected));
 if($('gridWriteAll'))$('gridWriteAll').onclick=()=>run('整 Bank 寫入', (c,b)=>c.writeWholeBank(b,state.allValues(),options()));
 $('gridCancel').onclick=()=>{cancelled=true;status('正在停止；會先完成目前單筆操作並恢復原 Bank。');sync()};
 $('gridBank').oninput=()=>{try{state.reset(bank());selected=0;$('gridProgress').value=0;status('目標已切換，讀值與草稿已清除。');render()}catch(e){status(e.message,true);sync()}};
 $('gridValue').oninput=()=>{
  try{const value=state.edit(selected,$('gridValue').value);invalid=false;$('gridValue').removeAttribute('aria-invalid');$('gridBinary').textContent=value.toString(2).padStart(8,'0');updateCell(selected);updateBits();status(`${prefix()} ${cellName(selected)} 草稿 ${hex(value)}；按 Enter 寫入。`)}
  catch(e){invalid=true;$('gridValue').setAttribute('aria-invalid','true');status(e.message,true)}
  sync();
 };
 $('gridValue').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();commitSelected()}else if(e.key==='Escape'){state.revert(selected);render();status('已取消此格草稿。')}};
 const table=$('bankGrid'),head=table.createTHead().insertRow();
 const corner=document.createElement('th');corner.textContent='R';head.append(corner);
 for(let col=0;col<16;col++){const th=document.createElement('th');th.scope='col';th.textContent=hex(col);head.append(th)}
 const body=table.createTBody();
 for(let row=0;row<16;row++){
  const tr=body.insertRow(),th=document.createElement('th');th.scope='row';th.textContent=hex(row*16);tr.append(th);
  for(let col=0;col<16;col++){
   const index=row*16+col,b=document.createElement('button');b.type='button';cells.push(b);tr.insertCell().append(b);
   b.onclick=()=>{if(isBusy())return;selected=index;pendingHex='';render();readOne()};
   b.onkeydown=e=>{
    if(isBusy())return;
    if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(e.key)){
     e.preventDefault();const row=Math.floor(index/16)*16;
     selected=e.key==='ArrowLeft'?Math.max(row,index-1):e.key==='ArrowRight'?Math.min(row+15,index+1):e.key==='ArrowUp'?(index>=16?index-16:index):e.key==='ArrowDown'?(index<240?index+16:index):e.key==='Home'?(e.ctrlKey?0:row):(e.ctrlKey?255:row+15);
     pendingHex='';render();cells[selected].focus();
    }
    else if(e.key==='Enter'){e.preventDefault();commitSelected()}
    else if(e.key==='Escape'){e.preventDefault();pendingHex='';state.revert(index);render();status('已取消此格草稿。')}
    else if(/^[0-9a-f]$/i.test(e.key)&&!reserved(index)){e.preventDefault();selected=index;if(pendingHex.length>=2)pendingHex='';pendingHex+=e.key.toUpperCase();$('gridValue').value=pendingHex;$('gridValue').oninput()}
   };
  }
 }
 for(let bit=7;bit>=0;bit--){const b=document.createElement('button');b.type='button';b.textContent=`b${bit}`;b.setAttribute('aria-label',`切換 bit ${bit} 並寫入`);b.onclick=()=>{const v=state.display(selected);if(v===null)return;state.edit(selected,hex(v^(1<<bit)));render();commitSelected()};$('gridBits').append(b)}
 if($('gridExport'))$('gridExport').onclick=()=>{
  const c=getChannel(),report={...state.snapshot(),exportedAt:new Date().toISOString(),mode:getMode(),device:c?{vid:hex(c.device.vendorId,4),pid:hex(c.device.productId,4)}:null,source:SOURCE};
  const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download=`usb-bank-${hex(state.bank)}-${Date.now()}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 };
 render();
 return {sync,reset,snapshot:()=>state.snapshot(),acceptResult:r=>{
  if(r.bank===state.bank&&['read','write-readback'].includes(r.operation)){state.acceptRead(r.index,r.value??r.readback);render()}
 }};
}
