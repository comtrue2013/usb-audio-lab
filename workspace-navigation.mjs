// Manual-activation tabs: arrow keys move focus; Enter/Space uses native button activation.
export function wireTabKeyboard(document){
 const tabs=[...document.querySelectorAll('[data-tab]')];
 for(const tab of tabs)tab.addEventListener('keydown',event=>{
  if(event.altKey||event.ctrlKey||event.metaKey||!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
  const enabled=tabs.filter(button=>!button.disabled),index=enabled.indexOf(tab);if(index<0)return;
  event.preventDefault();const next=event.key==='Home'?0:event.key==='End'?enabled.length-1:(index+(event.key==='ArrowRight'?1:-1)+enabled.length)%enabled.length;
  for(const button of tabs)button.tabIndex=button===enabled[next]?0:-1;enabled[next].focus();
 });
}
export function activateWorkspaceTab(document,target){
 for(const id of ['firmware','audio','records']){
  const frame=document.getElementById(id),active=id===target;
  document.getElementById('pane-'+id).hidden=!active;frame.hidden=!active;
  // Load each pane only when first requested, then retain it and its state.
  if(active&&!frame.getAttribute('src'))frame.setAttribute('src',frame.dataset.src);
 }
 document.getElementById('audioDevices').hidden=target!=='audio';
 for(const button of document.querySelectorAll('[data-tab]')){const active=button.dataset.tab===target;button.setAttribute('aria-selected',String(active));button.setAttribute('aria-current',active?'page':'false');button.tabIndex=active?0:-1}
}
