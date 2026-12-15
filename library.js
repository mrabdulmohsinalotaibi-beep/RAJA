(() => {
'use strict';
const $ = id => document.getElementById(id), mediaCore=window.RajaLessons;
const sortSelect=$('localSort');
for(const [value,label] of mediaCore.mediaSortOptions){const o=document.createElement('option');o.value=value;o.textContent=label;sortSelect.append(o)}
sortSelect.value='newest';
const say = (s, bad=false) => { $('localStatus').textContent=s; $('localStatus').style.color=bad?'#9c363d':'#31634d'; };
const fmt = n => n > 1048576 ? (n/1048576).toFixed(1)+' MB' : (n/1024).toFixed(0)+' KB';
const MAX = 400*1048576;
const MEDIA_ACCEPT='audio/*,video/*,.mp3,.m4a,.aac,.wav,.ogg,.opus,.flac,.mp4,.m4v,.mov,.webm';
const MIME_BY_EXT={mp3:'audio/mpeg',m4a:'audio/mp4',aac:'audio/aac',wav:'audio/wav',ogg:'audio/ogg',opus:'audio/ogg',flac:'audio/flac',mp4:'video/mp4',m4v:'video/mp4',mov:'video/quicktime',webm:'video/webm'};
function mediaMime(file){
 const ext=String(file.name||'').trim().split('.').pop().toLowerCase();
 return MIME_BY_EXT[ext]||(/^(audio|video)\//.test(file.type||'')?file.type:'');
}
function importError(error){
 return error?.name==='QuotaExceededError'?'لا توجد مساحة تخزين كافية للموقع على جهازك.':error?.name==='NotReadableError'?'تعذر قراءة الملف. نزّله أولًا في تطبيق الملفات ثم اختره مجددًا.':error?.message||'تعذر حفظ الملف على هذا الجهاز.';
}
let dbOpen, previewURL = '';
async function db(){
  if(!dbOpen) dbOpen=(async()=>{
    const auth=await (window.rajaAuthReady||Promise.resolve({configured:false,user:null}));
    if(auth?.configured && !auth.user?.id && !auth.guestAllowed)throw Error('يرجى تسجيل الدخول أولًا.');
    const name=auth?.user?.id
      ? 'raja-personal-library-'+String(auth.user.id).replace(/[^a-zA-Z0-9_-]/g,'').slice(0,100)
      : 'raja-local-library';
    return new Promise((ok,no)=>{
      const r=indexedDB.open(name,1);
      r.onupgradeneeded=()=>{
        if(!r.result.objectStoreNames.contains('items'))r.result.createObjectStore('items',{keyPath:'id'});
        if(!r.result.objectStoreNames.contains('blobs'))r.result.createObjectStore('blobs',{keyPath:'id'});
      };
      r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);
    });
  })();
  return dbOpen;
}
async function write(item,blob){
  const d=await db();
  await new Promise((ok,no)=>{
    const tx=d.transaction(blob?['items','blobs']:['items'],'readwrite');
    tx.objectStore('items').put(item);
    if(blob) tx.objectStore('blobs').put({id:item.id,blob});
    tx.oncomplete=ok; tx.onerror=()=>no(tx.error); tx.onabort=()=>no(tx.error);
  });
}
async function read(store,id){
  const d=await db();
  return new Promise((ok,no)=>{
    const r=d.transaction(store,'readonly').objectStore(store)[id?'get':'getAll'](...(id?[id]:[]));
    r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);
  });
}
// A file is in this device's library only if its actual media Blob exists here.
// Previously synchronized cloud-only metadata must never appear as playable media.
async function localItems(){
  const [items,keys]=await Promise.all([read('items'),readBlobKeys()]);
  const localIds=new Set(keys);
  return items.filter(item=>!item.deleted&&(item.type!=='file'||localIds.has(item.id)));
}
async function readBlobKeys(){
  const d=await db();
  return new Promise((ok,no)=>{
    const r=d.transaction('blobs','readonly').objectStore('blobs').getAllKeys();
    r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);
  });
}
async function removeLocal(ids){
  if(!Array.isArray(ids))ids=[ids];
  const d=await db();
  await new Promise((ok,no)=>{
    const tx=d.transaction(['items','blobs'],'readwrite');
    for(const id of ids){tx.objectStore('items').delete(id);tx.objectStore('blobs').delete(id);}
    tx.oncomplete=ok;tx.onerror=()=>no(tx.error);
  });
}
const uid=()=>crypto.randomUUID?.()||Date.now()+'-'+Math.random();
async function saveFile(file,fingerprint=null){
  if(!file?.size) throw Error('الملف فارغ');
  if(file.size>MAX) throw Error('حجم الملف يتجاوز 400 ميجابايت؛ احفظه في ملفات جهازك مباشرة.');
  const mime=mediaMime(file);
  const item={id:uid(),type:'file',name:file.name||'media',mime,size:file.size,fingerprint,at:Date.now()};
  // Store a media Blob rather than the file-provider's File wrapper (notably on iOS).
  const blob=new Blob([file],{type:mime||file.type});
  await write(item,blob);
  return item;
}
let importQueue=Promise.resolve();
function serializeImport(fn){const job=importQueue.then(fn);importQueue=job.catch(()=>{});return job}
function duplicateChoice(file,existing,context){
 if(context.decision)return Promise.resolve(context.decision);
 return new Promise(resolve=>{
  const dialog=$('duplicateDialog');$('duplicateDescription').textContent='«'+file.name+'» مطابق بالمحتوى للملف «'+existing.name+'» الموجود في مكتبتك، حتى لو اختلف الاسم.';$('duplicateApplyAll').checked=false;
  const finish=value=>{if($('duplicateApplyAll').checked)context.decision=value;dialog.oncancel=dialog.onclose=null;$('duplicateSkip').onclick=$('duplicateAdd').onclick=null;dialog.close();resolve(value)};
  $('duplicateSkip').onclick=()=>finish('skip');$('duplicateAdd').onclick=()=>finish('add');dialog.oncancel=e=>{e.preventDefault();finish('skip')};dialog.onclose=()=>finish('skip');dialog.showModal();$('duplicateSkip').focus();
 });
}
async function checkedFile(file,context){
 if(!file?.size)throw Error('الملف فارغ');if(file.size>MAX)throw Error('حجم الملف يتجاوز 400 ميجابايت.');
 const fingerprint=await window.rajaFileFingerprint(file,(done,total)=>{const message='فحص محتوى '+file.name+' · '+Math.round(done/total*100)+'٪';context.onProgress?.(message)});
 context.candidates||=await localItems();let duplicate=null;
 for(const item of context.candidates.filter(i=>i.type==='file'&&i.size===file.size)){
  if(!item.fingerprint?.startsWith('raja-content-v1:')){
   const blob=await getBlob(item.id);if(!blob)continue;item.fingerprint=await window.rajaFileFingerprint(blob);try{await write(item)}catch{}
  }
  if(item.fingerprint===fingerprint){duplicate=item;break}
 }
 if(duplicate&&await duplicateChoice(file,duplicate,context)==='skip')return null;
 const item=await saveFile(file,fingerprint);context.candidates.push(item);return item;
}
function importFiles(files,{onProgress}={}){
 return serializeImport(async()=>{
  const items=[],errors=[],context={onProgress};let skipped=0;
  for(const file of files){
   if(!mediaMime(file)){errors.push(file.name+': صيغة الملف غير مدعومة.');continue}
   const message='جارٍ فحص وحفظ '+file.name+' على هذا الجهاز...';say(message);onProgress?.(message);
   try{const item=await checkedFile(file,context);if(item)items.push(item);else skipped++}catch(error){errors.push(file.name+': '+importError(error))}
  }
  const message=(items.length?'تم حفظ '+items.length+' من الملفات داخل مكتبتك المحلية. ':'')+(skipped?'تم تخطي '+skipped+' ملفات مكررة. ':'')+errors.join(' ');
  say(message||'لم يتم اختيار ملفات جديدة.',!!errors.length);await refresh();if(items.length)window.dispatchEvent(new Event('raja-library-change'));
  return {items,errors,skipped,message};
 });
}
async function saveChecked(file){return serializeImport(()=>checkedFile(file,{}))}

