/* Account-scoped sequential lessons. Media stays in the existing device library. */
(() => {
'use strict';
const $=id=>document.getElementById(id),core=window.RajaLessons;
const audio=$('lessonAudio'),video=$('lessonVideo');
let selectedId='',lists=[],scope='',library=[],active=null,media=null,objectURL='',yt=null,ytReady=null;
let generation=0,transition=false,timer=null,lastSave=0,audioRearmTimer=null;
let checkpoints={};
const partJobs=new Map(),partPlans=new Map(),trackSortModes=new Map(),expandedTracks=new Set();
const repeatMode=list=>[2,3,-1].includes(Number(list.repeatMode))?Number(list.repeatMode):0;
const signature=list=>JSON.stringify([list.minutes,list.start,list.items.map(i=>[i.id,i.type,i.libraryId||i.videoId||i.url||''])]);
const partMinutes=list=>Math.max(0,Number(list.partMinutes)||0);
const trackSort=list=>trackSortModes.get(list.id)||'manual';
const trackDuration=(list,item)=>Number(item.duration)||Number(list.progress?.[item.id]?.duration)||window.rajaLibrary.knownDuration?.(item.libraryId)||0;
function orderedTracks(list){
 const mode=trackSort(list);if(mode==='manual')return list.items;
 const files=new Map(library.map(item=>[item.id,item]));
 return core.sortMedia(list.items,mode,{name:x=>x.title,at:x=>x.addedAt||files.get(x.libraryId)?.at,duration:x=>trackDuration(list,x)});
}
function neighbor(list,item,step,plan=null){
 const items=plan?list.items:orderedTracks(list),index=items.findIndex(i=>i.id===item.id);
 return index<0?null:items[index+step]||null;
}
function startTrack(list,restart=false){
 const sorting=trackSort(list)!=='manual',saved=checkpointFor(list);
 const cursor=list.items.find(i=>i.id===list.cursor?.id);
 if(!restart&&saved&&(!sorting||!saved.done))return list.items.find(i=>i.id===saved.itemId);
 if(!restart&&cursor&&(!sorting||!saved&&Number(list.cursor?.offset)>0))return cursor;
 return orderedTracks(list)[0];
}
function saveTrackSorts(){
 if(!scope)return;
 try{localStorage.setItem(scope+':track-sorts',JSON.stringify(Object.fromEntries(trackSortModes)))}catch{}
}
function planFor(list){
 if(!partMinutes(list)||!list.items.length||list.items.some(i=>!Number.isFinite(i.duration)||i.duration<=0))return null;
 const key=JSON.stringify([partMinutes(list),list.items.map(i=>[i.id,i.duration])]);const cached=partPlans.get(list.id);if(cached?.key===key)return cached.plan;
 const plan=core.parts(list.items,partMinutes(list));partPlans.set(list.id,{key,plan});return plan;
}
async function prepareParts(list){
 if(!partMinutes(list)||!list.items.length)return null;
 const existing=planFor(list);if(existing)return existing;
 const before=signature(list)+':'+partMinutes(list),running=partJobs.get(list.id);if(running?.key===before)return running.promise;
 const promise=(async()=>{
  const measured=[];
  for(let i=0;i<list.items.length;i++){
   const item=list.items[i];tell('تجهيز الأجزاء · قراءة مدة الملف '+(i+1)+' من '+list.items.length);
   const d=Number(item.duration)||Number(list.progress?.[item.id]?.duration)||await itemDuration(item);
   if(!Number.isFinite(d)||d<=0)throw Error('الأجزاء تحتاج ملفات صوت أو فيديو محددة المدة. أضف الملف من جهازك أو اختر 0 في مدة الجزء للتشغيل بالملفات الأصلية.');
   measured.push(d);
  }
  if(before!==signature(list)+':'+partMinutes(list))throw Error('تغيّرت القائمة. أعد تجهيز الأجزاء.');
  list.items.forEach((item,i)=>item.duration=measured[i]);
  const plan=planFor(list);if(!save(false))throw Error('تعذر حفظ الأجزاء. تحقق من مساحة الجهاز.');render();return plan;
 })();partJobs.set(list.id,{key:before,promise});try{return await promise}finally{if(partJobs.get(list.id)?.promise===promise)partJobs.delete(list.id)}
}
function partPoint(list,plan,itemId,offset,preferred=null){
 const abs=core.absolute(plan,itemId,offset),saved=checkpointFor(list);
 const index=core.partIndex(plan,abs,preferred??(saved?.partKey===plan.key?saved.partIndex:null)),bounds=core.partBounds(plan,index);
 return {...bounds,position:Math.max(0,Math.min(bounds.duration,abs-bounds.start))};
}
function recordPart(list,plan,index,position,done=false){
 if(list.partsProgress?.key!==plan.key)list.partsProgress={key:plan.key,items:{}};
 const old=list.partsProgress.items[index]||{};list.partsProgress.items[index]={position,completed:done||!!old.completed};
}
function checkpointFor(list){
 const value=checkpoints[list.id];
 return value&&list.items.some(i=>i.id===value.itemId)&&Number.isFinite(value.position)&&value.position>=0?value:null;
}
function listeningDay(list){
 const day=core.ensureDay(list);if(!Number.isFinite(day.listened))day.listened=Number(day.furthest)||0;return day;
}
const goal=list=>Math.max(0,Number(list.goalMinutes)||0);
function rememberTrack(list,item,t,d,completed=false){
 list.progress||={};const old=list.progress[item.id]||{};
 list.progress[item.id]={position:t,duration:d,completed:completed||!!old.completed};
 list.cursor={id:item.id,offset:t};
}
function selectedList(){return lists.find(l=>l.id===selectedId)||checkpoints[selectedId]?.previewList||lists[0]}
function capturePosition(){
 if(!active||!media&&!yt||transition)return;
 const a=active,d=duration(),t=position();
 if(!Number.isFinite(t)||!Number.isFinite(d)||d<=0)return;
 const elapsed=listeningDay(a.list).listened;rememberTrack(a.list,a.item,t,d,t>=d-.025);
 const record={listId:a.list.id,itemId:a.item.id,position:t,offset:0,spent:elapsed,elapsed,duration:d,dayKey:a.day.key,signature:signature(a.list),done:a.done,history:a.history,at:Date.now()};
 if(t>=d-0.025&&!a.done&&!a.inline){const next=neighbor(a.list,a.item,1,a.plan);if(next)Object.assign(record,{itemId:next.id,position:0,offset:0,spent:elapsed,duration:0})}
 if(a.plan){const p=partPoint(a.list,a.plan,a.item.id,t,a.partIndex);Object.assign(record,{partKey:a.plan.key,partIndex:a.partIndex,partPosition:p.position,repeatMode:repeatMode(a.list),repeatIteration:a.repeatIteration||1});recordPart(a.list,a.plan,a.partIndex,p.position,a.done)}
 if(!lists.some(l=>l.id===a.list.id))record.previewList=a.list;
 checkpoints[a.list.id]=record;
}
const uid=()=>crypto.randomUUID();
const fmt=n=>{n=Math.max(0,Math.floor(n||0));return Math.floor(n/60)+':'+String(n%60).padStart(2,'0')};
const tell=(text,bad=false,playback=false)=>{const el=$('lessonStatus');el.textContent=text;if(el.dataset)el.dataset.playback=String(playback);el.style.color=bad?'#9c363d':'#31634d'};
function save(notify=true){
 if(!scope)return false;
 try{capturePosition();localStorage.setItem(scope,JSON.stringify(lists));localStorage.setItem(scope+':positions',JSON.stringify(checkpoints));if(notify)window.dispatchEvent(new Event('raja-lessons-change'));return true}
 catch{tell('تعذر حفظ قوائم الدروس. تحقق من المساحة وإعدادات المتصفح.',true);return false}
}
function button(text,fn){
 const b=document.createElement('button');b.type='button';b.className='org-btn';b.textContent=text;
 b.onclick=async()=>{b.disabled=true;try{await fn()}catch(e){tell(e.message||'تعذرت العملية.',true)}finally{b.disabled=false}};return b;
}
function input(label,type,value){
 const l=document.createElement('label');l.textContent=label;
 const i=document.createElement('input');i.type=type;i.value=value;l.append(i);return {label:l,input:i};
}
function changeStructure(list,fn){
 if(active?.list===list){tick();save();if(active?.plan)stop()}
 const before=new Set(list.items.map(item=>item.id));
 fn();
 const stamp=Date.now();
 for(const item of list.items)if(!before.has(item.id)&&!item.addedAt)item.addedAt=stamp;
 if(active?.list===list&&active.plan){active.plan=planFor(list);if(active.plan)active.partIndex=partPoint(list,active.plan,active.item.id,position()).index}
 if(active?.list===list&&!list.items.some(i=>i.id===active.item.id))stop();
 if(!checkpointFor(list)){delete checkpoints[list.id];list.cursor=core.first(list)}
 if(list.progress)for(const id of Object.keys(list.progress))if(!list.items.some(i=>i.id===id))delete list.progress[id];
 save();render();
}
async function reloadLibrary(){
 try{library=await window.rajaLibrary.items();render()}catch(e){tell(e.message,true)}
}
function selectList(id){
 const list=lists.find(l=>l.id===id);if(!list)return;
 stop();selectedId=id;
 try{localStorage.setItem(scope+':selected',id)}catch{}
 render();tell('تم اختيار '+list.name+'؛ اضغط تشغيل للمتابعة.',false,true);
 if(partMinutes(list)&&list.items.length&&!planFor(list))void prepareParts(list).catch(e=>tell(e.message,true));
}
const parseTime=value=>{
 const parts=String(value).trim().replace(/[٠-٩]/g,n=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(n))).split(':');
 if(parts.length<2||parts.length>3||parts.some(p=>!/^\d{1,5}$/.test(p)))return null;
 if(Number(parts.at(-1))>=60||(parts.length===3&&Number(parts[1])>=60))return null;
 return parts.reduce((n,p)=>n*60+Number(p),0);
};
async function itemDuration(item){
 if(item.type==='youtube')return 0;
 let url=item.url,temporary='';
 if(item.type==='file'){
  const source=window.rajaLibrary.source?await window.rajaLibrary.source(item.libraryId):{blob:await window.rajaLibrary.getBlob(item.libraryId)};
  if(source.blob){temporary=URL.createObjectURL(source.blob);url=temporary}else url=source.url;
 }
 if(!url)throw Error('المقطع غير محفوظ على هذا الجهاز. أعد إضافته في ملفاتي.');
 const probe=document.createElement('audio');probe.preload='metadata';
 try{return await new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>finish(Error('تعذر قراءة مدة المقطع. تحقق من الملف أو الاتصال ثم أعد المحاولة.')),12000);
  const finish=(error,value)=>{clearTimeout(timer);probe.onloadedmetadata=probe.onerror=null;error?reject(error):resolve(value)};
  probe.onloadedmetadata=()=>Number.isFinite(probe.duration)&&probe.duration>0?finish(null,probe.duration):finish(Error('اختر مقطعًا محدد المدة.'));
  probe.onerror=()=>finish(Error('تعذرت قراءة هذا المقطع. تحقق من الملف أو الرابط.'));
  probe.src=url;probe.load();
 })}finally{probe.removeAttribute('src');probe.load();if(temporary)URL.revokeObjectURL(temporary)}
}
function todayEditor(list){
 const form=document.createElement('form');form.className='lesson-form lesson-today-form';form.hidden=true;form.dataset.todayEditor=list.id;
 const heading=document.createElement('h4');heading.textContent='تغيير موضع الاستماع';heading.className='wide';
 const note=document.createElement('p');note.className='raja-tip wide';note.textContent='اختر أي مقطع والوقت الذي تريد المتابعة منه. يُحفظ الموضع دون تشغيل تلقائي، ولا يتغير هدف اليوم أو ترتيب المقاطع.';
 const label=document.createElement('label');label.textContent='المقطع';label.className='wide';
 const picker=document.createElement('select');picker.setAttribute('aria-label','مقطع الاستماع');
 list.items.forEach((item,i)=>{const o=document.createElement('option');o.value=item.id;o.textContent=(i+1)+'. '+item.title;picker.append(o)});label.append(picker);
 const time=input('الموضع في المقطع (دقائق:ثوانٍ أو ساعات:دقائق:ثوانٍ)','text','0:00');time.label.className='wide';time.input.dir='ltr';time.input.inputMode='text';time.input.required=true;time.input.setAttribute('aria-label','موضع الاستماع');time.input.placeholder='12:35';
 const adjust=document.createElement('div');adjust.className='org-actions wide';
 const move=delta=>{const index=list.items.findIndex(i=>i.id===picker.value),item=list.items[index+delta];if(item){picker.value=item.id;time.input.value='0:00';status.textContent=''}};
 adjust.append(button('المقطع السابق',()=>move(-1)),button('المقطع التالي',()=>move(1)));
 adjust.append(button('رجوع 10 ثوانٍ',()=>{time.input.value=fmt(Math.max(0,(parseTime(time.input.value)||0)-10))}),button('تقديم 10 ثوانٍ',()=>{time.input.value=fmt((parseTime(time.input.value)||0)+10)}));
 const status=document.createElement('p');status.className='raja-tip wide';status.setAttribute('role','status');
 const submit=document.createElement('button');submit.type='submit';submit.textContent='حفظ موضع الاستماع';
 const cancel=button('إلغاء',()=>{form.hidden=true;form.closest?.('dialog')?.close()});cancel.className+=' wide';
 form.append(heading,note,label,time.label,adjust,status,submit,cancel);
 const open=(itemId=null)=>{
  const day=listeningDay(list);const saved=checkpointFor(list);
  picker.value=itemId||((active?.list===list?active.item.id:saved?.itemId)||day.start.id)||list.items[0]?.id;
  time.input.value=fmt(itemId?0:active?.list===list?position():saved?.position??day.start.offset);
  status.textContent='';form.hidden=false;form.scrollIntoView?.({block:'nearest',behavior:'smooth'});
 };
 picker.onchange=()=>{time.input.value='0:00';status.textContent=''};
 form.onsubmit=async e=>{
  e.preventDefault();const offset=parseTime(time.input.value),item=list.items.find(i=>i.id===picker.value);
  if(offset===null||!item){status.textContent='أدخل وقتًا صحيحًا مثل 12:35 أو 1:02:30.';return}
  const before=signature(list);submit.disabled=true;status.textContent='جارٍ التحقق من موضع البداية...';
  try{
   const measured=await itemDuration(item);
   if(measured&&offset>=measured){status.textContent='اختر وقتًا قبل نهاية المقطع ('+fmt(measured)+').';return}
   if(!lists.includes(list))return;
   if(signature(list)!==before){status.textContent='تغيّرت القائمة. افتح تغيير الموضع مرة أخرى.';return}
   if(active?.list===list)stop();
   const day=listeningDay(list);rememberTrack(list,item,offset,measured);
   checkpoints[list.id]={listId:list.id,itemId:item.id,position:offset,offset:0,spent:day.listened,elapsed:day.listened,duration:measured,dayKey:day.key,signature:signature(list),done:false,at:Date.now()};
   if(!active){selectedId=list.id;try{localStorage.setItem(scope+':selected',selectedId)}catch{}}
   if(save()){form.closest?.('dialog')?.close();render();tell('حُفظ موضعك في '+list.name+' — '+item.title+' عند '+fmt(offset)+'. اضغط تشغيل متى أردت.')}
   else status.textContent='تعذر حفظ التعديل. تحقق من مساحة الجهاز.';
  }catch(e){status.textContent=e.message||'تعذر تغيير الموضع.'}finally{submit.disabled=false}
 };
 return {form,open};
}
function renderParts(list,plan){
 const section=document.createElement('details');section.className='lesson-parts';
 const title=document.createElement('summary');title.textContent='أجزاء الاستماع ('+plan.count+')';section.append(title);
 const saved=checkpointFor(list),p=partPoint(list,plan,saved?.itemId||list.cursor?.id,saved?.position??list.cursor?.offset??0);
 const note=document.createElement('p');note.className='raja-tip';note.textContent='كل جزء '+partMinutes(list)+' دقيقة. يتوقف عند نهايته؛ الإعادة تعيده من أوله، والتالي متاح دائمًا.';section.append(note);
 const jump=document.createElement('form');jump.className='part-jump';const number=input('انتقل إلى الجزء','number',p.index+1);number.input.min=1;number.input.max=plan.count;number.input.required=true;number.input.setAttribute('aria-label','رقم الجزء');const go=document.createElement('button');go.type='submit';go.textContent='تشغيل الجزء';jump.append(number.label,go);jump.onsubmit=e=>{e.preventDefault();const n=Number(number.input.value);if(Number.isInteger(n)&&n>=1&&n<=plan.count)void start(list,{partIndex:n-1})};section.append(jump);
 const rows=document.createElement('div');rows.className='part-rows';const nav=document.createElement('div');nav.className='org-actions';let page=Math.floor(p.index/20);
 const draw=()=>{
  rows.replaceChildren();nav.replaceChildren();
  for(let i=page*20;i<Math.min(plan.count,page*20+20);i++){
   const bounds=core.partBounds(plan,i),row=document.createElement('div');row.className='part-row';row.dataset.partIndex=String(i);row.dataset.progress=i===p.index?'current':list.partsProgress?.key===plan.key&&list.partsProgress.items[i]?.completed?'completed':'pending';
   const copy=document.createElement('div');copy.className='lesson-track-copy';const name=document.createElement('strong');name.textContent='الجزء '+(i+1);const detail=document.createElement('small');detail.textContent=fmt(bounds.duration)+' · '+(i===p.index?'وصلت هنا · '+fmt(p.position):row.dataset.progress==='completed'?'✓ تم الاستماع':'لم تبدأ بعد');copy.append(name,detail);
   const canResume=i===p.index&&p.position>0&&p.position<bounds.duration-.025&&!saved?.done;row.append(copy,button(canResume?'متابعة الجزء':row.dataset.progress==='completed'?'إعادة الجزء':'تشغيل الجزء',()=>start(list,{partIndex:i,atPart:canResume?p.position:0}))); rows.append(row);
  }
  if(plan.count>20){const prev=button('الأجزاء السابقة',()=>{page--;draw()}),next=button('الأجزاء التالية',()=>{page++;draw()});prev.disabled=page===0;next.disabled=(page+1)*20>=plan.count;nav.append(prev,next)}
 };draw();section.append(rows,nav);return section;
}
function render(){
 const root=$('lessonLists');root.replaceChildren();
 if($('lessonListCount'))$('lessonListCount').textContent=lists.length+' من 50 قائمة · موضع مستقل لكل قائمة';
 const libraryById=new Map(library.map(item=>[item.id,item]));
 const availableIds=new Set(libraryById.keys());
 if(!lists.length){const p=document.createElement('p');p.textContent='أنشئ قائمة ثم أضف ملفات جهازك أو روابط دروسك.';root.append(p)}
 for(const list of lists){
  const box=document.createElement('article');box.className='lesson-list';box.dataset.lessonList=list.id;box.dataset.selected=String(list.id===selectedId);
  const today=todayEditor(list);
  const header=document.createElement('div');header.className='lesson-card-header';
  const copy=document.createElement('div');copy.className='lesson-card-heading';
  const nameRow=document.createElement('div');nameRow.className='lesson-card-name';
  const h=document.createElement('h3');h.dir='auto';h.textContent=list.name;nameRow.append(h);
  if(list.id===selectedId&&checkpointFor(list)){const last=document.createElement('small');last.className='lesson-last-list';last.textContent='آخر استماع';nameRow.append(last)}
  const desc=document.createElement('p');desc.className='raja-tip';
  copy.append(nameRow,desc);header.append(copy);box.append(header);
  const plan=planFor(list),sorted=trackSort(list)!=='manual';
  const day=listeningDay(list),saved=checkpointFor(list),current=startTrack(list);
  const missing=list.items.filter(item=>item.type==='file'&&!availableIds.has(item.libraryId));
  const next=current||list.items[0],unavailable=!!next&&missing.includes(next);
  const position=current?(saved?.itemId===current.id?saved.position:list.cursor?.id===current.id?list.cursor.offset:0):0;
  const resumable=!!(current&&!unavailable&&!saved?.done&&(saved||position>0||!sorted&&current!==list.items[0]));
  const part=!sorted&&plan&&next?partPoint(list,plan,next.id,position):null;
  desc.textContent=!next?'ما أضفت مقاطع لهذه القائمة بعد.':list.items.length+' مقاطع'+(plan?' · '+plan.count+' أجزاء':'')+(goal(list)?' · '+(day.listened>=goal(list)*60?'أكملت هدف اليوم ✓':'استمعت اليوم '+fmt(day.listened)):'');
  if(resumable||unavailable||saved?.done){
   const where=document.createElement('p');where.className='lesson-where';
   where.textContent=unavailable?'ملف «'+next.title+'» غير موجود هنا.':saved?.done?(part?'اكتمل هذا الجزء.':'اكتملت القائمة.'):part?'الجزء '+(part.index+1)+' · '+current.title:current.title;
   copy.append(where);
  }
  const options=document.createElement('dialog');options.className='lesson-sheet lesson-options';options.setAttribute('aria-label','خيارات '+list.name);
  const grip=document.createElement('div');grip.className='lesson-sheet-grip';grip.setAttribute('aria-hidden','true');
  const sheetHeader=document.createElement('div');sheetHeader.className='lesson-sheet-header';
  const sheetText=document.createElement('div'),sheetTitle=document.createElement('h2'),sheetSubtitle=document.createElement('small');
  sheetText.append(sheetTitle,sheetSubtitle);
  const close=button('×',()=>options.close());close.className+=' lesson-sheet-close';close.setAttribute('aria-label','إغلاق');close.setAttribute('autofocus','');
  sheetHeader.append(sheetText,close);
  const sheetContent=document.createElement('div');sheetContent.className='lesson-sheet-body';
  options.append(grip,sheetHeader,sheetContent);box.append(options);
  function openSheet(title,content,subtitle=list.name+' · '+list.items.length+' مقاطع'){
   sheetTitle.textContent=title;sheetSubtitle.textContent=subtitle;options.setAttribute('aria-label',title);
   sheetContent.replaceChildren(content);if(!options.open)options.showModal();options.scrollTop=0;close.focus?.();
  }
  const menuItem=(icon,label,fn,danger=false)=>{
   const btn=button(label,fn);btn.className='lesson-sheet-row'+(danger?' danger':'');btn.dataset.icon=icon;btn.setAttribute('aria-label',label);return btn;
  };
  const manage=button('⋯',()=>openSheet('خيارات القائمة',menu));manage.className='org-btn lesson-kebab';manage.setAttribute('aria-label','خيارات القائمة: '+list.name);manage.setAttribute('aria-haspopup','dialog');header.append(manage);
  const controls=document.createElement('div');controls.className='org-actions lesson-card-actions';
  const action=!next?'أضف مقاطع':unavailable?'راجع الملفات':!sorted&&saved?.done?(part?'إعادة الجزء':'إعادة المقطع'):resumable?'كمّل من '+fmt(part?.position??position):'تشغيل القائمة';
  const play=button(action,()=>{
   if(!next){openSheet('إضافة مقاطع',add);return}
   if(unavailable){setTracks(true);tracks.scrollIntoView({block:'nearest'});return}
   return start(list);
  });play.className+=' lesson-primary';
  if(!next)play.setAttribute('data-add-tracks','');
  controls.append(play);box.append(controls);
  const menu=document.createElement('div');menu.className='lesson-sheet-menu';
  menu.append(menuItem('＋','إضافة مقاطع',()=>openSheet('إضافة مقاطع',add)),menuItem('⚙','إعدادات القائمة',()=>openSheet('إعدادات القائمة',settings)));
  const edit=menuItem('◷','تغيير موضع الاستماع',()=>{openSheet('تغيير موضع الاستماع',today.form);today.open()});edit.disabled=!list.items.length;menu.append(edit);
  if(list.items.length>1&&saved)menu.append(menuItem('▶','تشغيل من أول القائمة',()=>{options.close();return start(list,{fromFirst:true})}));
  if(partMinutes(list)&&!plan&&list.items.length&&!unavailable)menu.append(menuItem('◫','تجهيز الأجزاء',()=>{options.close();return prepareParts(list)}));
  if(missing.length)menu.append(menuItem('×','إزالة المقاطع غير الموجودة هنا',()=>{options.close();changeStructure(list,()=>{list.items=list.items.filter(i=>i.type!=='file'||availableIds.has(i.libraryId))})}));
  menu.append(menuItem('×','حذف القائمة',()=>{
   if(!confirm('حذف القائمة؟ تبقى ملفاتك الأصلية في ملفاتي.'))return;
   options.close();
   if(active?.list===list)stop();delete checkpoints[list.id];trackSortModes.delete(list.id);saveTrackSorts();expandedTracks.delete(list.id);lists=lists.filter(x=>x!==list);save();render();
  },true));
  const caution=document.createElement('p');caution.className='raja-tip';caution.textContent='يُطلب التأكيد قبل الحذف، وتبقى الملفات الأصلية في «ملفاتي».';menu.append(caution);
  const settings=document.createElement('form');settings.className='lesson-form';
  const parts=input('مدة الجزء بالدقائق (0 = الملفات الأصلية)','number',partMinutes(list));parts.input.min=0;parts.input.max=720;parts.input.required=true;
  const name=input('اسم القائمة','text',list.name),minutes=input('هدف يومي بالدقائق (0 = استماع مفتوح)','number',goal(list)),begin=input('بداية إحصاء اليوم بتوقيت السعودية','time',list.start);
  name.input.required=true;name.input.maxLength=100;minutes.input.required=true;minutes.input.min=0;minutes.input.max=720;begin.input.required=true;
  const submit=document.createElement('button');submit.type='submit';submit.textContent='حفظ الإعدادات';settings.append(name.label,parts.label,minutes.label,begin.label,submit);
  settings.onsubmit=async e=>{
   e.preventDefault();const n=Number(minutes.input.value),size=Number(parts.input.value),start=begin.input.value;
   if(!Number.isInteger(size)||size<0||size>720||!name.input.value.trim()||!Number.isInteger(n)||n<0||n>720||!/^\d{2}:\d{2}$/.test(start))return;
   if(active?.list===list){tick();save()}
   if(size!==partMinutes(list)&&active?.list===list)stop();
   list.name=name.input.value.trim();list.partMinutes=size;list.goalMinutes=n;list.start=start;list.minutes=n||30;save();options.close();render();
   try{if(size)await prepareParts(list);tell('حُفظت الإعدادات. اختر أي جزء واستمع أو أعده بحرية.')}catch(e){tell(e.message,true)}
  };
  const add=document.createElement('div');add.className='lesson-add';
  const addStatus=document.createElement('p');addStatus.className='raja-tip';addStatus.setAttribute('role','status');
  function reportAdd(message,bad=false){addStatus.textContent=message;tell(message,bad)}
  const fileLabel=document.createElement('label');fileLabel.textContent='ملفات من الجهاز (تُضاف بترتيب الأسماء)';
  const files=document.createElement('input');files.type='file';files.accept=window.rajaLibrary.mediaAccept||'audio/*,video/*,.mp3,.m4a,.aac,.wav,.ogg,.flac';files.multiple=true;fileLabel.append(files);
  files.onchange=async()=>{
   try{
    const selected=[...files.files].sort((a,b)=>a.name.localeCompare(b.name,'ar',{numeric:true}));
    if(list.items.length+selected.length>500)throw Error('الحد الأقصى 500 درس للقائمة.');
    files.disabled=true;
    const result=await window.rajaLibrary.importFiles(selected,{onProgress:reportAdd});
    const imported=result.items.sort((a,b)=>a.name.localeCompare(b.name,'ar',{numeric:true}));
    if(imported.length){options.close();changeStructure(list,()=>{for(const item of imported)list.items.push({id:uid(),type:'file',libraryId:item.id,mime:item.mime,title:item.name})});if(partMinutes(list))await prepareParts(list)}
    reportAdd((imported.length?'تمت إضافة '+imported.length+' دروس إلى القائمة. ':'')+(result.skipped?'تم تخطي '+result.skipped+' ملفات مكررة. ':'')+result.errors.join(' '),!!result.errors.length);
   }catch(e){reportAdd(e.message,true)}finally{files.value='';files.disabled=false}
  };add.append(fileLabel);
  const picker=document.createElement('select');picker.setAttribute('aria-label','درس من ملفاتي');
  const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent='اختر من ملفاتي';picker.append(placeholder);
  for(const item of library){const o=document.createElement('option');o.value=item.id;o.textContent=item.name;picker.append(o)}
  add.append(picker,button('إضافة من ملفاتي',()=>{
   const item=library.find(x=>x.id===picker.value);if(!item)return reportAdd('اختر ملفًا أولًا.',true);
   if(list.items.length>=500)return reportAdd('الحد الأقصى 500 درس.',true);
   options.close();changeStructure(list,()=>list.items.push({id:uid(),type:item.type,libraryId:item.id,videoId:item.videoId,mime:item.mime,title:item.name}));
  }));
  const linkForm=document.createElement('form');linkForm.className='lesson-form';
  const title=input('اسم الدرس','text',''),url=input('رابط ملف مباشر أو YouTube','url','');
  title.input.required=true;title.input.maxLength=150;url.input.required=true;
  const addLink=document.createElement('button');addLink.type='submit';addLink.textContent='إضافة الرابط';linkForm.append(title.label,url.label,addLink);
  linkForm.onsubmit=e=>{
   e.preventDefault();if(list.items.length>=500)return reportAdd('الحد الأقصى 500 درس.',true);
   const u=new URL(url.input.value);if(u.protocol!=='https:')return reportAdd('استخدم رابط HTTPS آمنًا.',true);
   const id=window.rajaYoutubeId(u.href);
   if(!id&&!/\.(mp3|m4a|aac|ogg|wav|flac|mp4|m4v|mov|webm)([?#]|$)/i.test(u.href))return reportAdd('أضف رابط ملف صوت أو فيديو مباشر، أو رابط YouTube.',true);
   options.close();changeStructure(list,()=>list.items.push({id:uid(),type:id?'youtube':'url',url:u.href,videoId:id,title:title.input.value.trim()}));
  };add.append(linkForm,addStatus);
  const tracks=document.createElement('div');tracks.className='lesson-tracks';
  const tracksButton=button('عرض المقاطع',()=>setTracks(tracks.hidden));tracksButton.className='org-btn lesson-show-tracks';
  tracks.id='lesson-tracks-'+list.id;tracksButton.setAttribute('aria-controls',tracks.id);
  if(next)controls.append(tracksButton);
  const trackHeader=document.createElement('div');trackHeader.className='lesson-tracks-header';
  const tracksTitle=document.createElement('h4');tracksTitle.textContent=(partMinutes(list)?'الملفات الأصلية (':'المقاطع (')+list.items.length+')';trackHeader.append(tracksTitle);tracks.append(trackHeader);
  function setTracks(open){
   tracks.hidden=!open;tracksButton.textContent=open?'إخفاء المقاطع':'عرض المقاطع';tracksButton.setAttribute('aria-expanded',String(open));
   if(open){expandedTracks.add(list.id);void applyTrackOrder()}
   else{expandedTracks.delete(list.id);sortGeneration++}
  }
  const rowMap=new Map(),trackControls=new Map();
  const sortLabel=document.createElement('label');sortLabel.className='media-sort-label';sortLabel.textContent='فرز حسب';
  const sort=document.createElement('select');sort.className='lesson-track-sort';sort.setAttribute('aria-label','فرز حسب في '+list.name);
  for(const [value,label] of [['manual','ترتيب التشغيل'],...core.mediaSortOptions]){const o=document.createElement('option');o.value=value;o.textContent=label;sort.append(o)}
  sort.value=trackSort(list);sortLabel.append(sort);
  const sortStatus=document.createElement('p');sortStatus.className='media-sort-status';sortStatus.setAttribute('role','status');sortStatus.hidden=true;
  if(list.items.length>1){trackHeader.append(sortLabel);tracks.append(sortStatus)}
  list.items.forEach((item,index)=>{
   const row=document.createElement('div');row.className='lesson-row';row.dataset.itemId=item.id;
   const progress=list.progress?.[item.id],isCurrent=current?.id===item.id&&(!!saved||position>0);row.dataset.progress=isCurrent?'current':progress?.completed?'completed':'pending';
   const t=document.createElement('strong');t.dir='auto';
   const badge=document.createElement('small');badge.className='lesson-track-status';badge.textContent=isCurrent?'◉ وصلت هنا · '+fmt(saved?.position??list.cursor?.offset):progress?.completed?'✓ تم الاستماع':progress?.position?'توقفت عند '+fmt(progress.position):'لم تبدأ بعد';
   const copy=document.createElement('div');copy.className='lesson-track-copy';copy.append(t,badge);
   const actions=document.createElement('div');actions.className='org-actions';
   const up=menuItem('↑','تقديم المقطع',()=>{options.close();changeStructure(list,()=>{[list.items[index-1],list.items[index]]=[item,list.items[index-1]]})});up.setAttribute('aria-label','تقديم '+item.title);up.disabled=index===0;
   const down=menuItem('↓','تأخير المقطع',()=>{options.close();changeStructure(list,()=>{[list.items[index+1],list.items[index]]=[item,list.items[index+1]]})});down.setAttribute('aria-label','تأخير '+item.title);down.disabled=index===list.items.length-1;
   const playTrack=button('تشغيل',()=>start(list,{itemId:item.id,at:0}));playTrack.disabled=item.type==='file'&&!availableIds.has(item.libraryId);
   const trackMenu=document.createElement('div');trackMenu.className='lesson-sheet-menu';
   const more=button('⋯',()=>openSheet('خيارات المقطع',trackMenu,item.title));more.className='org-btn lesson-track-options';more.setAttribute('aria-label','خيارات '+item.title);more.setAttribute('aria-haspopup','dialog');
   trackMenu.append(menuItem('◷','تغيير الموضع',()=>{openSheet('تغيير موضع الاستماع',today.form,item.title);today.open(item.id)}),up,down,
    menuItem('✎','تسمية',()=>{const name=prompt('اسم المقطع',item.title);if(name?.trim()){options.close();item.title=name.trim().slice(0,150);save();render()}}),
    menuItem('×','حذف المقطع من القائمة',()=>{if(!confirm('حذف هذا المقطع من القائمة؟ يبقى الملف الأصلي في ملفاتي.'))return;options.close();changeStructure(list,()=>list.items.splice(index,1))},true));
   const moveTo=targetId=>{const from=list.items.findIndex(i=>i.id===item.id),to=list.items.findIndex(i=>i.id===targetId);if(from>=0&&to>=0&&from!==to)changeStructure(list,()=>{const moved=list.items.splice(from,1)[0];list.items.splice(to,0,moved)})};
   const handle=button('⠿',()=>{});handle.className+=' lesson-drag';handle.setAttribute('aria-label','سحب لترتيب '+item.title);
   handle.onpointerdown=e=>{if(sort.value!=='manual')return;e.preventDefault();handle.setPointerCapture?.(e.pointerId);row.dataset.dragging='true'};
   handle.onpointerup=e=>{delete row.dataset.dragging;const target=document.elementFromPoint(e.clientX,e.clientY)?.closest('.lesson-row');if(target?.closest('[data-lesson-list]')?.dataset.lessonList===list.id)moveTo(target.dataset.itemId)};
   handle.onpointercancel=()=>{delete row.dataset.dragging};
   playTrack.textContent='▶';playTrack.className+=' lesson-play-track';playTrack.setAttribute('aria-label','تشغيل '+item.title);
   const trackDuration=document.createElement('small');trackDuration.className='lesson-track-length';trackDuration.dir='ltr';trackDuration.hidden=true;
   actions.append(trackDuration,handle,more);row.append(playTrack,copy,actions);tracks.append(row);
   rowMap.set(item.id,row);trackControls.set(item.id,{handle,up,down,trackDuration,title:t});
  });
  let sortGeneration=0;
  const mediaLibrary=window.rajaLibrary;
  const durationOf=item=>trackDuration(list,item);
  function showTrackOrder(mode,waiting=false){
   sortStatus.textContent=waiting?'جارٍ قراءة مدد الملفات على الجهاز…':core.durationSort(mode)&&list.items.some(x=>!durationOf(x))?'المقاطع التي لا تتوفر مدتها تظهر في النهاية.':'';
   sortStatus.hidden=!sortStatus.textContent;
   for(const [index,item] of orderedTracks(list).entries()){
    const controls=trackControls.get(item.id),manual=mode==='manual';
    controls.title.textContent=(index+1)+'. '+item.title+(item.type==='file'&&!availableIds.has(item.libraryId)?' — غير محفوظ على هذا الجهاز':'');
    controls.handle.hidden=!manual;controls.up.hidden=!manual;controls.down.hidden=!manual;
    const seconds=durationOf(item);controls.trackDuration.hidden=!seconds;controls.trackDuration.textContent=seconds?fmt(seconds):'';
    tracks.append(rowMap.get(item.id));
   }
  }
  async function applyTrackOrder(){
   const mode=sort.value,serial=++sortGeneration;
   const pending=core.durationSort(mode)?list.items.filter(x=>x.type==='file'&&availableIds.has(x.libraryId)&&!durationOf(x)).map(x=>x.libraryId):[];
   const measure=!tracks.hidden&&pending.length>0&&!!mediaLibrary.measureDurations;
   showTrackOrder(mode,measure);
   if(measure){
    const current=()=>tracks.isConnected&&!tracks.hidden&&sortGeneration===serial;
    await mediaLibrary.measureDurations(pending,current);
    if(current())showTrackOrder(mode);
   }
  }
  sort.onchange=()=>{
   trackSortModes.set(list.id,sort.value);saveTrackSorts();
   // Refresh the card's start/resume label and first-file status.
   render();
   Array.from(root.children).find(card=>card.dataset.lessonList===list.id)?.querySelector('.lesson-track-sort')?.focus({preventScroll:true});
  };
  box.append(tracks);if(plan)box.append(renderParts(list,plan));root.append(box);
  setTracks(expandedTracks.has(list.id)&&!!next);
 }
}
function activateAudioSession(rearm=false){
 const session=navigator.audioSession;if(!session)return;
 clearTimeout(audioRearmTimer);audioRearmTimer=null;
 try{
  if(!rearm){session.type='playback';return}
  // WebKit can retain a stale playback category after a GPU/audio-process restart.
  // Reasserting the same value is deduplicated; a distinct category + new task
  // forces the platform session to be configured again without reloading media.
  session.type='ambient';
  audioRearmTimer=setTimeout(()=>{
   audioRearmTimer=null;
   if(media&&!media.paused&&active){try{session.type='playback'}catch{}}
  },0);
 }catch{try{session.type='playback'}catch{}}
}
function clearSource(){
 clearTimeout(audioRearmTimer);audioRearmTimer=null;
 clearInterval(timer);timer=null;
 if(media){media.onplay=media.onpause=media.onended=media.ontimeupdate=media.onloadedmetadata=media.onerror=media.onseeking=media.onseeked=null;media.pause();media.removeAttribute('src');media.load();media=null}
 if(yt){try{yt.destroy()}catch{}yt=null}
 if(objectURL){URL.revokeObjectURL(objectURL);objectURL=''}
 audio.hidden=true;video.hidden=true;$('lessonYoutubeWrap').hidden=true;
}
function stop(persist=true){
 if(persist&&active){tick();save()}
 generation++;active=null;clearSource();transition=false;$('lessonNow').hidden=true;
 if(navigator.mediaSession){navigator.mediaSession.playbackState='none';navigator.mediaSession.metadata=null}
 try{if(navigator.audioSession)navigator.audioSession.type='auto'}catch{}
 if(persist)save();
}
function pause(){if(active)active.wantPlaying=false;if(media){if(!media.paused)media.pause()}else yt?.pauseVideo()}
async function playMedia(player){
 const a=active;if(!a)return;const request=(a.playRequest||0)+1;a.playRequest=request;a.pendingPlay=request;a.wantPlaying=true;
 try{await player.play();if(active===a&&a.pendingPlay===request&&a.wantPlaying===false)player.pause()}
 catch(e){if(active===a&&a.pendingPlay===request&&a.wantPlaying!==false&&e?.name!=='AbortError')throw e}
 finally{if(a.pendingPlay===request)a.pendingPlay=null}
}
async function resume(){
 if(!active)return;active.wantPlaying=true;if(transition)return;
 if(active.done)return start(active.list,{...(active.plan?{partIndex:active.partIndex}:{itemId:active.item.id,at:0}),inline:active.inline});
 try{if(media){activateAudioSession();await playMedia(media)}else yt?.playVideo()}catch{tell('اضغط تشغيل داخل المشغل للمتابعة.',true)}
}
function installSession(item){
 if(!navigator.mediaSession)return;
 if(typeof MediaMetadata!=='undefined')navigator.mediaSession.metadata=new MediaMetadata({title:(active.plan?'الجزء '+(active.partIndex+1)+(repeatMode(active.list)?' · التكرار '+(active.repeatIteration||1):'')+' — ':'')+item.title,artist:'رَجْع — '+active.list.name,album:active.list.name});
 // Keep native play/pause/stop routing: iOS can resume the existing media
 // element while the page's JavaScript is suspended in the background.
 navigator.mediaSession.playbackState='none';
 const handlers={play:null,pause:null,stop:null,seekbackward:d=>seekBy(-(d.seekOffset||10)),seekforward:d=>seekBy(d.seekOffset||10),seekto:d=>seekTo(d.seekTime)};
 for(const [action,handler] of Object.entries(handlers)){try{navigator.mediaSession.setActionHandler(action,handler)}catch{}}
}
async function seekPartTo(time){
 if(!active?.plan||transition)return;
 const a=active,b=core.partBounds(a.plan,a.partIndex),t=Math.max(0,Math.min(b.duration,Number(time)||0)),target=core.sourceAt(a.plan,b.start+t);
 const playing=media?!media.paused:yt?.getPlayerState?.()===1;
 a.done=false;
 if(target.id===a.item.id){a.lastPosition=target.offset;if(media)media.currentTime=target.offset;else yt?.seekTo(target.offset,true);tick();save()}
 else{try{await openItem(a.list.items.find(i=>i.id===target.id),0,target.offset,playing);tick();save()}catch(e){fail(e)}}
}
function seekTo(time){
 if(!active||transition)return;
 if(active.plan)return seekPartTo(time);
 const t=Math.max(0,Math.min(duration(),Number(time)||0));
 active.lastPosition=t;active.done=false;if(media)media.currentTime=t;else yt?.seekTo(t,true);tick();save();
}
function seekBy(delta){if(active?.plan){const p=partPoint(active.list,active.plan,active.item.id,position(),active.partIndex);return seekPartTo(p.position+delta)}seekTo(position()+delta)}
const position=()=>media?media.currentTime:yt?.getCurrentTime?.()||0;
const duration=()=>media?media.duration:yt?.getDuration?.()||0;
async function repeatPart(a){
 const bounds=core.partBounds(a.plan,a.partIndex),target=core.sourceAt(a.plan,bounds.start),item=a.list.items.find(i=>i.id===target.id);
 a.repeatIteration=(a.repeatIteration||1)+1;a.done=false;a.lastPosition=target.offset;
 const old=checkpointFor(a.list)||{};
 transition=true;checkpoints[a.list.id]={...old,itemId:target.id,position:target.offset,duration:a.plan.sources.find(s=>s.id===target.id).duration,done:false,partKey:a.plan.key,partIndex:a.partIndex,partPosition:0,repeatMode:repeatMode(a.list),repeatIteration:a.repeatIteration};a.list.cursor={id:target.id,offset:target.offset};save(false);
 tell('إعادة الجزء '+(a.partIndex+1)+' · التكرار '+a.repeatIteration+(repeatMode(a.list)===-1?' المستمر':' من '+repeatMode(a.list)));
 try{
  if(media&&a.item.id===target.id){media.currentTime=target.offset;transition=false;installSession(item);activateAudioSession();if(media.paused)await playMedia(media);save(false)}
  else await openItem(item,0,target.offset);
 }catch(e){if(active===a)fail(e)}
}
function tick(ended=false){
 if(!active||transition||active.done)return;
 const a=active,d=duration();if(!Number.isFinite(d)||d<=0)return;
 const bounds=a.plan?core.partBounds(a.plan,a.partIndex):null,source=a.plan?.sources.find(i=>i.id===a.item.id);
 const end=bounds&&source?Math.min(d,Math.max(0,bounds.end-source.start)):d;
 const begin=bounds&&source?Math.max(0,bounds.start-source.start):0;
 const raw=position();if(raw<begin-.025){a.lastPosition=begin;if(media)media.currentTime=begin;else yt?.seekTo(begin,true)}
 const day=listeningDay(a.list),t=Math.min(end,Math.max(begin,ended?d:raw));
 if(a.day.key!==day.key){a.day=day;a.lastPosition=t}
 const delta=Math.max(0,t-(a.lastPosition??t));day.listened+=delta;day.furthest=day.listened;a.lastPosition=t;
 rememberTrack(a.list,a.item,t,d,t>=d-.025);
 const max=goal(a.list)*60;
 $('lessonDailyProgress').value=max?Math.min(100,day.listened/max*100):0;
 $('lessonProgress').textContent=max?(day.listened>=max?'أكملت هدف اليوم ✓ · واصل الاستماع بحرية':'هدف اليوم '+fmt(day.listened)+' / '+fmt(max)):'استماع مفتوح';
 if(max&&day.listened>=max&&a.goalNotified!==day.key){a.goalNotified=day.key;tell('أكملت هدف اليوم ✓ · يستمر الاستماع دون توقف.')}
 if(navigator.mediaSession&&media){try{const p=a.plan?partPoint(a.list,a.plan,a.item.id,t,a.partIndex):null;navigator.mediaSession.setPositionState({duration:p?.duration||d,playbackRate:media.playbackRate,position:p?.position??t})}catch{}}
 if(Date.now()-lastSave>1000){lastSave=Date.now();save()}
 if(bounds&&source&&source.start+t>=bounds.end-.025){
  const mode=repeatMode(a.list);if(a.wantPlaying!==false&&mode&&(mode===-1||(a.repeatIteration||1)<mode)){recordPart(a.list,a.plan,a.partIndex,bounds.duration,true);void repeatPart(a);return}
  a.done=true;if(media&&Math.abs(media.currentTime-end)>.005)media.currentTime=end;else if(!media)yt?.seekTo(end,true);
  pause();save();tell('اكتمل الجزء '+(a.partIndex+1)+' من '+a.plan.count+'. أعده أو انتقل للجزء التالي بحرية.');return;
 }
 if(ended||t>=d-.025){
  if(a.inline){
   const nav=window.rajaLibraryPlayerNavigation;
   if(nav?.can(a.item.libraryId,1)){
    save();transition=true;void nav.play(a.item.libraryId,1).catch(e=>{if(active===a)fail(e)});return;
   }
   a.done=true;pause();save();tell('وصلت إلى آخر مقطع في العرض.');return;
  }
  const next=neighbor(a.list,a.item,1,a.plan);
  if(next){save();transition=true;void openItem(next,0).catch(fail)}
  else{a.done=true;pause();save();tell('اكتملت القائمة. يمكنك اختيار أي مقطع أو إعادة المقطع الحالي.')}
 }
}
function fail(e){transition=false;pause();save();tell(e?.message||'تعذر تشغيل الدرس على هذا الجهاز.',true)}
async function youtubeAPI(){
 if(window.YT?.Player)return window.YT;
 if(!ytReady)ytReady=new Promise((resolve,reject)=>{
  const old=window.onYouTubeIframeAPIReady;
  const timeout=setTimeout(()=>{ytReady=null;reject(Error('تعذر تحميل مشغل YouTube.'))},15000);
  window.onYouTubeIframeAPIReady=()=>{old?.();clearTimeout(timeout);resolve(window.YT)};
  const script=document.createElement('script');script.src='https://www.youtube.com/iframe_api';
  script.onerror=()=>{clearTimeout(timeout);ytReady=null;script.remove();reject(Error('تعذر الاتصال بـ YouTube.'))};document.head.append(script);
 });return ytReady;
}
async function openItem(item,offset,playFrom=offset,autoplay=true){
 const token=++generation;transition=true;clearSource();
 if(!active)return;
 active.item=item;active.wantPlaying=autoplay;active.offset=0;active.lastPosition=playFrom;active.done=false;
 if(!active.history.some(h=>h.id===item.id))active.history.push({id:item.id,offset,spent:active.spent});
 $('lessonNowTitle').textContent=active.list.name+' — '+item.title;
 if(item.type==='youtube'){
  const YT=await youtubeAPI();if(token!==generation)return;
  $('lessonYoutubeWrap').hidden=false;
  const host=document.createElement('div');host.id='lessonYoutube';$('lessonYoutubeWrap').replaceChildren(host);
  yt=new YT.Player(host,{host:'https://www.youtube-nocookie.com',videoId:item.videoId,playerVars:{playsinline:1,rel:0,origin:location.origin},events:{
   onReady:event=>{if(token!==generation)return;transition=false;event.target.seekTo(playFrom,true);if(autoplay&&active.wantPlaying!==false)event.target.playVideo();timer=setInterval(()=>tick(),200)},
   onStateChange:event=>{if(token!==generation)return;if(event.data===0)tick(true)},
   onError:()=>{if(token===generation)fail(Error('هذا الفيديو غير متاح للتضمين.'))}
  }});
 }else{
  let src=item.url,mime='';
  if(item.type==='file'){
   const source=window.rajaLibrary.source?await window.rajaLibrary.source(item.libraryId):{blob:await window.rajaLibrary.getBlob(item.libraryId)};
   if(token!==generation)return;
   if(source.blob){objectURL=URL.createObjectURL(source.blob);src=objectURL;mime=source.mime||source.blob.type}
   else if(source.url){src=source.url;mime=source.mime||''}
   else throw Error('ملف الدرس غير محفوظ على هذا الجهاز. أعد إضافته في «ملفاتي».');
  }
  if(token!==generation)return;
  const isAudio=(item.mime||mime).startsWith('audio/')||[item.title,item.url].some(value=>/\.(mp3|m4a|aac|ogg|opus|wav|flac)([?#]|$)/i.test(String(value||'').trim()));
  media=isAudio?audio:video;media.hidden=false;
  const player=media;
  player.onloadedmetadata=()=>{
   if(token!==generation)return;player.onloadedmetadata=null;
   if(!Number.isFinite(player.duration)||player.duration<=0){fail(Error('اختر ملفًا محدد المدة، وليس بثًا مباشرًا.'));return}
   player.currentTime=Math.min(playFrom,player.duration);active.lastPosition=player.currentTime;transition=false;save(false);
   if(autoplay&&active.wantPlaying!==false)void playMedia(player).catch(()=>tell('اضغط زر التشغيل داخل المشغل؛ المتصفح يحتاج لمسة لبدء الصوت.'));
  };
  player.ontimeupdate=()=>tick();player.onended=()=>{if(player.ended||player.currentTime>=player.duration-.025)tick(true)};
  player.onseeking=player.onseeked=()=>{if(active&&token===generation)active.lastPosition=player.currentTime};
  player.onerror=()=>{if(token===generation)fail(Error('صيغة الملف أو رابط الدرس غير قابل للتشغيل.'))};
  player.onplay=()=>{
   if(player.paused)return;
   if(active?.pendingPlay&&active.wantPlaying===false){player.pause();return}
   if(active)active.wantPlaying=true;
   $('lessonPause').textContent='إيقاف مؤقت';
   if(active?.done)void start(active.list,{...(active.plan?{partIndex:active.partIndex}:{itemId:active.item.id,at:0}),inline:active.inline});else activateAudioSession(true);
  };
  player.onpause=()=>{if(!player.paused)return;if(active&&!player.ended&&player.currentTime<player.duration-.025)active.wantPlaying=false;$('lessonPause').textContent='متابعة';tick();save()};
  player.src=src;player.load();timer=setInterval(()=>tick(),200);
  activateAudioSession();
  installSession(item);
 }
}
function positionSurface(inline){
 const shell=$('lessonNow'),target=$(inline?'libraryPlaybackVisual':'recorderMedia');
 // Move the shared player only before setting a new source, never while media is playing.
 if(shell.parentElement!==target)target.append(shell);
}
function showStartError(message,inline){
 tell(message,true);
 if(inline)$('localStatus').textContent=message;
 else window.rajaSwitchTab?.('organizer');
}
async function start(list,{itemId=null,at=null,replay=false,partIndex=null,atPart=0,inline=false,fromFirst=false}={}){
 stop();if(!list.items.length)return;const request=generation;
 let plan=null;try{if(!inline&&(trackSort(list)==='manual'||partIndex!==null))plan=await prepareParts(list)}catch(e){showStartError(e.message,inline);return}if(request!==generation)return;
 const day=listeningDay(list),point=checkpointFor(list);
 let item=list.items.find(i=>i.id===itemId)||startTrack(list,fromFirst);
 const available=new Set((await window.rajaLibrary.items()).map(i=>i.id));if(request!==generation)return;
 let offset=at??(fromFirst||replay||point?.done?0:point?.itemId===item.id?point.position:list.cursor?.id===item.id?list.cursor.offset:0),chosenPart=null;
 if(plan){
  const remembered=partPoint(list,plan,item.id,at??(point?.itemId===item.id?point.position:offset));
  chosenPart=partIndex===null?remembered.index:Math.max(0,Math.min(plan.count-1,Math.floor(partIndex)||0));
  const bounds=core.partBounds(plan,chosenPart),absolute=(partIndex!==null||replay||point?.done&&at===null&&!itemId)?bounds.start+Math.max(0,Math.min(bounds.duration,Number(atPart)||0)):bounds.start+remembered.position;
  const source=core.sourceAt(plan,absolute);item=list.items.find(i=>i.id===source.id);offset=source.offset;
 }

 if(item.type==='file'&&!available.has(item.libraryId)){showStartError('ملف هذا الجزء غير محفوظ على الجهاز. أعد إضافته.',inline);return}
 selectedId=list.id;try{localStorage.setItem(scope+':selected',selectedId)}catch{}
 const repeatIteration=plan&&!replay&&!point?.done&&(partIndex===null||atPart>0)&&point?.partKey===plan.key&&point.partIndex===chosenPart&&point.repeatMode===repeatMode(list)?Math.max(1,Number(point.repeatIteration)||1):1;
 active={list,day,item,plan,inline,partIndex:chosenPart,repeatIteration,wantPlaying:true,offset:0,spent:day.listened,lastPosition:offset,done:false,history:[]};
 positionSurface(inline);if(!inline)window.rajaRecorderHome?.();$('lessonNow').hidden=false;
 $('player').pause();$('youtube').removeAttribute('src');
 const display=plan?partPoint(list,plan,item.id,offset,chosenPart):null;
 tell(display?'الجزء '+(chosenPart+1)+' من '+plan.count+' · '+fmt(display.position)+' / '+fmt(display.duration):offset?'متابعة من '+fmt(offset):'استماع مفتوح · اختر المقاطع وتنقّل بحرية.',false,true);
 try{await openItem(item,0,offset)}catch(e){fail(e)}
}

const safeId=id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{1,120}$/.test(id)&&!['__proto__','constructor','prototype'].includes(id);
const number=(n,max=1e8)=>typeof n==='number'&&Number.isFinite(n)?Math.max(0,Math.min(max,n)):0;
const own=(obj,key)=>obj&&Object.prototype.hasOwnProperty.call(obj,key)?obj[key]:null;
const hashOK=h=>typeof h==='string'&&/^raja-content-v1:[a-f0-9]{64}$/.test(h);
function cleanCheckpoint(list,raw){
 if(!raw||!list.items.some(i=>i.id===raw.itemId)||typeof raw.position!=='number'||!Number.isFinite(raw.position)||raw.position<0)return null;
 const plan=planFor(list),point={listId:list.id,itemId:raw.itemId,position:number(raw.position),duration:number(raw.duration),done:raw.done===true,at:number(raw.at,Date.now()),signature:signature(list)};
 if(plan&&raw.partKey===plan.key&&Number.isInteger(raw.partIndex)&&raw.partIndex>=0&&raw.partIndex<plan.count){
  Object.assign(point,{partKey:plan.key,partIndex:raw.partIndex,partPosition:number(raw.partPosition),repeatMode:repeatMode(list),repeatIteration:Math.max(1,Math.floor(number(raw.repeatIteration,1e5)))});
 }
 return point;
}
function mergeLocalLists(incoming,points,selection){
 if(!scope||!Array.isArray(incoming))return 0;
 const existing=new Set(lists.map(l=>l.id)),keepSelection=!!selectedList(),oldSelected=selectedId,added=[];
 for(const list of incoming){
  if(lists.length>=50)break;
  if(!list||!safeId(list.id)||existing.has(list.id)||!Array.isArray(list.items))continue;
  existing.add(list.id);lists.push(list);added.push(list.id);
  const point=cleanCheckpoint(list,own(points,list.id));if(point)checkpoints[list.id]=point;
 }
 if(!added.length)return 0;
 if(!save()){
  const remove=new Set(added);lists=lists.filter(l=>!remove.has(l.id));for(const id of added)delete checkpoints[id];
  save(false);throw Error('تعذر حفظ القوائم. تحقق من المساحة المتاحة.');
 }
 if(!keepSelection&&added.length){
  selectedId=added.includes(selection)?selection:added[0];
  try{localStorage.setItem(scope+':selected',selectedId)}catch{selectedId=oldSelected}
 }
 render();return added.length;
}
function cleanList(raw,fileIdFor){
 if(!raw||!safeId(raw.id)||typeof raw.name!=='string'||!raw.name.trim()||!Array.isArray(raw.items)||raw.items.length>500)throw Error('توجد قائمة غير صالحة في النسخة.');
 const seen=new Set(), missing=new Set();
 const items=raw.items.map(i=>{
  if(!i||!safeId(i.id)||seen.has(i.id)||typeof i.title!=='string'||!i.title.trim())throw Error('توجد بيانات مقطع غير صالحة في النسخة.');
  seen.add(i.id);
  const out={id:i.id,title:i.title.slice(0,150),type:i.type,duration:number(i.duration)};
  if(Number.isSafeInteger(i.addedAt)&&i.addedAt>0)out.addedAt=i.addedAt;
  if(i.type==='file'){
   if(!safeId(i.libraryId))throw Error('معرّف ملف غير صالح.');
   const ref=fileIdFor(i.libraryId);out.libraryId=ref?.id||i.libraryId;
   if(!ref)missing.add(i.libraryId);
   if(ref?.mime)out.mime=ref.mime;
  }else if(i.type==='youtube'){
   if(!/^[a-zA-Z0-9_-]{11}$/.test(i.videoId||''))throw Error('معرّف YouTube غير صالح.');
   out.videoId=i.videoId;
  }else if(i.type==='url'){
   let u;try{u=new URL(i.url)}catch{throw Error('رابط مقطع غير صالح.')}
   if(u.protocol!=='https:'||u.username||u.password||u.href.length>4096||!/[.](mp3|m4a|aac|ogg|wav|flac|mp4|m4v|mov|webm)$/i.test(u.pathname))throw Error('رابط ملف مباشر غير صالح.');
   out.url=u.href;
  }else throw Error('نوع مقطع غير صالح.');
  return out;
 });
 const n=Math.floor(number(raw.goalMinutes,720));
 const cursor=seen.has(raw.cursor?.id)?{id:raw.cursor.id,offset:number(raw.cursor.offset)}:null;
 const progress=Object.create(null);
 for(const i of items){const p=own(raw.progress,i.id);if(p)progress[i.id]={position:number(p.position),duration:number(p.duration),completed:p.completed===true}}
 const start=/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(raw.start)?raw.start:'05:00';
 return {list:{id:raw.id,name:raw.name.trim().slice(0,100),items,cursor,progress,goalMinutes:n,minutes:n||30,start,partMinutes:Math.floor(number(raw.partMinutes,720)),repeatMode:repeatMode(raw),openListeningVersion:23},missing};
}
const PACK='raja-listening-backup-v1',PACK_LIMIT=8*1024*1024;
function bindLessonBackup(){
 const download=$('rajaExportLessons'),upload=$('rajaRestoreLessons'),status=$('rajaBackupStatus');
 if(!download||!upload||!status)return;
 download.disabled=upload.disabled=false;
 let busy=false;
 async function perform(task){if(busy)return;busy=true;download.disabled=upload.disabled=true;try{await task()}catch(e){status.textContent=e.message||'تعذرت العملية.'}finally{busy=false;download.disabled=upload.disabled=false}}
 download.onclick=()=>void perform(async()=>{
  save(false);if(!lists.length)throw Error('ما عندك قوائم للتصدير حتى الآن.');
  const local=new Map((await window.rajaLibrary.items()).map(i=>[i.id,i]));
  const files=Object.create(null);
  for(const list of lists)for(const i of list.items)if(i.type==='file'&&!own(files,i.libraryId)){
   const original=local.get(i.libraryId);let hash=original?.fingerprint;
   if(original&&!hashOK(hash)){const blob=await window.rajaLibrary.getBlob(original.id);if(blob)hash=await window.rajaFileFingerprint(blob)}
   files[i.libraryId]={name:original?.name||i.title,hash:hashOK(hash)?hash:null};
  }
  const exported=lists.map(l=>cleanList(l,id=>({id,mime:local.get(id)?.mime})).list),positions=Object.create(null);
  for(const l of exported){const point=cleanCheckpoint(l,own(checkpoints,l.id));if(point)positions[l.id]=point}
  const blob=new Blob([JSON.stringify({format:PACK,lists:exported,positions,selected:selectedList()?.id,files})],{type:'application/json'});
  if(blob.size>PACK_LIMIT)throw Error('النسخة أكبر من الحد المدعوم.');
  const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='raja-listening-'+new Date().toISOString().slice(0,10)+'.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
  status.textContent='تم تجهيز نسخة '+exported.length+' قوائم للتنزيل، بدون ملفات الوسائط.';
 });
 upload.onchange=()=>{const file=upload.files[0];upload.value='';if(!file)return;void perform(async()=>{
  if(file.size>PACK_LIMIT)throw Error('حجم النسخة أكبر من الحد المدعوم.');
  let data;try{data=JSON.parse(await file.text())}catch{throw Error('تعذر قراءة ملف النسخة.')}
  if(data?.format!==PACK||!Array.isArray(data.lists)||!data.lists.length||data.lists.length>50)throw Error('هذا الملف ليس نسخة قوائم صالحة من رَجْع.');
  const local=(await window.rajaLibrary.items()).filter(i=>i.type==='file'),byId=new Map(local.map(i=>[i.id,i])),byHash=new Map();
  for(const i of local){if(hashOK(i.fingerprint))byHash.set(i.fingerprint,i)}
  const existing=new Set(lists.map(l=>l.id)),prepared=[],missing=new Map();let skipped=0;
  for(const raw of data.lists){
   if(existing.has(raw?.id)){skipped++;continue}
   const restored=cleanList(raw,id=>{
    const item=own(data.files,id),hash=item?.hash;
    return hashOK(hash)?(byId.get(id)?.fingerprint===hash?byId.get(id):byHash.get(hash)):byId.get(id);
   });
   if(restored.missing.size){for(const id of restored.missing)missing.set(id,String(own(data.files,id)?.name||'ملف أصلي').slice(0,100));continue}
   existing.add(restored.list.id);prepared.push(restored.list);
  }
  const hint=missing.size?' ملفات مطلوبة: '+[...missing.values()].slice(0,4).join('، ')+(missing.size>4?'، وغيرها':'')+'. أضفها في «ملفاتي» وأعد الاستعادة.':'';
  const count=Math.min(prepared.length,50-lists.length);
  if(count===0){status.textContent=hint.trim()||(skipped?'القوائم موجودة هنا بالفعل ولم تُستبدل.':'لا تتسع المكتبة لقوائم إضافية.');return}
  if(!confirm('استعادة '+count+' قوائم دون استبدال القوائم الحالية؟'+hint)){status.textContent='أُلغيت الاستعادة. لم يتغير شيء.';return}
  const added=mergeLocalLists(prepared,data.positions,data.selected);
  status.textContent='تمت استعادة '+added+' قوائم. لم نغيّر القوائم الحالية.'+(prepared.length>added?' لم تتسع المكتبة لكل القوائم.':'')+hint;
 });};
}

window.rajaLessons={
 snapshot:()=>JSON.parse(JSON.stringify(lists)),
 listOptions:()=>lists.map(l=>({id:l.id,name:l.name})),
 selectList,
 setRepeat(value){const list=active?.list||selectedList();if(!list)return;const n=Number(value);if(![0,2,3,-1].includes(n))return;list.repeatMode=n;if(active)active.repeatIteration=1;save();if(active)installSession(active.item);tell(n===0?'التكرار متوقف.':n===-1?'تكرار مستمر؛ يمكنك الإيقاف المؤقت في أي وقت أو إلغاء التكرار.':'سيُشغّل الجزء '+n+' مرات إجمالًا.');},
 prepareParts:id=>{const list=lists.find(l=>l.id===id);if(list)return prepareParts(list)},
 playPart:(id,index)=>{const list=lists.find(l=>l.id===id);if(list)return start(list,{partIndex:index})},
 refreshLists(clearPlayback=false){tick();save(false);const status=$('lessonStatus');if(clearPlayback&&status.dataset?.playback==='true')tell('');render()},
 importLocalLists:mergeLocalLists,
 async addLibraryItem(id,options){
  const result=await window.rajaLessons.addLibraryItems([id],options);
  return {added:result.added===1,name:result.name};
 },
 async addLibraryItems(ids,{listId,newName}={}){
  if(!scope)throw Error('مكتبة هذا الجهاز غير متاحة الآن.');
  const keys=[...new Set(ids)];
  const found=new Map((await window.rajaLibrary.items()).filter(i=>['file','youtube'].includes(i.type)).map(i=>[i.id,i]));
  if(!keys.length||keys.some(id=>!found.has(id)))throw Error('أحد المقاطع المحددة لم يعد موجودًا في المكتبة.');
  const name=String(newName||'').trim().slice(0,100);
  let list=lists.find(l=>l.id===listId),created=false;
  if(!list&&listId==='new'){
   if(!name)throw Error('اكتب اسم القائمة.');
   if(lists.length>=50)throw Error('وصلت للحد الأقصى من القوائم.');
   list={id:uid(),name,items:[],partMinutes:0,minutes:30,goalMinutes:0,start:'05:00',cursor:null,day:null,openListeningVersion:23};created=true;
  }
  if(!list)throw Error('اختر قائمة موجودة.');
  const existing=new Set(list.items.map(i=>i.libraryId)),videos=new Set(list.items.filter(i=>i.type==='youtube').map(i=>i.videoId)),additions=[];
  for(const id of keys){
   const item=found.get(id);
   if(existing.has(id)||item.type==='youtube'&&videos.has(item.videoId))continue;
   existing.add(id);if(item.type==='youtube')videos.add(item.videoId);
   additions.push({id:uid(),type:item.type,libraryId:id,videoId:item.videoId,mime:item.mime,title:item.name,addedAt:Date.now()});
  }
  if(list.items.length+additions.length>500)throw Error('المقاطع المحددة تتجاوز حد القائمة (500 مقطع).');
  if(!additions.length)return {added:0,skipped:keys.length,name:list.name};
  if(created)lists.push(list);
  // Keep this one storage write and do not move, copy, or play any media.
  const before=list.items.length;list.items.push(...additions);
  if(!save()){list.items.length=before;if(created)lists.pop();save(false);throw Error('تعذر الحفظ. تحقق من مساحة الجهاز.')}
  render();return {added:additions.length,skipped:keys.length-additions.length,name:list.name};
 },
 state(){
  const list=active?.list||selectedList();
  if(!list)return null;
  const day=listeningDay(list),saved=checkpointFor(list),item=active?.item||startTrack(list);
  const current=list.progress?.[item?.id];
  const plan=active?active.plan:trackSort(list)==='manual'?planFor(list):null,p=plan?partPoint(list,plan,item?.id,active?position():saved?.position??list.cursor?.offset??0,active?.partIndex??null):null;
  const sourceOrder=plan?list.items:orderedTracks(list),index=sourceOrder.indexOf(item)+1;
  return {repeatMode:repeatMode(list),repeatIteration:active?.repeatIteration||saved?.repeatIteration||1,preparing:partJobs.has(list.id),totalDuration:plan?.total||0,segmented:!!p,partMinutes:partMinutes(list),sourceTitle:item?.title||'',sourceIndex:index,sourceCount:list.items.length,listId:list.id,name:list.name,title:p?'الجزء '+(p.index+1)+' — '+(item?.title||list.name):item?.title||'أضف مقاطعك إلى القائمة',index:p?p.index+1:index,count:p?plan.count:list.items.length,
   minutes:goal(list),start:list.start,position:p?p.position:active?position():saved?.position??list.cursor?.offset??0,duration:p?p.duration:active?duration():saved?.duration||current?.duration||0,
   elapsed:day.listened,goalReached:!!goal(list)&&day.listened>=goal(list)*60,resumable:!active&&!!saved,libraryId:active?.item?.libraryId||null,inline:!!active?.inline,
   playing:!!active&&!active.done&&(media?!media.paused:yt?.getPlayerState?.()===1),
   picture:!!active&&(active.item.type==='youtube'||media===video),active:!!active,done:active?!!active.done:!!saved?.done};
 },
 async toggle(){
  if(!active){const list=selectedList();if(list?.items.length)return start(list);window.rajaSwitchTab?.('organizer');tell('أنشئ قائمة وأضف دروسك أولًا.');return}
  if(active.done||media?.paused||yt?.getPlayerState?.()===2)return resume();pause();
 },
 replay(){if(active)return start(active.list,{...(active.plan?{partIndex:active.partIndex}:{itemId:active.item.id,at:0}),inline:active.inline});const list=selectedList();if(list)return start(list,{replay:true})},
 seek:seekTo,seekBy,
 async step(direction){
  if(transition)return;
  const list=active?.list||selectedList();if(!list?.items.length)return;
  if(active?.inline){try{return await window.rajaLibraryPlayerNavigation?.play(active.item.libraryId,direction>0?1:-1)}catch(e){fail(e);return}}
  const plan=active?active.plan:trackSort(list)==='manual'?planFor(list):null;
  if(plan){const saved=checkpointFor(list),p=partPoint(list,plan,active?.item.id||saved?.itemId||list.cursor?.id,active?position():saved?.position??list.cursor?.offset??0,active?.partIndex??null);const next=p.index+(direction>0?1:-1);if(next>=0&&next<plan.count)return start(list,{partIndex:next});if(direction<0)return start(list,{partIndex:0});tell('أنت عند آخر جزء في القائمة.');return}
  const item=active?.item||startTrack(list),next=neighbor(list,item,direction>0?1:-1);
  if(next)return start(list,{itemId:next.id,at:0});
  if(direction<0)return start(list,{itemId:item.id,at:0});
  tell('أنت عند آخر مقطع في القائمة.');
 },
 stop,
 async playLibraryItem(item,{inline=false,restart=false}={}){
  const same=i=>i.libraryId===item.id;
  if(!restart&&active&&!active.done&&same(active.item)&&(!inline||active.inline)){
   if(!inline)window.rajaRecorderHome?.();
   if(media?.paused||yt?.getPlayerState?.()===2)return resume();
   return;
  }
  const savedIn=list=>{const point=checkpointFor(list);return !restart&&point&&!point.done&&(!point.duration||point.position<point.duration-.025)&&list.items.some(i=>i.id===point.itemId&&same(i))};
  const inLists=lists.filter(l=>l.items.some(same)),selected=selectedList();
  if(selected?.id==='preview-'+item.id&&savedIn(selected))return start(selected,{inline});
  // Keep each list's progress separate. Prefer the selected list, then a list with a bookmark.
  const found=inLists.find(l=>l.id===selected?.id)||inLists.find(savedIn)||inLists[0];
  if(found){
   if(savedIn(found))return start(found,{inline});
   const track=found.items.find(same),progress=found.progress?.[track.id],p=Number(progress?.position);
   const at=!restart&&!progress?.completed&&Number.isFinite(p)&&p>=0&&(!progress?.duration||p<progress.duration-.025)?p:0;
   return start(found,{itemId:track.id,at,inline});
  }
  const list={id:'preview-'+item.id,name:'ملفاتي',minutes:720,start:'05:00',items:[{id:item.id,type:item.type,libraryId:item.id,videoId:item.videoId,mime:item.mime,title:item.name}]};
  return start(list,{inline});
 }
};

$('lessonPause').onclick=()=>{if(media?.paused||yt?.getPlayerState?.()===2)void resume();else pause()};
$('lessonReplay').onclick=()=>void window.rajaLessons.replay();
$('lessonStop').onclick=stop;
$('lessonCreate').onsubmit=async e=>{
 e.preventDefault();if(!scope)return;
 const name=$('lessonName').value.trim(),minutes=Number($('lessonMinutes').value),start=$('lessonStart').value;
 if(!name||!Number.isInteger(minutes)||minutes<0||minutes>720||!/^\d{2}:\d{2}$/.test(start))return;
 if(lists.length>=50)return tell('الحد الأقصى 50 قائمة دروس.',true);
 if(($('lessonFiles')?.files?.length||0)>500)return tell('الحد الأقصى 500 مقطع لكل قائمة.',true);
 const partSize=Number($('lessonPartMinutes')?.value??30);if(!Number.isInteger(partSize)||partSize<0||partSize>720)return;
 const created={id:uid(),name,partMinutes:partSize,minutes:minutes||30,goalMinutes:minutes,openListeningVersion:23,start,items:[],cursor:null,day:null};lists.push(created);
 if(!active){selectedId=created.id;try{localStorage.setItem(scope+':selected',selectedId)}catch{}}
 if(save()){
  const chosen=[...($('lessonFiles')?.files||[])];$('lessonName').value='';window.rajaShowListForm?.(false);render();
  if(chosen.length){try{const result=await window.rajaLibrary.importFiles(chosen.slice(0,500).sort((a,b)=>a.name.localeCompare(b.name,'ar',{numeric:true})),{onProgress:message=>tell(message)});for(const i of result.items.sort((a,b)=>a.name.localeCompare(b.name,'ar',{numeric:true})))created.items.push({id:uid(),type:'file',libraryId:i.id,mime:i.mime,title:i.name,addedAt:Date.now()});save();render();if(partMinutes(created))await prepareParts(created);tell('أُنشئت القائمة وأُضيفت '+result.items.length+' مقاطع. '+(result.skipped?'تم تخطي '+result.skipped+' ملفات مكررة. ':'')+result.errors.join(' '),!!result.errors.length)}catch(e){tell(e.message,true)}finally{$('lessonFiles').value=''}}
  else tell('أُنشئت القائمة. أضف المقاطع أو اخترها من ملفاتي.');
 }
};
window.addEventListener('raja-other-playback',()=>stop());
$('player').addEventListener('play',()=>{if(active)stop()});
window.addEventListener('raja-library-change',()=>void reloadLibrary());
window.addEventListener('pagehide',()=>{tick();save()});
window.addEventListener('pageshow',()=>{if(media&&!media.paused)activateAudioSession(true)});
document.addEventListener('visibilitychange',()=>{
 if(document.hidden&&active?.item.type==='youtube')pause();
 if(!document.hidden&&media&&!media.paused)activateAudioSession(true);
 // Do not pause native media on lock or while switching applications.
 tick();save();
});
window.addEventListener('storage',e=>{
 if(e.key!==scope)return;
 stop(false);try{lists=JSON.parse(e.newValue||'[]');render();tell('تم تحديث القوائم من نافذة أخرى.')}catch{}
});
window.rajaLessonsReady=(async()=>{
 const auth=await window.rajaAuthReady;
 if(auth?.configured&&!auth.user?.id&&!auth.guestAllowed)return;
 scope='raja-lessons-v1-'+(auth?.user?.id?auth.user.id:'local');
 try{const modes=JSON.parse(localStorage.getItem(scope+':track-sorts')||'{}');for(const [id,mode] of Object.entries(modes))if(safeId(id)&&core.mediaSortOptions.some(([value])=>value===mode))trackSortModes.set(id,mode)}catch{}
 try{selectedId=localStorage.getItem(scope+':selected')||'';const stored=JSON.parse(localStorage.getItem(scope+':positions')||'{}');if(stored&&typeof stored==='object'&&!Array.isArray(stored))checkpoints=stored}catch{}
 try{const stored=JSON.parse(localStorage.getItem(scope)||'[]');if(Array.isArray(stored))lists=stored}catch{tell('تعذر قراءة القوائم السابقة.',true)}
 for(const list of lists){if(!Number.isFinite(list.partMinutes))list.partMinutes=30;if(!Number.isFinite(list.goalMinutes))list.goalMinutes=0;list.progress||={};const saved=checkpointFor(list);if(list.openListeningVersion!==23){if(saved)saved.done=false;list.openListeningVersion=23;}if(saved)list.progress[saved.itemId]||={position:saved.position,duration:saved.duration||0,completed:!!saved.done};}
 bindLessonBackup();await reloadLibrary();const chosen=selectedList();if(chosen?.items.length&&partMinutes(chosen)&&!planFor(chosen))void prepareParts(chosen).catch(e=>tell(e.message,true));
 const importButton=$('importGuestLibrary');
 if(auth?.user?.id&&importButton){
  importButton.hidden=false;
  importButton.onclick=async()=>{
   if(!confirm('إضافة الملفات والقوائم المحفوظة في مكتبة الضيف على هذا الجهاز إلى حسابك هنا فقط؟ لن تُرفع أو تُزامن.'))return;
   importButton.disabled=true;
   try{
    const count=await window.rajaLibrary.importGuest();
    const guest=JSON.parse(localStorage.getItem('raja-lessons-v1-local')||'[]');
    let points={};try{points=JSON.parse(localStorage.getItem('raja-lessons-v1-local:positions')||'{}')}catch{}
    const listsAdded=window.rajaLessons.importLocalLists(guest,points,localStorage.getItem('raja-lessons-v1-local:selected'));
    await reloadLibrary();
    const message='تم فحص '+count+' عناصر وإضافة '+listsAdded+' قوائم من مكتبة هذا الجهاز. لا توجد مزامنة سحابية.';
    tell(message);if($('localStatus'))$('localStatus').textContent=message;
   }catch(e){const message=e.message||'تعذر استيراد مكتبة الضيف.';tell(message,true);if($('localStatus'))$('localStatus').textContent=message;}
   finally{importButton.disabled=false}
  };
 }
})().catch(e=>tell(e.message,true));
})();
