(()=>{
'use strict';
const $=id=>document.getElementById('rajaDbx'+id), ui=document.getElementById('rajaDropbox'), core=window.RajaDropboxCore;
if(!ui||!core||!crypto?.subtle)return;
const callback=location.origin+'/auth/dropbox/callback', pkce='raja-dropbox-pkce-v1', deviceKey='raja-dropbox-backup-device-v1';
const scopes='files.metadata.read files.content.read files.content.write';
const fragment='#raja-dropbox=';
let appKey='',auth=null,key=null,busy=false,lastSignature='',timer=0,independent=null,generation=0;
const say=s=>{$('Status').textContent=s};
let returned=location.hash.startsWith(fragment)?location.hash.slice(fragment.length):null;
if(returned!==null)history.replaceState(history.state,'',location.pathname);
function linked(){return auth&&Date.now()<auth.expires-10000}
function paint(){
 const active=Boolean(linked());$('Link').hidden=active;$('Link').disabled=!appKey||busy;
 $('Controls').hidden=!active;
 $('Unlock').disabled=busy;$('Unlink').disabled=busy;
 $('Auto').disabled=busy||!key;$('Save').disabled=busy||!key;$('Restore').disabled=busy||!key;
}
function stop(){
 generation++;window.clearTimeout(timer);window.clearInterval(independent);independent=null;auth=null;key=null;$('Auto').checked=false;$('Pass').value='';lastSignature='';paint();
}
const safeAction=task=>async()=>{
 if(busy)return;busy=true;paint();
 try{await task()}catch(e){say(e?.message||'تعذّرت العملية.')}finally{busy=false;paint()}
};
function openSettings(){document.querySelector('[data-tab-button="settings"]')?.click()}
async function tokenExchange(body,epoch){
 let r;try{r=await fetch('https://api.dropboxapi.com/oauth2/token',{method:'POST',body:new URLSearchParams(body),credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(15000)})}catch{throw Error('تعذّر الاتصال بـ Dropbox. أعد الربط.')}
 if(generation!==epoch)throw Error('أُلغيت الجلسة.');
 const t=await r.json().catch(()=>null);
 if(!r.ok||!t||typeof t.access_token!=='string'||!t.access_token||!/^dbid:[a-z0-9_-]{5,128}$/i.test(t.account_id||'')||!Number.isFinite(t.expires_in)||t.expires_in<60||!scopes.split(' ').every(x=>String(t.scope||'').split(/\s+/).includes(x)))throw Error('لم يمنح Dropbox صلاحيات الحفظ والاستعادة المطلوبة. أعد الربط.');
 auth={access:t.access_token,account:t.account_id,expires:Date.now()+Math.min(t.expires_in,14400)*1000};
}
async function finish(){
 let p,pending;
 try{p=new URLSearchParams(decodeURIComponent(returned));pending=JSON.parse(sessionStorage.getItem(pkce)||'null');sessionStorage.removeItem(pkce)}catch{throw Error('تعذّرت قراءة جلسة الربط. أعد الربط.')}
 if(p.has('error')||!p.get('code'))throw Error('لم يكتمل ربط Dropbox.');
 if(!core.stateOK(p.get('state'),pending,Date.now()))throw Error('انتهت جلسة الربط أو تغيّرت. أعد المحاولة من نفس الصفحة.');
 await tokenExchange({grant_type:'authorization_code',code:p.get('code'),client_id:appKey,redirect_uri:callback,code_verifier:pending.verifier},generation);
 say('تم الربط لهذه الجلسة. أدخل عبارة الاستعادة لفتح النسخ.');
}
$('Link').onclick=safeAction(async()=>{
 const state=core.random(),verifier=core.random();
 sessionStorage.setItem(pkce,JSON.stringify({state,verifier,at:Date.now()}));
 const url=new URL('https://www.dropbox.com/oauth2/authorize');
 url.search=new URLSearchParams({client_id:appKey,response_type:'code',redirect_uri:callback,state,scope:scopes,code_challenge:await core.digest(verifier),code_challenge_method:'S256'});
 location.assign(url);
});
async function api(path,body,{content=false,bytes,notFound=false}={}){
 if(!linked()){stop();throw Error('انتهت جلسة Dropbox. أعد الربط.')}
 const authAt=auth,epoch=generation;
 const host=content?'https://content.dropboxapi.com':'https://api.dropboxapi.com';
 const headers={Authorization:'Bearer '+authAt.access};
 if(content)headers['Dropbox-API-Arg']=JSON.stringify(body);
 else headers['Content-Type']='application/json';
 if(bytes!==undefined)headers['Content-Type']='application/octet-stream';
 const r=await fetch(host+'/2/files/'+path,{method:'POST',headers,body:content?bytes:JSON.stringify(body),credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(30000)});
 if(generation!==epoch||authAt!==auth)throw Error('أُلغيت الجلسة.');
 if(r.status===401){stop();throw Error('انتهت جلسة Dropbox. أعد الربط.')}
 if(r.status===409&&notFound){
  const detail=await r.json().catch(()=>null);
  if(detail?.error?.['.tag']==='path'&&detail?.error?.path?.['.tag']==='not_found')return null;
  throw Error('تعذّر التحقق من حالة النسخة في Dropbox.');
 }
 if(!r.ok)throw Error(r.status===409?'تغيّرت النسخة في Dropbox. أعد المحاولة دون استبدالها.':'تعذّر إكمال العملية في Dropbox.');
 return content&&path==='download'?r:r.json();
}
async function readDownload(rev){
 const response=await api('download',{path:'rev:'+rev},{content:true});
 const reader=response.body?.getReader();if(!reader)throw Error('تعذر قراءة النسخة.');
 const dec=new TextDecoder(),max=core.LIMIT*1.34+4096;
 let size=0,output='';
 try{while(true){const r=await reader.read();if(r.done)break;size+=r.value.byteLength;if(size>max)throw Error('النسخة أكبر من الحد المدعوم.');output+=dec.decode(r.value,{stream:true});}return output+dec.decode()}
 finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
}
function path(){
 let id=localStorage.getItem(deviceKey);
 if(!id||!/^[0-9a-f]{32}$/.test(id)){
  id=Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,'0')).join('');
  localStorage.setItem(deviceKey,id);
 }
 return core.filename(id);
}
async function latest(){
 let page=await api('list_folder',{path:'',recursive:false,limit:100}),found=[],steps=0;
 while(page){
  if(!Array.isArray(page.entries))throw Error('تعذر قراءة قائمة النسخ.');
  found.push(...page.entries.filter(core.fileEntry));if(!page.has_more)break;
  if(++steps>=10||typeof page.cursor!=='string')throw Error('تعذر إكمال استعراض النسخ.');
  page=await api('list_folder/continue',{cursor:page.cursor});
 }
 return found.sort((a,b)=>(Date.parse(b.server_modified)||0)-(Date.parse(a.server_modified)||0))[0];
}
$('Unlock').onclick=safeAction(async()=>{
 if(!linked()){stop();throw Error('أعد ربط Dropbox.')}
 const phrase=$('Pass').value;$('Pass').value='';
 const candidate=await core.importer(phrase), remote=await latest();
 if(remote)await core.open(await readDownload(remote.rev),candidate,auth.account);
 else if(!confirm('لا توجد نسخة سابقة في Dropbox. اكتب عبارة الاستعادة في مكان آمن؛ لا يمكن استرجاعها إذا نسيتها. هل تعتمد العبارة الآن؟'))return;
 key=candidate;say('النسخ مفتوحة لهذه الجلسة. الحفظ التلقائي لا يبدأ قبل تفعيله.');
});
async function save(manual){
 if(!key||!linked())throw Error('اربط Dropbox وافتح النسخ أولًا.');
 if(!window.rajaLessons?.backupListening)throw Error('القوائم غير جاهزة.');
 const currentKey=key,account=auth.account,epoch=generation;
 const pack=await window.rajaLessons.backupListening(), signature=await core.digest(JSON.stringify(pack));
 if(lastSignature===signature){if(manual)say('ما فيه تغييرات جديدة للحفظ.');return;}
 const name=path(),previous=await api('get_metadata',{path:name},{notFound:true});
 if(previous){if(!core.fileEntry(previous)||previous.path_lower!==name)throw Error('تعذّر التحقق من النسخة السابقة.');
  await core.open(await readDownload(previous.rev),currentKey,account);
 }
 const bytes=await core.seal(pack,currentKey,account);
 if(epoch!==generation||currentKey!==key)throw Error('أُلغيت الجلسة.');
 const meta=await api('upload',{path:name,mode:previous?{'.tag':'update',update:previous.rev}:'add',autorename:false,strict_conflict:true,mute:true},{content:true,bytes});
 if(!core.fileEntry(meta)||meta.path_lower!==name||meta.content_hash!==await core.contentHash(bytes))throw Error('Dropbox لم يؤكد حفظ النسخة بشكل صحيح.');
 lastSignature=signature;say('حُفظت نسخة مشفّرة في Dropbox. لم تُرفع أي وسائط.');
}
$('Save').onclick=safeAction(()=>save(true));
$('Restore').onclick=safeAction(async()=>{
 const remote=await latest();if(!remote)throw Error('لا توجد نسخة محفوظة.');
 const data=await core.open(await readDownload(remote.rev),key,auth.account);
 say(await window.rajaLessons.restoreListening(data));
});
$('Unlink').onclick=safeAction(async()=>{
 if(!linked()){stop();return;}
 const t=auth.access;
 try{const r=await fetch('https://api.dropboxapi.com/2/auth/token/revoke',{method:'POST',headers:{Authorization:'Bearer '+t},credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error()}
 catch{say('أُغلقت الجلسة محليًا. إذا أردت إلغاء تفويض رَجْع نهائيًا فافصله من إعدادات Dropbox.');stop();return;}
 stop();say('انفصل Dropbox. لم تتغير أعمالك ولا ملفات النسخ.');
});
const auto=safeAction(()=>save(false));
function schedule(){if(!$('Auto').checked||!linked()||!key||busy||document.hidden||!navigator.onLine)return;clearTimeout(timer);timer=setTimeout(async()=>{if($('Auto').checked&&linked()&&key&&!document.hidden&&navigator.onLine)await auto()},12000)}
$('Auto').onchange=()=>{
 window.clearInterval(independent);independent=null;window.clearTimeout(timer);
 if($('Auto').checked&&key&&linked()){independent=setInterval(schedule,90000);schedule();say('الحفظ التلقائي نشط لهذه الجلسة.')}
 else say('الحفظ التلقائي متوقف.');
};
window.addEventListener('raja-lessons-change',schedule);
window.addEventListener('online',schedule);
document.addEventListener('visibilitychange',()=>{if(!document.hidden){if(auth&&!linked()){stop();say('انتهت جلسة Dropbox. أعد الربط.')}else schedule()}});
void (async()=>{
 try{
  const r=await fetch('/api/dropbox-config',{cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(7000)});
  const cfg=await r.json();
  if(!r.ok||!/^[A-Za-z0-9]{8,64}$/.test(cfg.key||''))return;
  appKey=cfg.key;ui.hidden=false;paint();
  if(returned!==null){openSettings();await safeAction(finish)();}
 }catch{/* no configuration is a supported, entirely-local mode */}
 finally{returned=null;}
})();
})();
