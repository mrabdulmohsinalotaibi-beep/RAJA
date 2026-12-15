/* Keep the previous library on this browser, without a sign-in flow. */
(() => {
'use strict';
const key='raja-device-library-v1';
const valid=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(id)&&id!=='local';
const historyPrefix='raja-download-requests-v1';
let suffix='local';
function scope(id){
 return Object.freeze({
  database:id==='local'?'raja-local-library':'raja-personal-library-'+id,
  lessons:'raja-lessons-v1-'+id,
  organizer:'raja-organizer-'+id,
  history:id==='local'?historyPrefix:historyPrefix+'-'+id
 });
}
window.rajaDeviceLibrary=()=>scope(suffix);
window.rajaDeviceLibraryReady=(async()=>{
 let legacyKeys=[],names=[];
 try{
  const saved=localStorage.getItem(key);
  if(valid(saved)){suffix=saved;return scope(suffix)}
  const prefixes=['raja-lessons-v1-','raja-organizer-',historyPrefix+'-'];
  legacyKeys=Object.keys(localStorage).filter(k=>prefixes.some(p=>k.startsWith(p)&&valid(k.slice(p.length))&&k.slice(p.length)!=='locked'));
 }catch{return scope(suffix)}
 const ctrl=new AbortController();
 const timeout=setTimeout(()=>ctrl.abort(),1600);
 try{
  if(!legacyKeys.length&&indexedDB.databases){
   // Never open or read another library to discover its name.
   const dbs=await Promise.race([indexedDB.databases(),new Promise(resolve=>ctrl.signal.addEventListener('abort',()=>resolve([]),{once:true}))]);
   names=dbs.map(x=>x.name);
  }
  if(!legacyKeys.length&&!names.some(n=>n?.startsWith('raja-personal-library-')))return scope(suffix);
  // Only an already valid session can claim its matching existing local library.
  const response=await fetch('/api/auth/me',{cache:'no-store',credentials:'same-origin',signal:ctrl.signal});
  if(response.ok){
   const data=await response.json(),id=data.user?.id;
   if(valid(id)){
    const candidate=scope(id);
    if(legacyKeys.some(k=>k===candidate.lessons||k===candidate.organizer||k===candidate.history)||names.includes(candidate.database)){
     try{localStorage.setItem(key,id)}catch{}
     suffix=id;
    }
   }
  }
 }catch{}finally{clearTimeout(timeout)}
 return scope(suffix);
})();
})();