function button(label,callback,danger=false){
  const b=document.createElement('button');b.type='button';b.className='lib-btn'+(danger?' danger':'');b.textContent=label;
  b.addEventListener('click',async()=>{b.disabled=true;try{await callback();}catch(e){say(e.message||'تعذرت العملية',true);}finally{b.disabled=false;}});
  return b;
}
async function showItem(item,{inline=false}={}){
  await window.rajaLessonsReady;
  if(window.rajaLessons){await window.rajaLessons.playLibraryItem(item,{inline});return}
  if(item.type==='youtube'){
    window.rajaShowPlayer?.();
    window.rajaOpenYoutube(item.videoId);
    say('تم فتح رابط يوتيوب للمشاهدة فقط؛ لم يُحفظ الفيديو كملف.');
  }else{
    const stored=await read('blobs',item.id);
    if(!stored?.blob)throw Error('لم يتم العثور على الملف المحفوظ.');
    window.rajaShowPlayer?.();
    if(previewURL)URL.revokeObjectURL(previewURL);
    previewURL=URL.createObjectURL(stored.blob);
    window.rajaLoadMedia(previewURL,item.name);
    say('تشغيل الملف مباشرة من مساحة الجهاز الخاصة بهذا المتصفح.');
  }
  $('player').scrollIntoView({behavior:'smooth',block:'center'});
}
const exportDialog=$('libraryExportDialog'), exportShare=$('libraryExportShare');
let exportFile=null;
$('libraryExportClose').onclick=()=>exportDialog.close();
exportDialog.onclose=()=>{if(!exportDialog.open)exportFile=null};
exportShare.onclick=async()=>{
  const file=exportFile;
  if(!file||exportShare.disabled)return;
  exportShare.disabled=true;
  try{
    // Invoke the native sheet in a new tap, after the IndexedDB read has completed.
    await navigator.share({files:[file]});
    if(exportFile===file)$('libraryExportStatus').textContent='تأكد من ظهور النسخة في تطبيق «الملفات» إذا اخترت الحفظ فيه.';
  }catch(error){
    if(error?.name!=='AbortError'&&exportFile===file)$('libraryExportStatus').textContent='تعذر فتح خيارات المشاركة. استخدم «تنزيل نسخة».';
  }finally{exportShare.disabled=false}
};
$('libraryExportDownload').onclick=()=>{
  if(!exportFile)return;
  const u=URL.createObjectURL(exportFile),a=document.createElement('a');
  a.href=u;a.download=exportFile.name;document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(u),60000);
  $('libraryExportStatus').textContent='أُرسلت النسخة للتنزيل. افتح «الملفات» وانقلها من التنزيلات إلى مجلد رَجْع.';
};
async function exportItem(item){
  const stored=await read('blobs',item.id);
  if(!stored?.blob)throw Error('الملف غير محفوظ على هذا الجهاز. أعد إضافته من ملفات جهازك.');
  const name=String(item.name||'media').replace(/[\/\\]/g,'_');
  const file=new File([stored.blob],name,{type:stored.blob.type||item.mime});
  let shareable=false;
  try{shareable=typeof navigator.share==='function'&&navigator.canShare?.({files:[file]})===true}catch{}
  exportFile=file;
  exportShare.hidden=!shareable;
  $('libraryExportName').textContent=file.name;
  $('libraryExportHint').textContent=shareable?'اختر «حفظ في الملفات» ثم «على الـ iPhone». أنشئ مجلد «رَجْع» أول مرة، واختره لحفظ النسخة.':'نزّل النسخة ثم انقلها إلى مجلد «رَجْع» في تطبيق «الملفات».';
  $('libraryExportStatus').textContent='';
  if(!exportDialog.open)exportDialog.showModal();
}
let playlistItems=[];
function choosePlaylist(items){
 if(!Array.isArray(items))items=[items];
 if(!items.length)return;
 const dialog=$('libraryPlaylistDialog'),picker=$('libraryPlaylistSelect');
 playlistItems=items.slice();$('libraryPlaylistItem').textContent=items.length===1?items[0].name:items.length.toLocaleString('ar-SA')+' مقاطع محددة';
 picker.replaceChildren();
 for(const list of window.rajaLessons?.listOptions?.()||[]){const o=document.createElement('option');o.value=list.id;o.textContent=list.name;picker.append(o)}
 const create=document.createElement('option');create.value='new';create.textContent='＋ قائمة جديدة';picker.append(create);
 $('libraryPlaylistName').value='';$('libraryPlaylistStatus').textContent='';picker.onchange();dialog.showModal();
}
$('libraryPlaylistSelect').onchange=()=>{
 const creating=$('libraryPlaylistSelect').value==='new';
 $('libraryPlaylistNameRow').hidden=!creating;$('libraryPlaylistName').required=creating;
};
$('libraryPlaylistCancel').onclick=()=>$('libraryPlaylistDialog').close();
$('libraryPlaylistForm').onsubmit=async e=>{
 e.preventDefault();if(!playlistItems.length)return;
 const items=playlistItems.slice();
 const form=e.currentTarget,submit=form.querySelector('[type=submit]');if(submit.disabled)return;submit.disabled=true;
 try{
  await window.rajaLessonsReady;
  const result=await window.rajaLessons.addLibraryItems(items.map(item=>item.id),{listId:$('libraryPlaylistSelect').value,newName:$('libraryPlaylistName').value});
  $('libraryPlaylistDialog').close();
  if(items.length===1)say(result.added?'أُضيف إلى «'+result.name+'» بدون نسخ الملف.':'المقطع موجود بالفعل في «'+result.name+'».');
  else{say('أُضيف '+result.added.toLocaleString('ar-SA')+' إلى «'+result.name+'» بدون نسخ الملفات.'+(result.skipped?' الموجود مسبقًا: '+result.skipped.toLocaleString('ar-SA')+'.':''));endSelection();}
 }catch(error){$('libraryPlaylistStatus').textContent=error.message||'تعذرت الإضافة.'}
 finally{submit.disabled=false;}
};
let selectionMode=false,visibleItems=[],playbackItems=[],refreshVersion=0,bulkBusy=false;
let pickingRange=false,rangeStart=null;
const selected=new Set(),numbers=new Intl.NumberFormat('ar-SA');
function selectedItems(){return visibleItems.filter(item=>selected.has(item.id))}
function libraryNeighbor(id,step){const i=playbackItems.findIndex(item=>item.id===id);return i<0?null:playbackItems[i+step]||null}
window.rajaLibraryPlayerNavigation={
 can:(id,step)=>Boolean(libraryNeighbor(id,step)),
 play:(id,step)=>{const item=libraryNeighbor(id,step);if(item)void showItem(item,{inline:true}).catch(e=>say(e.message||'تعذّر تشغيل المقطع',true))}
};
function selectionUI(){
 const count=selected.size,all=visibleItems.length>0&&count===visibleItems.length,root=$('localItems');
 root.classList.toggle('library-selecting',selectionMode);
 $('librarySelectionBar').hidden=!visibleItems.length;
 $('librarySelectToggle').textContent=selectionMode?'إلغاء التحديد':'تحديد';
 $('librarySelectToggle').setAttribute('aria-pressed',String(selectionMode));
 $('librarySelectAll').textContent=all?'إلغاء تحديد الكل':'تحديد الكل';
 $('librarySelectAll').title=$('localSearch').value.trim()?'تحديد كل نتائج البحث الظاهرة':'تحديد كل المقاطع الظاهرة';
 $('librarySelectionCount').textContent=selectionMode?numbers.format(count)+' محدد':'';
 const toolbar=$('librarySelectionBar'),range=$('librarySelectRange'),hint=$('libraryRangeHint');
 toolbar.classList.toggle('library-range-open',pickingRange);
 range.textContent=pickingRange?'إلغاء النطاق':'تحديد نطاق';
 range.setAttribute('aria-pressed',String(pickingRange));range.disabled=bulkBusy||visibleItems.length<2;
 hint.hidden=!pickingRange;
 const first=rangeStart===null?null:visibleItems.find(i=>i.id===rangeStart);
 hint.textContent=!pickingRange?'':first?'البداية: '+first.name+' · اختر آخر مقطع في النطاق.':'اختر أول مقطع، ثم اختر آخر مقطع لتحديدهما وما بينهما.';
 $('librarySelectedActions').hidden=!selectionMode||!count||pickingRange;
 for(const id of ['librarySelectToggle','librarySelectAll','libraryBatchAdd','libraryBatchDelete'])$(id).disabled=bulkBusy;
 for(const row of root.querySelectorAll('.lib-item')){
  const key=row.dataset.libraryId,on=selected.has(key),box=row.querySelector('input');row.toggleAttribute('data-selected',on);
  row.toggleAttribute('data-range-anchor',pickingRange&&key===rangeStart);
  box.checked=on;box.hidden=!selectionMode;box.disabled=bulkBusy;
  const play=row.querySelector('[data-file-play]');
  const purpose=pickingRange?(key===rangeStart?'بداية النطاق: ':rangeStart===null?'اختر بداية النطاق: ':'اختر نهاية النطاق: '):selectionMode?'تحديد ':play.dataset.fileAction+' ';
  play.setAttribute('aria-label',purpose+play.title);
  box.setAttribute('aria-label',(pickingRange?purpose:'تحديد ')+play.title);
  if(selectionMode)play.setAttribute('aria-pressed',String(on));else play.removeAttribute('aria-pressed');
 }
}
function cancelRange(){pickingRange=false;rangeStart=null}
function endSelection(){cancelRange();selected.clear();selectionMode=false;selectionUI()}
function toggleItem(id,on){
 if(bulkBusy)return;
 if(pickingRange){
  const end=visibleItems.findIndex(item=>item.id===id);
  if(end<0)return;
  if(rangeStart===null){rangeStart=id;selectionUI();return}
  const start=visibleItems.findIndex(item=>item.id===rangeStart);
  if(start<0){cancelRange();selectionUI();return}
  selected.clear();
  for(let i=Math.min(start,end);i<=Math.max(start,end);i++)selected.add(visibleItems[i].id);
  cancelRange();selectionUI();return;
 }
 if(on)selected.add(id);else selected.delete(id);selectionUI();
}
$('librarySelectRange').onclick=()=>{
 if(pickingRange){cancelRange();selectionUI();return}
 if(visibleItems.length<2)return;
 selectionMode=true;pickingRange=true;rangeStart=null;selectionUI();
};
$('librarySelectToggle').onclick=()=>{if(selectionMode)endSelection();else{selectionMode=true;selectionUI()}};
$('librarySelectAll').onclick=()=>{
 cancelRange();
 if(selected.size===visibleItems.length){selected.clear();selectionUI();return}
 selectionMode=true;for(const item of visibleItems)selected.add(item.id);selectionUI();
};
$('libraryBatchAdd').onclick=()=>choosePlaylist(selectedItems());
async function deleteItems(items){
 if(!items.length||bulkBusy)return;
 const ask=items.length===1?'حذف هذا العنصر من مكتبة هذا الجهاز فقط؟':'حذف '+numbers.format(items.length)+' من العناصر المحددة من مكتبة هذا الجهاز فقط؟';
 if(!confirm(ask+' قد تتأثر المقاطع المرتبطة بقوائم الاستماع.'))return;
 bulkBusy=true;selectionUI();
 try{await removeLocal(items.map(x=>x.id));endSelection();await refresh();window.dispatchEvent(new Event('raja-library-change'));say(items.length===1?'حُذف العنصر من هذا الجهاز فقط.':'حُذفت المقاطع المحددة من هذا الجهاز فقط.');}
 catch(e){say(e.message||'لم يتم الحذف.',true)}
 finally{bulkBusy=false;selectionUI()}
}
$('libraryBatchDelete').onclick=()=>void deleteItems(selectedItems());
const menu=$('libraryItemMenu');
$('libraryMenuClose').onclick=()=>menu.close();
function openOptions(item){
 $('libraryMenuName').textContent=item.name;
 const actions=$('libraryMenuActions');
 const action=(label,cb,danger=false)=>button(label,async()=>{menu.close();await cb()},danger);
 actions.replaceChildren(action(item.type==='youtube'?'مشاهدة':'تشغيل',()=>showItem(item,{inline:true})),action('أضف إلى قائمة',()=>choosePlaylist(item)));
 if(item.type==='file')actions.append(action('حفظ في الملفات',()=>exportItem(item)));
 actions.append(action('حذف',()=>deleteItems([item]),true));
 menu.showModal();
}
menu.addEventListener('click',e=>{if(e.target!==menu)return;const a=menu.getBoundingClientRect();if(e.clientX<a.left||e.clientX>a.right||e.clientY<a.top||e.clientY>a.bottom)menu.close()});
const measuredDurations=new Map(),durationJobs=new Map(),durationQueue=[];
let durationActive=0;
const knownDuration=id=>measuredDurations.get(id)||0;
function measureDurations(ids,stillCurrent=()=>true){
 const pending=[...new Set(ids)].filter(id=>id&&!measuredDurations.has(id));let index=0;
 const next=async()=>{while(stillCurrent()&&index<pending.length)await measureDuration(pending[index++])};
 return Promise.all(Array.from({length:Math.min(3,pending.length)},next));
}
function drainDurationQueue(){
 while(durationActive<3&&durationQueue.length){
  durationActive++;const {id,resolve}=durationQueue.shift();
  readLocalDuration(id).catch(()=>null).then(value=>{measuredDurations.set(id,value);durationJobs.delete(id);resolve(value)})
   .finally(()=>{durationActive--;drainDurationQueue()});
 }
}
function measureDuration(id){
 if(measuredDurations.has(id))return Promise.resolve(measuredDurations.get(id));
 if(durationJobs.has(id))return durationJobs.get(id);
 const work=new Promise(resolve=>durationQueue.push({id,resolve}));
 durationJobs.set(id,work);drainDurationQueue();return work;
}
async function readLocalDuration(id){
 const blob=await getBlob(id);if(!blob)return null;
 const el=document.createElement(blob.type.startsWith('video/')?'video':'audio'),url=URL.createObjectURL(blob);
 el.preload='metadata';
 try{return await new Promise(resolve=>{
  const timeout=setTimeout(()=>finish(null),4000);
  const finish=value=>{clearTimeout(timeout);el.onloadedmetadata=el.onerror=null;resolve(value)};
  el.onloadedmetadata=()=>finish(Number.isFinite(el.duration)&&el.duration>0?el.duration:null);
  el.onerror=()=>finish(null);el.src=url;el.load();
 })}finally{el.removeAttribute('src');el.load();URL.revokeObjectURL(url)}
}
async function refresh(){
  const version=++refreshVersion,items=(await localItems()).sort((a,b)=>b.at-a.at);
  if(version!==refreshVersion)return;
  const query=$('localSearch').value.trim().toLowerCase();
  playbackItems=items.filter(x=>x.name.toLowerCase().includes(query));
  const mode=sortSelect.value,durationMode=mediaCore.durationSort(mode);
  const pending=durationMode?playbackItems.filter(item=>item.type==='file'&&!measuredDurations.has(item.id)).map(item=>item.id):[];
  const filtered=mediaCore.sortMedia(playbackItems,mode,{duration:item=>knownDuration(item.id)});
  const status=$('localSortStatus');
  status.textContent=pending.length?'جارٍ قراءة مدد الملفات على الجهاز…':durationMode&&filtered.some(item=>!knownDuration(item.id))?'المقاطع التي لا تتوفر مدتها تظهر في النهاية.':'';
  status.hidden=!status.textContent;
  if(pending.length)void measureDurations(pending,()=>version===refreshVersion).then(()=>{if(version===refreshVersion)return refresh()}).catch(e=>say(e.message,true));
  if(pickingRange&&(filtered.length!==visibleItems.length||filtered.some((item,i)=>item.id!==visibleItems[i].id)))cancelRange();
  visibleItems=filtered;
  const available=new Set(visibleItems.map(x=>x.id));for(const id of selected)if(!available.has(id))selected.delete(id);
  $('localCount').textContent=items.filter(x=>x.type==='file').length+' ملفات محفوظة • '+items.filter(x=>x.type==='youtube').length+' روابط يوتيوب';
  const root=$('localItems'),frag=document.createDocumentFragment();
  if(!visibleItems.length){const p=document.createElement('p');p.textContent='لا توجد عناصر في المكتبة أو نتائج مطابقة.';p.className='muted';p.setAttribute('role','listitem');frag.append(p);}
  for(const item of visibleItems){
    const row=document.createElement('div');row.className='lib-item';row.dataset.libraryId=item.id;row.setAttribute('role','listitem');
    const box=document.createElement('input');box.type='checkbox';box.className='lib-select-check';box.setAttribute('aria-label','تحديد '+item.name);
    box.onchange=()=>toggleItem(item.id,box.checked);
    const play=button('',async()=>{if(selectionMode)toggleItem(item.id,!selected.has(item.id));else await showItem(item,{inline:true})});
    play.className='lib-play';play.dataset.filePlay='';play.dataset.fileAction=item.type==='youtube'?'مشاهدة':'تشغيل';play.title=item.name;
    const glyph=document.createElement('span');glyph.className='lib-play-mark';glyph.textContent='▶';glyph.setAttribute('aria-hidden','true');
    const name=document.createElement('bdi');name.className='lib-title';name.textContent=item.name;
    const meta=document.createElement('small');const seconds=knownDuration(item.id);
    meta.textContent=item.type==='youtube'?'رابط يوتيوب':durationMode&&seconds?Math.floor(seconds/60)+':'+String(Math.floor(seconds%60)).padStart(2,'0'):fmt(item.size);
    play.append(glyph,name,meta);
    const options=button('⋯',()=>openOptions(item));options.className='lib-btn lib-options';options.setAttribute('aria-label','خيارات '+item.name);options.setAttribute('aria-haspopup','dialog');
    row.append(box,play,options);frag.append(row);
  }
  root.replaceChildren(frag);selectionUI();
  if(navigator.storage?.estimate){
    try{const e=await navigator.storage.estimate();$('localStorageUsage').textContent='المساحة المستخدمة للموقع: '+fmt(e.usage||0)+'؛ السعة المتاحة للمتصفح تختلف حسب الجهاز.';}catch{}
  }
}
let busy=false;
async function saveCurrent(){
  if(busy)return false;
  const report=(m,bad=false)=>{say(m,bad);$('linkSaveStatus').textContent=m};
  const raw=$('url').value.trim();if(!raw){report('ألصق رابط الملف أولًا.',true);return false;}
  busy=true;const control=$('formatKeep');control.disabled=true;
  try{
    const yt=window.rajaYoutubeId(raw);
    if(yt){
      if((await localItems()).some(item=>item.type==='youtube'&&item.videoId===yt)){report('رابط المشاهدة موجود بالفعل في ملفاتي.');return true;}
      await write({id:uid(),type:'youtube',videoId:yt,name:'مقطع يوتيوب '+yt,at:Date.now()});
      report('حفظت رابط يوتيوب للمشاهدة فقط. لا يمكن تنزيل ملف يوتيوب من مشغل التضمين.');
    }else{
      const u=new URL(raw);
      if(!['https:','http:'].includes(u.protocol)||!/\.(mp4|webm|mov|m4v|mp3|m4a|wav|ogg|flac|aac)([?#]|$)/i.test(u.href))throw Error('استخدم رابط ملف صوت أو فيديو مباشر؛ روابط صفحات المواقع ليست ملفات.');
      report('جاري تنزيل الملف المباشر وحفظه في جهازك...');
      const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),120000);
      let r;
      try{r=await fetch(u.href,{mode:'cors',credentials:'omit',signal:ctrl.signal});}finally{clearTimeout(timer);}
      if(!r.ok)throw Error('لم يسمح الخادم بتنزيل الملف: '+r.status);
      if(Number(r.headers.get('content-length')||0)>MAX)throw Error('حجم الملف أكبر من 400 ميجابايت.');
      const mime=r.headers.get('content-type')||'';
      if(/text\/html|application\/json|text\/plain/i.test(mime))throw Error('الاستجابة صفحة وليست ملف وسائط.');
      const blob=await r.blob();
      if(blob.size>MAX)throw Error('حجم الملف أكبر من 400 ميجابايت.');
      let name=decodeURIComponent(u.pathname.split('/').pop()||'media');
      name=name.replace(/[\\/:*?"<>|]/g,'_').slice(0,150);
      const saved=await saveChecked(new File([blob],name,{type:mime}));
      if(!saved){report('تم تخطي الملف المكرر.');return false}
      report('نجح تنزيل الملف وحفظه في المكتبة المحلية. يمكنك تشغيله أو نقله إلى مجلد الملفات.');
    }
    await refresh();window.dispatchEvent(new Event('raja-library-change'));return true;
  }catch(e){
    report(e.name==='QuotaExceededError'?'المساحة المتاحة لا تكفي لهذا الملف.':e.name==='AbortError'?'انتهت مهلة التنزيل.':e instanceof TypeError?'الخادم الخارجي لا يسمح للتطبيق بتنزيل هذا الرابط (CORS أو اتصال).':(e.message||'تعذر الحفظ'),true);return false;
  }finally{busy=false;control.disabled=false;}
}
for(const id of ['localImport','file']){
  $(id).accept=MEDIA_ACCEPT;
  $(id).addEventListener('change',async e=>{
    const picker=e.target;picker.disabled=true;
    try{
      const result=await importFiles([...picker.files]);
      if(id==='file'){
        $('notice').textContent=result.message;
        if(result.items[0])await showItem(result.items[0]);
      }
    }catch(error){say(importError(error),true);if(id==='file')$('notice').textContent=importError(error)}
    finally{picker.disabled=false;if(id==='localImport')picker.value=''}
  });
}
window.rajaSaveCurrentLink=saveCurrent;
$('localSearch').addEventListener('input',()=>refresh().catch(e=>say(e.message,true)));
sortSelect.onchange=()=>{if(pickingRange)cancelRange();void refresh().catch(e=>say(e.message,true))};
$('persistStorage').addEventListener('click',async()=>{
  try{const granted=await navigator.storage?.persist?.();say(granted?'قبل المتصفح طلب الاحتفاظ ببيانات الموقع؛ احتفظ بنسخة احتياطية رغم ذلك.':'لم يضمن المتصفح استمرار حفظ البيانات؛ احفظ نسخة في ملفات جهازك.');}
  catch{say('لم يتمكن المتصفح من تثبيت التخزين.',true);}
});

const LOCAL_YOUTUBE_LIMIT=120*1024*1024;
const progressWrap=$('localDownloadProgressWrap');
const progressBar=$('localDownloadProgress');
const progressLabel=$('localDownloadProgressLabel');
function setProgress(stage, bytes=0, total=0){
  if(!progressWrap||!progressBar||!progressLabel)return;
  progressWrap.hidden=false;
  if(stage==='pending'){
    progressBar.removeAttribute('value');
    progressLabel.textContent='جارٍ تجهيز الملف على الخادم...';
  }else if(stage==='downloading'){
    if(total>0){
      progressBar.value=Math.min(100,Math.round(bytes/total*100));
      progressLabel.textContent=progressBar.value+'٪';
    }else{
      progressBar.removeAttribute('value');
      progressLabel.textContent=fmt(bytes)+' تم استلامها';
    }
  }else if(stage==='done'){
    progressBar.value=100;progressLabel.textContent='تم الحفظ بنجاح';
  }else if(stage==='error'){
    progressBar.value=0;progressLabel.textContent='لم يكتمل حفظ الملف';
  }
}

async function getBlob(id){return (await read('blobs',id))?.blob||null}
window.rajaLibrary={
 items:localItems,rawItems:()=>read('items'),rawBlob:async id=>(await read('blobs',id))?.blob,
 getBlob,importFiles,mediaAccept:MEDIA_ACCEPT,knownDuration,measureDurations,
 async source(id){
  const item=await read('items',id),stored=await read('blobs',id);
  if(!item||item.deleted)throw Error('المقطع غير موجود في مكتبة هذا الجهاز.');
  if(stored?.blob)return {blob:stored.blob,mime:item.mime||stored.blob.type};
  throw Error('المقطع غير محفوظ على هذا الجهاز. أعد استيراده من «ملفاتي».');
 },
 async importGuest(){
  const guest=await new Promise((ok,no)=>{const r=indexedDB.open('raja-local-library',1);r.onupgradeneeded=()=>{for(const store of ['items','blobs'])if(!r.result.objectStoreNames.contains(store))r.result.createObjectStore(store,{keyPath:'id'})};r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});
  const all=store=>new Promise((ok,no)=>{const r=guest.transaction(store).objectStore(store).getAll();r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});
  try{const [items,blobs]=await Promise.all([all('items'),all('blobs')]),existing=new Set((await localItems()).map(x=>x.id)),byId=new Map(blobs.map(x=>[x.id,x.blob]));for(const item of items)if(!existing.has(item.id)&&!item.deleted)await write({...item,cloud:false},byId.get(item.id));await refresh();window.dispatchEvent(new Event('raja-library-change'));return items.length}finally{guest.close()}
 }
};
window.rajaLibrarySaveYouTubeMedia=async function({videoId,kind,format,quality}) {
  if(!/^[A-Za-z0-9_-]{11}$/.test(videoId)||!['mp4','mp3'].includes(format)||!['audio','video'].includes(kind)||!/^\d{2,4}$/.test(String(quality))) {
    say('خيارات الحفظ غير صالحة.',true);
    return false;
  }
  if(format==='mp4'&&kind!=='video'||format==='mp3'&&kind!=='audio')return false;
  const params=new URLSearchParams({id:videoId,kind,format,quality:String(quality)});
  const ctrl=new AbortController();
  const timeout=setTimeout(()=>ctrl.abort(),180000);
  const filename='raja-'+videoId+'.'+format;
  const formatStatus=document.getElementById('formatNotice');
  function announce(msg,bad=false){
    say(msg,bad);
    if(formatStatus){formatStatus.textContent=msg;formatStatus.classList.toggle('format-warning',bad);}
  }
  setProgress('pending');
  announce('جاري تنزيل '+filename+' إلى مكتبتك في هذا الجهاز...');
  try{
    const response=await fetch('/api/download?'+params,{signal:ctrl.signal,cache:'no-store'});
    if(!response.ok){
      const problem=await response.json().catch(()=>null);
      throw Error(problem?.message||'تعذر تنزيل المقطع من YouTube ('+response.status+')');
    }
    const mime=response.headers.get('content-type')||'';
    if(!mime.startsWith(format==='mp3'?'audio/':'video/'))throw Error('المصدر لم يعطِ ملف وسائط صالحًا.');
    const expected=Number(response.headers.get('content-length')||0);
    setProgress('downloading',0,expected);
    if(expected>LOCAL_YOUTUBE_LIMIT)throw Error('ملف كبير جدًا للحفظ الداخلي (الحد 120 ميجابايت). استخدم زر «تنزيل إلى جهازي» لحفظه في تطبيق الملفات.');
    let blob;
    if(response.body?.getReader){
      const reader=response.body.getReader();
      const chunks=[];let received=0;
      while(true){
        const {done,value}=await reader.read();
        if(done)break;
        if(value){
          received+=value.byteLength;
          setProgress('downloading',received,expected);
          if(received>LOCAL_YOUTUBE_LIMIT){
            await reader.cancel();
            throw Error('تجاوز الملف 120 ميجابايت. استخدم التنزيل المباشر إلى تطبيق الملفات.');
          }
          chunks.push(value);
          const progress=expected?' ('+Math.min(99,Math.round(received/expected*100))+'٪)':' ('+fmt(received)+')';
          announce('جاري حفظ '+filename+progress);
        }
      }
      blob=new Blob(chunks,{type:mime});
    }else{
      blob=await response.blob();
      if(blob.size>LOCAL_YOUTUBE_LIMIT)throw Error('الملف أكبر من مساحة الحفظ الداخلي المسموحة.');
    }
    if(!blob.size)throw Error('لم تصل بيانات الفيديو.');
    const saved=await saveChecked(new File([blob],filename,{type:mime}));
    if(!saved){setProgress('done');announce('تم تخطي الملف المكرر؛ نسختك السابقة محفوظة في ملفاتي.');return true}
    await refresh();
    window.dispatchEvent(new Event('raja-library-change'));
    setProgress('done');
    announce('تم تنزيل '+filename+' وحفظه بنجاح داخل «ملفاتي» على هذا الجهاز.');
    return true;
  }catch(err){
    const msg=err.name==='AbortError'?'انتهت مهلة حفظ الملف.':err.name==='QuotaExceededError'?'المساحة المتاحة في هذا الجهاز لا تكفي.':(err.message||'تعذر حفظ الملف.');
    setProgress('error');
    announce(msg,true);return false;
  }finally{clearTimeout(timeout)}
};
if(!window.indexedDB)say('هذا المتصفح لا يدعم مكتبة الملفات المحلية.',true);
else refresh().catch(e=>say('تعذّر فتح المكتبة: '+e.message,true));
})();