import {APP_VERSION,DIAGNOSTICS_VERSION,RELEASE_DATE} from './version.mjs?v=0.26.1124.1';
export function mountAbout(app){
 const $=id=>document.getElementById(id),dialog=$('aboutDialog');
 const known=value=>value&&value!=='Unknown'?String(value):'未提供';
 const supported=value=>value?'支援':'不支援';
 let information={};
 function render(){
  const environment=app.diagnostics.environment,state=app.snapshot(),device=state.device;
  const rows=[['網站版本',`v${APP_VERSION}`],['更新日期',RELEASE_DATE],['作業系統',known(environment.os)],['瀏覽器',known(environment.browser)],['WebHID',supported('hid' in navigator)],['USB 裝置',device?`${device.simulation?'模擬 · ':''}${device.name} · ${device.vid}/${device.pid}`:'尚未連接']];
  $('aboutSummary').replaceChildren(...rows.flatMap(([label,value])=>{const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=label;dd.textContent=value;return [dt,dd]}));
  information={appVersion:APP_VERSION,releaseDate:RELEASE_DATE,diagnosticsVersion:DIAGNOSTICS_VERSION,environment:{...environment,webHidSupported:'hid' in navigator,secureContext:globalThis.isSecureContext??false,mediaDevicesSupported:!!navigator.mediaDevices?.getUserMedia},device:device?{name:device.name,vendorId:device.vid,productId:device.pid,simulation:device.simulation}:null,audio:{output:state.outputName||'系統預設',input:state.inputName||'系統預設'}};
  const details=[['OS 版本（瀏覽器回報）',known(environment.osVersion)],['架構',known(environment.architecture)+(environment.bitness?` · ${environment.bitness} bit`:'')],['Linux 發行版',known(environment.linuxDistribution)],['核心版本',known(environment.kernelVersion)],['韌體版本',known(environment.firmwareVersion)],['板子',known(environment.board)],['語言／時區',[environment.language,environment.timezone].filter(Boolean).join(' · ')||'未提供'],['安全環境',information.environment.secureContext?'是':'否'],['音訊擷取',supported(information.environment.mediaDevicesSupported)],['播放裝置',information.audio.output],['錄音裝置',information.audio.input]];
  if(environment.os!=='Linux')details.splice(2,2);
  $('aboutDetails').replaceChildren(...details.flatMap(([label,value])=>{const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=label;dd.textContent=value;return [dt,dd]}));
  $('aboutUserAgent').textContent=environment.userAgent||navigator.userAgent||'未提供';
 }
 $('aboutOpen').onclick=()=>{render();$('aboutCopyStatus').textContent='';$('aboutCopyText').hidden=true;dialog.showModal()};
 $('aboutClose').onclick=()=>dialog.close();
 $('aboutCopy').onclick=async()=>{render();const value=JSON.stringify(information,null,2);try{await navigator.clipboard.writeText(value);$('aboutCopyStatus').textContent='已複製版本與本機環境資訊。'}catch{const area=$('aboutCopyText');area.value=value;area.hidden=false;area.focus();area.select();$('aboutCopyStatus').textContent='請複製下方已選取的資訊。'}};
 const refresh=()=>{if(dialog.open)render()};app.subscribe(refresh);app.diagnostics.subscribeStatus(refresh);
}
