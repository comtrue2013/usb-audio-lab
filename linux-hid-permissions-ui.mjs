import {linuxHidSetup,PERMISSION_GUIDE_VERSION} from './linux-hid-permissions.mjs?v=0.26.1124.1';
export function createLinuxPermissionGuide({getTarget,onRetry,record=()=>{},document:doc=globalThis.document,clipboard=globalThis.navigator?.clipboard,download}={}){
 const $=id=>doc.getElementById(id);let setup=null,busy=false;
 const emit=(event,detail={})=>record(event,{guideVersion:PERMISSION_GUIDE_VERSION,...detail});
 function show(device,failed=false){
  try{setup=linuxHidSetup(device?.vendorId,device?.productId);$('permissionTarget').textContent=`${device?.productName||'USB HID'} · ${setup.vid.toUpperCase()}:${setup.pid.toUpperCase()}`;$('permissionCommands').value=setup.commands;$('permissionScriptHint').textContent=`下載後，在檔案所在目錄執行：bash ${setup.filename}`;$('permissionResult').textContent='';$('permissionReason').textContent=failed?'開啟 HID 失敗。Linux 系統權限或瀏覽器沙箱可能阻擋存取；可先按以下步驟設定。':'在接著裝置的 Linux 電腦操作；適用 systemd／udev 的本機桌面環境。';$('permissionGuide').hidden=false;emit('linux-permission-guide-shown',{vendorId:device.vendorId,productId:device.productId,reason:failed?'open-failed':'manual'});return true}catch(error){$('connection').textContent=error.message;return false}
 }
 $('permissionHelp').onclick=()=>{if(busy)return;try{show(getTarget())}catch(error){$('connection').textContent=error.message}};
 $('permissionClose').onclick=()=>{$('permissionGuide').hidden=true};
 $('permissionCopy').onclick=async()=>{if(!setup)return;try{await clipboard.writeText(setup.commands);$('permissionResult').textContent='已複製。請在接裝置的 Linux 終端機貼上執行；sudo 密碼只輸入在終端機。';emit('linux-permission-command-copied',{vid:setup.vid,pid:setup.pid})}catch{const details=$('permissionCommands').closest('details');if(details)details.open=true;$('permissionCommands').focus();$('permissionCommands').select();$('permissionResult').textContent='請複製已選取的指令，再到 Linux 終端機貼上。'}};
 $('permissionDownload').onclick=()=>{if(!setup)return;download(setup.filename,setup.script,'text/x-shellscript');$('permissionResult').textContent=`已下載 ${setup.filename}，請在 Linux 終端機執行。`;emit('linux-permission-script-downloaded',{vid:setup.vid,pid:setup.pid})};
 $('permissionRetry').onclick=()=>{if(!busy){emit('linux-permission-retry');onRetry()}};
 return {show,hide(){setup=null;$('permissionGuide').hidden=true},setBusy(value){busy=value;for(const id of ['permissionHelp','permissionRetry'])$(id).disabled=busy}};
}
