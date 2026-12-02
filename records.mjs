import {workspace,download} from './shared-client.mjs?v=0.26.1124.1';

const app=await workspace();
const $=id=>document.getElementById(id);

function render(){
  const runs=app.runs();
  $('recordCount').textContent=runs.length?`已儲存 ${runs.length} 筆本機結果。`:'尚無本機測試結果。';
  $('exportRuns').disabled=!runs.length;
  $('runs').replaceChildren(...runs.map(run=>{
    const row=document.createElement('tr');
    for(const value of [new Date(run.time).toLocaleString(),run.kind,run.status,run.summary]){
      const cell=document.createElement('td');
      cell.textContent=String(value??'');
      row.append(cell);
    }
    return row;
  }));
}

$('exportRuns').onclick=()=>download(`usb-lab-results-${Date.now()}.json`,JSON.stringify(app.runs(),null,2));
$('exportDiagnostics').onclick=()=>download(`usb-lab-diagnostics-${Date.now()}.json`,JSON.stringify(app.diagnostics.snapshot(),null,2));
app.subscribe(render);
window.addEventListener('storage',render);
