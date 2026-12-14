const {chromium}=require('playwright'),assert=require('node:assert/strict'),{spawn}=require('node:child_process'),path=require('node:path');
(async()=>{
 const base='http://127.0.0.1:8788/',server=spawn('python3',['-m','http.server','8788','--bind','127.0.0.1'],{cwd:path.join(__dirname,'..'),stdio:'ignore'});let browser;
 try{
  await new Promise(r=>setTimeout(r,500));browser=await chromium.launch({headless:true});const page=await browser.newPage({viewport:{width:375,height:650},serviceWorkers:'block'}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/api/auth/me',r=>r.fulfill({json:{configured:false,user:null}}));
  await page.addInitScript(()=>{
   if(sessionStorage.getItem('playlist-panel-fixture'))return;
   sessionStorage.setItem('playlist-panel-fixture','1');
   const k='raja-lessons-v1-local',list=(id,name,items)=>({id,name,items,openListeningVersion:23,start:'05:00',minutes:30,goalMinutes:0,partMinutes:0,progress:{}});
   const empty=list('empty','عمدة الأحكام',[]),ready=list('ready','دروس الفقه',[{id:'track',type:'youtube',title:'الدرس الثاني',videoId:'aqz-KE-bpKQ'}]),missing=list('missing','ملفات مفقودة',[{id:'ghost',type:'file',title:'ملف سابق',libraryId:'synthetic-missing'}]);
   localStorage.setItem(k,JSON.stringify([empty,ready,missing]));localStorage.setItem(k+':selected','empty');
   localStorage.setItem(k+':positions',JSON.stringify({empty:{itemId:'old',position:271},ready:{itemId:'track',position:0},missing:{itemId:'ghost',position:15}}));
  });
  await page.goto(base);await page.evaluate(()=>window.rajaLessonsReady);
  await page.locator('#recorderMenu').click();
  const empty=page.locator('[data-lesson-list=empty]'),ready=page.locator('[data-lesson-list=ready]'),missing=page.locator('[data-lesson-list=missing]');
  assert.equal(await page.getByRole('heading',{name:'قوائم الاستماع',exact:true}).count(),1);
  assert.equal(await page.locator('#lessonCreatePanel').isVisible(),false);
  assert.ok((await empty.boundingBox()).y<285);
  assert.equal(await empty.locator('.lesson-card-actions button').count(),1);
  assert.match(await empty.innerText(),/ما أضفت مقاطع/);assert.doesNotMatch(await empty.innerText(),/4:31|تشغيل القائمة/);
  await empty.getByRole('button',{name:'أضف مقاطع',exact:true}).click();assert.equal(await empty.locator('input[type=file]').isVisible(),true);
  assert.equal(await ready.getByRole('button',{name:'كمّل من 0:00',exact:true}).isVisible(),true);
  await missing.getByRole('button',{name:'راجع الملفات',exact:true}).click();
  assert.equal(await missing.locator('.lesson-tracks').evaluate(e=>e.open),true);
  await page.locator('#lessonNewList').click();assert.equal(await page.locator('#lessonCreatePanel').isVisible(),true);
  await page.locator('#lessonCancelList').click();assert.equal(await page.locator('#lessonCreatePanel').isVisible(),false);
  assert.equal(await page.locator('#manageContent>#rajaFooter').count(),1);
  assert.equal(await page.getByRole('button',{name:'سجل التنزيلات',exact:true}).isVisible(),false);
  await page.locator('.management-tabs [data-tab-button=files]').click();assert.equal(await page.locator('#libraryHeading').isVisible(),true);
  await page.locator('.management-tabs [data-tab-button=search]').click();await page.getByRole('button',{name:'سجل التنزيلات',exact:true}).click();
  assert.equal(await page.getByRole('heading',{name:'سجل التنزيلات',exact:true}).isVisible(),true);
  assert.equal(await page.locator('.management-tabs [data-tab-button=search]').getAttribute('aria-current'),'page');
  await page.getByRole('button',{name:'العودة للتحميل',exact:true}).click();
  await page.locator('#recorderBack').click();assert.equal(await page.locator('main>#rajaFooter').count(),1);
  assert.deepEqual(errors,[]);console.log('PASS compact phone playlist, empty/missing/00:00 cards, disclosure, file/download tabs and footer return');
 }finally{await browser?.close();server.kill()}
})().catch(e=>{console.error(e);process.exitCode=1});
