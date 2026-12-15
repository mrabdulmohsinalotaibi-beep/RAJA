const {chromium}=require('playwright'),assert=require('node:assert/strict'),{spawn}=require('node:child_process'),path=require('node:path');
const wav=()=>{const b=Buffer.alloc(16044);b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(8000,24);b.writeUInt32LE(16000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(b.length-44,40);return b};
(async()=>{
 const base='http://127.0.0.1:8789/',server=spawn('python3',['-m','http.server','8789','--bind','127.0.0.1'],{cwd:path.join(__dirname,'..'),stdio:'ignore'});let browser;
 try{
  await new Promise(r=>setTimeout(r,500));browser=await chromium.launch({headless:true});
  const p=await browser.newPage({viewport:{width:375,height:650},serviceWorkers:'block',acceptDownloads:true}),errors=[];
  p.setDefaultTimeout(9000);p.on('pageerror',e=>errors.push(e.message));await p.route('**/api/auth/me',r=>r.fulfill({json:{configured:false,user:null}}));
  await p.route('**/demo.wav',r=>r.fulfill({contentType:'audio/wav',body:wav()}));
  await p.goto(base);await p.evaluate(()=>window.rajaLessonsReady);
  assert.equal(await p.locator('#recorderForward10').isVisible(),false);assert.equal(await p.locator('.recorder-summary').isVisible(),false);assert.equal(await p.locator('#recorderGoal').isVisible(),false);
  await p.getByRole('button',{name:'أضف أول درس',exact:true}).click();assert.equal(await p.locator('#lessonName').isVisible(),true);
  await p.locator('#lessonCancelList').click();await p.locator('.management-tabs [data-tab-button=files]').click();
  assert.equal(await p.locator('#addToLibrary').count(),0);
  await p.locator('#localImport').setInputFiles({name:'درس-اختباري.wav',mimeType:'audio/wav',buffer:wav()});
  const add=async()=>{await p.locator('#localItems .lib-options').click();await p.locator('#libraryItemMenu').getByRole('button',{name:'أضف إلى قائمة',exact:true}).click()},form=p.locator('#libraryPlaylistForm');
  await add();await form.locator('#libraryPlaylistName').fill('فقه تجريبي');await form.getByRole('button',{name:'إضافة',exact:true}).click();
  await p.locator('#localStatus').filter({hasText:'أُضيف إلى'}).waitFor();
  const data=await p.evaluate(async()=>({local:(await window.rajaLibrary.items()).length,lists:window.rajaLessons.snapshot()}));
  assert.equal(data.local,1);assert.equal(data.lists.length,1);assert.equal(data.lists[0].items.length,1);
  await add();await form.getByRole('button',{name:'إضافة',exact:true}).click();
  await p.locator('#localStatus').filter({hasText:'موجود بالفعل'}).waitFor();
  assert.equal(await p.evaluate(()=>window.rajaLessons.snapshot()[0].items.length),1);
  await p.locator('#recorderBack').click();await p.locator('#recorderForward10').waitFor();assert.equal(await p.locator('.recorder-summary').isVisible(),true);
  await p.locator('#recorderMenu').click();await p.locator('.management-tabs [data-tab-button=search]').click();
  assert.equal(await p.locator('#browseMedia').count(),0);
  await p.locator('#url').fill(base+'demo.wav');assert.equal(await p.locator('#formatChooser').isVisible(),false);
  await p.locator('#watchLink').click();await p.locator('#player').waitFor({state:'visible'});
  await p.locator('#check').click();await p.locator('#formatChooser').waitFor({state:'visible'});
  const dl=p.waitForEvent('download');await p.locator('#formatDownload').click();await dl;
  await p.getByRole('button',{name:'سجل التنزيلات',exact:true}).click();await p.locator('#recentDownloads').filter({hasText:'أُرسل للتنزيل'}).waitFor();
  await p.locator('.management-tabs [data-tab-button=settings]').click();
  const backup=p.locator('#rajaExportLessons');assert.equal(await backup.isVisible(),true);assert.equal(await p.locator('#installHelp').isVisible(),false);
  assert.match(await p.locator('#rajaLocalSection').textContent(),/هذا الجهاز/);assert.deepEqual(errors,[]);
  const ordinary=await browser.newPage({viewport:{width:393,height:852},serviceWorkers:'block'});
  const installed=await browser.newPage({viewport:{width:393,height:852},serviceWorkers:'block'});
  await installed.addInitScript(()=>Object.defineProperty(navigator,'standalone',{value:true}));
  for(const phone of [ordinary,installed]){
   await phone.route('**/api/auth/me',r=>r.fulfill({json:{configured:false,user:null}}));
   await phone.goto(base);
  }
  const headerY=phone=>phone.locator('.raja-top').evaluate(el=>el.getBoundingClientRect().y);
  const badge=phone=>phone.locator('.raja-logo').evaluate(el=>({y:el.getBoundingClientRect().y,filter:getComputedStyle(el).filter}));
  assert.equal(await installed.locator('html').getAttribute('data-ios-standalone'),'');
  assert.equal(await ordinary.locator('html').getAttribute('data-ios-standalone'),null);
  assert.equal(await headerY(installed)-await headerY(ordinary),28);
  const a=await badge(ordinary),b=await badge(installed);
  assert.deepEqual(b,{y:a.y+28,filter:'none'});
  await installed.locator('#recorderMenu').click();
  await installed.locator('.management-tabs [data-tab-button=files]').click();
  assert.equal(await installed.locator('#localImport').isEnabled(),true);
  await installed.locator('#recorderBack').click();
  for(const phone of [ordinary,installed])await phone.setViewportSize({width:375,height:640});
  assert.equal(await headerY(installed)-await headerY(ordinary),22);
  for(const phone of [ordinary,installed])await phone.setViewportSize({width:852,height:393});
  assert.equal(await headerY(installed),await headerY(ordinary),'no band in landscape');
  console.log('PASS empty player, add library file to new and existing lists without copying or duplication, explicit link actions and history, account/local backup order, standalone iPhone band only in portrait');
 }finally{await browser?.close();server.kill()}
})().catch(e=>{console.error(e);process.exitCode=1});
