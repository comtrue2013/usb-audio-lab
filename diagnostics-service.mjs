import {DiagnosticsRecorder,collectEnvironment,describeDevice} from './diagnostics-core.mjs?v=0.26.1124.1';
import {APP_VERSION} from './version.mjs?v=0.26.1124.1';
const manual={},listeners=new Set();let status={state:'pending'};
try{const saved=JSON.parse(localStorage.getItem('usb-lab-diagnostic-environment-v1')||'{}');for(const key of ['linuxDistribution','kernelVersion','firmwareVersion','board'])manual[key]=typeof saved[key]==='string'?saved[key].slice(0,200):''}catch{}
export const diagnostics=new DiagnosticsRecorder({localOnly:true,environment:{appVersion:APP_VERSION,...manual},onStatus:next=>{status=next;for(const listener of listeners)try{listener(next)}catch(error){console.error(error)}}});
diagnostics.subscribeStatus=listener=>{listeners.add(listener);listener({...status,recorder:diagnostics});return()=>listeners.delete(listener)};
diagnostics.record('page-start',{visibility:document.visibilityState,online:navigator.onLine});
collectEnvironment().then(env=>{diagnostics.updateEnvironment({...env,...manual});void diagnostics.flush()}).catch(error=>{diagnostics.record('environment-error',{error},'error')});
for(const name of ['online','offline'])window.addEventListener(name,()=>{diagnostics.record(`network-${name}`);if(name==='online')void diagnostics.flush()});
document.addEventListener('visibilitychange',()=>{diagnostics.record('visibility-change',{state:document.visibilityState});if(document.visibilityState==='hidden')diagnostics.remember();else void diagnostics.flush()});
window.addEventListener('error',event=>{diagnostics.record('javascript-error',{message:event.message,file:event.filename?.split('/').pop(),line:event.lineno,error:event.error},'error');void diagnostics.flush()});
window.addEventListener('unhandledrejection',event=>{diagnostics.record('unhandled-rejection',{error:event.reason},'error');void diagnostics.flush()});
window.addEventListener('pagehide',()=>{diagnostics.record('pagehide');diagnostics.remember()});
setInterval(()=>{if(diagnostics.savedRevision<diagnostics.revision||diagnostics.sessions().some(x=>x.pending))void diagnostics.flush()},5000);
export {describeDevice};
