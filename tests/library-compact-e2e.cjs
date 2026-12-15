const {chromium}=require('playwright'),assert=require('node:assert/strict'),{spawn}=require('node:child_process'),path=require('node:path');
function wav(seconds){const b=Buffer.alloc(44+16000*seconds);b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(8000,24);b.writeUInt32LE(16000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(b.length-44,40);return b}
(async()=>{
 const base='http://127.0.0.1:8793/',server=spawn('python3',['-m','http.server','8793','--bind','127.0.0.1'],{cwd:path.join(__dirname,'..'),stdio:'ignore'});let browser;
 try{
  await new Promise(r=>setTimeout(r,500));browser=await chromium.launch({headless:true});
  const p=await browser.newPage({viewport:{width:360,height:720},serviceWorkers:'block',acceptDownloads:true}),errors=[];
  p.setDefaultTimeout(9000);p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/api/auth/me',r=>r.fulfill({json:{configured:false,user:null}}));
  await p.route('https://www.youtube.com/iframe_api',r=>r.fulfill({contentType:'text/javascript',body:`window.YT={Player:function(host,o){this.playVideo=()=>window.testYouTube=o.videoId;this.seekTo=()=>{};this.getPlayerState=()=>1;this.pauseVideo=()=>{};this.destroy=()=>{};setTimeout(()=>o.events.onReady({target:this}),0)}};window.onYouTubeIframeAPIReady?.();`}));
  await p.goto(base);await p.evaluate(()=>window.rajaLessonsReady);
  const files=async()=>{await p.locator('#recorderMenu').click();await p.locator('.management-tabs [data-tab-button=files]').click();};
  const audio=p.locator('#lessonAudio'),rows=p.locator('#localItems .lib-item'),menu=p.locator('#libraryItemMenu');
  await files();await p.locator('#localImport').setInputFiles([1,2,3].map(i=>({name:(i===1?'تجربة-مقطع-اسم-طويل-لا-ينتقل-إلى-سطر-ثان-':'تجربة-')+i+'.wav',mimeType:'audio/wav',buffer:wav(12+i)})));
  await p.waitForFunction(()=>document.querySelectorAll('#localItems .lib-item').length===3);
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),360);
  for(const row of await rows.all())assert.equal(await row.evaluate(x=>getComputedStyle(x).flexWrap),'nowrap');
  await rows.first().locator('[data-file-play]').click();await audio.waitFor();await p.waitForFunction(()=>document.querySelector('#lessonAudio').currentTime>0);
  assert.equal(await p.locator('#recorderScreen').isVisible(),true);
  await files();await rows.first().locator('.lib-options').click();await menu.waitFor();
  assert.equal(await menu.getByRole('button',{name:'حفظ في الملفات',exact:true}).isVisible(),true);
  const downloaded=p.waitForEvent('download');await menu.getByRole('button',{name:'حفظ في الملفات',exact:true}).click();await downloaded;
  await p.getByRole('button',{name:'تحديد الكل',exact:true}).click();assert.equal(await p.locator('#localItems input:checked').count(),3);
  await p.locator('#localSearch').fill('مقطع-اسم-طويل');await rows.first().waitFor();await p.waitForFunction(()=>document.querySelectorAll('#localItems input:checked').length===1);
  await p.locator('#localSearch').fill('');await p.waitForFunction(()=>document.querySelectorAll('#localItems .lib-item').length===3);
  await p.getByRole('button',{name:'تحديد الكل',exact:true}).click();await p.locator('#libraryBatchAdd').click();
  await p.locator('#libraryPlaylistName').fill('القائمة المحددة');
  await p.locator('#libraryPlaylistForm [type=submit]').click();await p.locator('#libraryPlaylistDialog').waitFor({state:'hidden'});
  assert.equal(await p.evaluate(()=>window.rajaLessons.snapshot()[0].items.length),3);
  assert.equal(await p.evaluate(async()=>(await window.rajaLibrary.items()).length),3,'adding never duplicates local media');
  await p.locator('.management-tabs [data-tab-button=search]').click();
  await p.locator('#url').fill('https://www.youtube.com/watch?v=SGG1VZg3dP4');
  assert.equal(await p.evaluate(()=>window.rajaSaveCurrentLink()),true);
  await p.locator('.management-tabs [data-tab-button=files]').click();await rows.first().locator('.lib-options').click();
  assert.equal(await menu.getByRole('button',{name:'حفظ في الملفات',exact:true}).count(),0);await p.locator('#libraryMenuClose').click();
  await rows.first().locator('[data-file-play]').click();await p.waitForFunction(()=>window.testYouTube==='SGG1VZg3dP4');
  assert.equal(await p.locator('#recorderScreen').isVisible(),true);await files();
  await p.locator('#librarySelectAll').click();p.once('dialog',d=>d.dismiss());await p.locator('#libraryBatchDelete').click();assert.equal(await rows.count(),4);
  p.once('dialog',d=>d.accept());await p.locator('#libraryBatchDelete').click();await p.waitForFunction(()=>document.querySelectorAll('#localItems .lib-item').length===0);
  assert.equal(await p.evaluate(async()=>(await window.rajaLibrary.items()).length),0);assert.deepEqual(errors,[]);
  console.log('PASS compact rows, direct main player WAV and YouTube, file actions, visible selection, atomic batch list and confirmed deletion');
 }finally{await browser?.close();server.kill()}
})().catch(e=>{console.error(e);process.exitCode=1});
