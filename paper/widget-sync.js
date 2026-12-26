import {widgetSnapshot} from './domain/widget.js?v=widget3';
import {all} from './domain/workspace.js';

// Keep financial data in IndexedDB. Only the pending revision and original
// event time survive a reload, so an offline retry cannot look like a new edit.
export function createWidgetSync({state,connection,request,storage,notify}) {
  const key='starledger-widget-pending-v1';
  let pending, running=false, timer, retry=2000, message='';
  function status(text){message=text;notify?.(text)}
  function save(value){
    pending=value;
    try {
      if(value)storage.setItem(key,JSON.stringify(value));
      else storage.removeItem(key);
    } catch {}
  }
  function schedule(delay){
    clearTimeout(timer);
    if(pending&&!running)timer=setTimeout(flush,delay);
  }
  function changed(){
    const scope=connection(), s=state();
    if(!scope||!s)return;
    save({scope,revision:s.revision,time:Date.now()});
    retry=2000;
    status('摘要等待同步');
    schedule(250);
  }
  function resume(){
    const scope=connection(),s=state();
    if(!scope||!s)return;
    try {
      const saved=JSON.parse(storage.getItem(key));
      if(saved?.scope===scope&&saved.revision===s.revision&&Number.isFinite(saved.time)){
        pending=saved;
        schedule(0);
      }
    } catch {}
  }
  function reset(){
    clearTimeout(timer);
    save(null);
    status('');
  }
  async function flush(){
    clearTimeout(timer);
    const job=pending,s=state();
    if(!job||running||job.scope!==connection()||job.revision!==s?.revision)return;
    running=true;
    try {
      const body=JSON.stringify(widgetSnapshot(all(s),s.prefs.mainName,new Date(job.time)));
      const bytes=new TextEncoder().encode(body).length;
      if(bytes>96*1024){save(null);status('摘要超过 96 KiB，请使用完整备份');return}
      const response=await request('/widget-live',{method:'PUT',headers:{'Content-Type':'application/json'},body,keepalive:bytes<60000});
      if(response.status!==204)throw Error('摘要未确认');
      if(job===pending){
        let saved;
        try{saved=JSON.parse(storage.getItem(key))}catch{}
        if(saved&&(saved.scope!==job.scope||saved.revision!==job.revision||saved.time!==job.time))pending=null;
        else save(null);
        status('摘要已同步 · '+new Date(job.time).toLocaleString('zh-CN'));
      }
    } catch(e) {
      if(job===pending){
        if(e.status===409){save(null);status('云端已有更新的摘要，已跳过旧版本')}
        else {status('摘要待重试 · '+e.message);retry=Math.min(retry*2,300000)}
      }
    } finally {
      running=false;
      if(pending)schedule(job===pending?retry:250);
    }
  }
  return {changed,resume,reset,flush,status:()=>message};
}
