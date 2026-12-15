const {chromium}=require('playwright'),assert=require('node:assert/strict'),{spawn}=require('node:child_process'),path=require('node:path');
(async()=>{
 const base='http://127.0.0.1:8767/',server=spawn('python3',['-m','http.server','8767','--bind','127.0.0.1'],{cwd:path.join(__dirname,'..'),stdio:'ignore'});let browser;
 try{
  await new Promise(r=>setTimeout(r,500));browser=await chromium.launch({headless:true});
  const create=async({legacy=false,account=null}={})=>{
   const ctx=await browser.newContext({viewport:{width:390,height:844}}),p=await ctx.newPage(),errors=[],calls=[];
   p.on('pageerror',e=>errors.push(e.message));p.on('request',r=>{if(r.url().includes('/api/auth/'))calls.push(new URL(r.url()).pathname)});
   await p.route('**/api/auth/**',r=>r.fulfill({json:{configured:true,user:account&&{id:account},methods:{password:true}}}));
   if(legacy)await p.addInitScript(()=>{
    if(localStorage.getItem('synthetic-legacy-fixture'))return;
    localStorage.setItem('synthetic-legacy-fixture','1');
    const list=(id,name)=>[{id,name,items:[],partMinutes:0,goalMinutes:0,start:'05:00'}];
    localStorage.setItem('raja-lessons-v1-account-owner',JSON.stringify(list('owner','محفوظ محليًا')));
    localStorage.setItem('raja-lessons-v1-account-other',JSON.stringify(list('other','لا تعرض هذه القائمة')));
    localStorage.setItem('raja-lessons-v1-local',JSON.stringify(list('guest','مكتبة الجهاز')));
   });
   await p.goto(base);await p.evaluate(()=>window.rajaLessonsReady);return {ctx,p,errors,calls};
  };
  const fresh=await create();
  await fresh.p.locator('#recorderMenu').click();await fresh.p.locator('[data-tab-button=settings]').click();
  assert.equal(await fresh.p.locator('input[type=password],#contactAuth,#passwordAuth,#rajaAuthGate,#rajaAccount').count(),0);
  assert.match(await fresh.p.locator('[data-tab-panel=settings]').innerText(),/يعمل بدون حساب/);
  assert.equal(await fresh.p.locator('#rajaExportLessons').isVisible(),true);assert.equal(await fresh.p.locator('#rajaExportLessons').isEnabled(),true);
  await fresh.p.waitForFunction(()=>!!navigator.serviceWorker.controller);
  await fresh.ctx.setOffline(true);
  await fresh.p.reload();await fresh.p.evaluate(()=>window.rajaLessonsReady);
  await fresh.p.locator('#recorderMenu').click();await fresh.p.locator('[data-tab-button=files]').click();
  assert.equal(await fresh.p.locator('#localImport').isEnabled(),true);
  assert.deepEqual(fresh.calls,[]);assert.deepEqual(fresh.errors,[]);
  await fresh.ctx.close();

  const wrong=await create({legacy:true,account:'account-unrelated'});
  assert.deepEqual(await wrong.p.evaluate(()=>window.rajaLessons.snapshot().map(l=>l.id)),['guest']);
  assert.deepEqual(wrong.calls,['/api/auth/me']);assert.deepEqual(wrong.errors,[]);await wrong.ctx.close();
  const owner=await create({legacy:true,account:'account-owner'});
  assert.deepEqual(await owner.p.evaluate(()=>window.rajaLessons.snapshot().map(l=>l.id)),['owner']);
  await owner.p.waitForFunction(()=>!!navigator.serviceWorker.controller);
  await owner.ctx.setOffline(true);
  await owner.p.reload();await owner.p.evaluate(()=>window.rajaLessonsReady);
  assert.deepEqual(await owner.p.evaluate(()=>window.rajaLessons.snapshot().map(l=>l.id)),['owner']);
  assert.equal(await owner.p.evaluate(()=>localStorage.getItem('raja-lessons-v1-local')!==null),true);
  assert.deepEqual(owner.calls,['/api/auth/me']);assert.deepEqual(owner.errors,[]);
  console.log('PASS no account UI or auth requests on a fresh device, offline launch and local backup, existing signed-in library retained offline, unrelated legacy libraries never opened');
 }finally{await browser?.close();server.kill()}
})().catch(e=>{console.error(e);process.exitCode=1});
