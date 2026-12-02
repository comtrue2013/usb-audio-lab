import {APP_VERSION,DIAGNOSTICS_VERSION,RELEASE_DATE} from './version.mjs?v=0.26.1124.1';
export const MAX_EVENTS=1000;
export function describeDevice(device){
 if(!device)return null;
 const collection=c=>({usagePage:c.usagePage,usage:c.usage,featureReports:(c.featureReports||[]).map(r=>({reportId:r.reportId,items:(r.items||[]).map(i=>({reportSize:i.reportSize,reportCount:i.reportCount}))})),children:(c.children||[]).map(collection)});
 return {productName:device.productName,vendorId:device.vendorId,productId:device.productId,opened:device.opened,collections:(device.collections||[]).map(collection)};
}
export async function collectEnvironment(nav=globalThis.navigator){
 const ua=nav?.userAgent||'',match=ua.match(/(Edg|Chrome|Chromium|Firefox)\/([\d.]+)/);
 const environment={appVersion:APP_VERSION,diagnosticsVersion:DIAGNOSTICS_VERSION,releaseDate:RELEASE_DATE,userAgent:ua,os:nav?.userAgentData?.platform||(/Windows/.test(ua)?'Windows':/Android/.test(ua)?'Android':/Linux/.test(ua)?'Linux':/Macintosh/.test(ua)?'macOS':/iPad|iPhone/.test(ua)?'iOS':'Unknown'),browser:match?`${match[1]} ${match[2]}`:'Unknown',platform:nav?.platform||'Unknown',language:nav?.language,timezone:Intl.DateTimeFormat().resolvedOptions().timeZone,webHidSupported:!!nav?.hid,secureContext:globalThis.isSecureContext??false,osVersion:'Unknown',architecture:'Unknown',linuxDistribution:'',kernelVersion:'',firmwareVersion:'',board:'',notes:''};
 try{if(nav?.userAgentData?.getHighEntropyValues){const hints=await nav.userAgentData.getHighEntropyValues(['platformVersion','architecture','bitness','fullVersionList']);environment.osVersion=hints.platformVersion||'Unknown';environment.architecture=hints.architecture||'Unknown';environment.bitness=hints.bitness;environment.browserVersions=hints.fullVersionList;const browser=hints.fullVersionList?.find(x=>/Google Chrome|Microsoft Edge|Chromium/.test(x.brand));if(browser)environment.browser=`${browser.brand} ${browser.version}`}}catch{environment.clientHintsUnavailable=true}
 return environment;
}
export class DiagnosticsRecorder{
 constructor({environment={},fetcher=globalThis.fetch?.bind(globalThis),storage=globalThis.localStorage,onStatus=()=>{},now=()=>new Date().toISOString(),localOnly=false}={}){
  this.localOnly=localOnly;
  this.fetcher=fetcher;this.storage=storage;this.onStatus=onStatus;this.now=now;this.startedAt=now();this.sessionId=crypto.randomUUID();this.token=[...crypto.getRandomValues(new Uint8Array(32))].map(x=>x.toString(16).padStart(2,'0')).join('');this.environment=environment;this.events=[];this.incidents=[];this.sequence=0;this.revision=0;this.savedRevision=0;this.droppedEvents=0;this.enabled=true;this.rawPackets=false;this.inflight=null;this.storageKey='usb-lab-diagnostic-sessions-v1';this.localStorageError=false;
 }
 safe(value,depth=0){if(depth>8)return '[depth limited]';if(value instanceof Error)return {name:value.name,message:value.message.slice(0,1500)};if(typeof value==='string')return value.slice(0,2000);if(Array.isArray(value))return value.slice(0,1025).map(x=>this.safe(x,depth+1));if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).slice(0,40).filter(([k])=>!['token','authorization','firmwareBytes','audioData'].includes(k)).map(([k,v])=>[k,this.safe(v,depth+1)]));return value}
 record(event,detail={},level='info'){
  const item={seq:++this.sequence,time:this.now(),elapsedMs:Math.round(performance.now()),event,level,detail:this.safe(detail)};this.events.push(item);this.revision++;
  if(this.events.length>MAX_EVENTS){this.events.splice(64,1);this.droppedEvents++}
  if(level==='error'||event==='hid-disconnect'){this.incidents.push(item);if(this.incidents.length>64)this.incidents.shift()}
  return item;
 }
 packet(item){const detail={direction:item.direction,reportId:item.reportId,byteLength:item.bytes?.length,webHidPayloadBytes:item.webHidPayloadBytes};if(item.direction==='TX'&&item.bytes){detail.commandType=item.bytes[3];detail.command=item.bytes.slice(8,8+item.bytes[4])}if(this.rawPackets)detail.bytes=item.bytes;this.record('hid-packet',detail)}
 updateEnvironment(values){Object.assign(this.environment,values);this.record('environment-updated',values)}
 snapshot(){return {format:'usb-lab-diagnostics-v1',sessionId:this.sessionId,revision:this.revision,startedAt:this.startedAt,updatedAt:this.now(),environment:this.environment,rawPackets:this.rawPackets,eventCount:this.sequence,droppedEvents:this.droppedEvents,retention:'First 64 and latest 936 events; latest 64 incidents separately retained',events:this.events,incidents:this.incidents}}
 sessions(){try{const data=JSON.parse(this.storage?.getItem(this.storageKey)||'[]');return Array.isArray(data)?data:[]}catch{return []}}
 remember(){if(this.deleted)return false;try{let entries=this.sessions().filter(x=>x.id!==this.sessionId);entries.unshift({id:this.sessionId,token:this.token,startedAt:this.startedAt,environment:this.environment,lastSavedAt:this.lastSavedAt||null,savedRevision:this.savedRevision,pending:this.savedRevision<this.revision?this.snapshot():null});
   // Pending snapshots survive reloads. Saved cloud sessions need only a local access key.
   const pending=entries.filter(x=>x.pending);if(pending.length>3){this.localStorageError=true;entries=entries.slice(0,20);for(const entry of entries)if(entry.pending&&!pending.slice(0,3).includes(entry))delete entry.pending}else entries=entries.slice(0,20);
   this.storage?.setItem(this.storageKey,JSON.stringify(entries));return true;
  }catch{this.localStorageError=true;return false}}
 async upload(id,token,snapshot){const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);try{const response=await this.fetcher(`/api/diagnostics-upload/${id}`,{method:'PUT',headers:{'Content-Type':'application/json','Authorization':`Bearer ${token}`},body:JSON.stringify(snapshot),signal:controller.signal});const data=await response.json();if(!response.ok||!data.saved||data.revision<snapshot.revision)throw Object.assign(Error(data.error||`HTTP ${response.status}`),{code:data.code});return data}finally{clearTimeout(timer)}}
 forget(id){try{this.storage?.setItem(this.storageKey,JSON.stringify(this.sessions().filter(x=>x.id!==id)))}catch{this.localStorageError=true}}
 async flush(){
  if(!this.enabled)return false;if(this.inflight)return this.inflight;
  this.inflight=this.save().finally(()=>{this.inflight=null});return this.inflight;
 }
 async save(){
  if(this.localOnly){const saved=this.remember();this.onStatus({state:saved?'local':'error',error:saved?undefined:'無法儲存本機診斷紀錄，請立即下載。',recorder:this});return saved}
  this.remember();this.onStatus({state:'saving',recorder:this});
  try{
   for(const entry of this.sessions().filter(x=>x.id!==this.sessionId&&x.pending)){
    let result;try{result=await this.upload(entry.id,entry.token,entry.pending)}catch(error){if(error.code==='record_deleted'){this.forget(entry.id);continue}throw error}const entries=this.sessions(),stored=entries.find(x=>x.id===entry.id);if(stored){stored.pending=null;stored.savedRevision=result.revision;stored.lastSavedAt=result.receivedAt;try{this.storage?.setItem(this.storageKey,JSON.stringify(entries))}catch{this.localStorageError=true}}
   }
   if(this.savedRevision<this.revision){const result=await this.upload(this.sessionId,this.token,this.snapshot());this.savedRevision=result.revision;this.lastSavedAt=result.receivedAt;this.remember()}
   this.onStatus({state:this.savedRevision<this.revision?'pending':'saved',recorder:this});return true;
  }catch(error){if(error.code==='record_deleted'){this.deleted=true;this.enabled=false;this.forget(this.sessionId)}this.onStatus({state:this.deleted?'deleted':'error',error:error.message,recorder:this});return false}
 }
 async readKey(){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(this.token)))].map(x=>x.toString(16).padStart(2,'0')).join('')}
 async shareLink(base=globalThis.location?.origin){return `${base}/diagnostics.html#${this.sessionId}.${await this.readKey()}`}
}
