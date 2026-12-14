const {chromium}=require('playwright'),assert=require('node:assert/strict'),{spawn}=require('node:child_process'),fs=require('node:fs'),path=require('node:path');
const wav=(name,n)=>{const b=Buffer.alloc(16044);b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(8000,24);b.writeUInt32LE(16000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(b.length-44,40);b.writeInt16LE(n,44);return {name,mimeType:'audio/wav',buffer:b}};
const first=wav('01-alpha.wav',1),second=wav('02-beta.wav',2),base=process.env.RAJA_BACKUP_TEST_URL||'http://127.0.0.1:8787/';
(async()=>{
 const server=process.env.RAJA_BACKUP_TEST_URL?null:spawn('python3',['-m','http.server','8787','--bind','127.0.0.1'],{cwd:path.join(__dirname,'..'),stdio:'ignore'});let browser;
 try{
  if(server)await new Promise(r=>setTimeout(r,600));
  browser=await chromium.launch({headless:true});const errors=[];
  const setup=async viewport=>{const page=await browser.newPage({viewport,serviceWorkers:'block',acceptDownloads:true});let account=null;
   page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
   await page.route('**/api/auth/me',r=>r.fulfill({json:{configured:!!account,user:account?{id:account,name:'اختبار'}:null}}));
   await page.goto(base);await page.evaluate(()=>window.rajaLessonsReady);
   const switchAccount=async id=>{account=id;await page.reload();await page.evaluate(()=>window.rajaLessonsReady)};
   return {page,switchAccount};
  };
  const {page:p,switchAccount}=await setup({width:390,height:844});
  await p.getByRole('button',{name:'أضف أول درس',exact:true}).click();await p.locator('#lessonName').fill('دروس تجريبية');
  await p.locator('#lessonPartMinutes').fill('0');await p.locator('#lessonFiles').setInputFiles([first,second]);await p.locator('#lessonCreate button[type=submit]').click();
  await p.locator('.lesson-row').nth(1).waitFor({state:'attached'});
  // Exact boundary: the old cursor still points to the end of file one.
  const guest=await p.evaluate(()=>{const key='raja-lessons-v1-local',l=JSON.parse(localStorage.getItem(key))[0];return l});
  await p.addInitScript(l=>{if(sessionStorage.getItem('test-boundary'))return;sessionStorage.setItem('test-boundary','1');const key='raja-lessons-v1-local';l.cursor={id:l.items[0].id,offset:1};
   localStorage.setItem(key,JSON.stringify([l]));localStorage.setItem(key+':selected',l.id);
   localStorage.setItem(key+':positions',JSON.stringify({[l.id]:{listId:l.id,itemId:l.items[1].id,position:0,duration:0,done:false}}));
  },guest);
  await p.reload();await p.getByRole('button',{name:'كمّل من حيث توقفت',exact:true}).waitFor();assert.match(await p.locator('#recorderTitle').textContent(),/beta/);
  await switchAccount('test-raja');await p.locator('#recorderMenu').click();await p.locator('[data-tab-button=files]').click();await p.locator('#importGuestLibrary').click();await p.locator('#lessonStatus').filter({hasText:'إضافة 1'}).waitFor({state:'attached'});
  await p.locator('#recorderBack').click();await p.getByRole('button',{name:'كمّل من حيث توقفت',exact:true}).waitFor();assert.match(await p.locator('#recorderTitle').textContent(),/beta/);
  await p.addInitScript(l=>{if(sessionStorage.getItem('test-collision'))return;sessionStorage.setItem('test-collision','1');const key='raja-lessons-v1-test-raja';localStorage.setItem(key+':positions',JSON.stringify({[l.id]:{listId:l.id,itemId:l.items[0].id,position:.42,duration:1,done:false}}));},guest);
  // Stage the collision on document initialization, after the prior page has saved.
  await p.reload();await p.evaluate(()=>window.rajaLessonsReady);await p.locator('#recorderMenu').click();await p.locator('[data-tab-button=files]').click();await p.locator('#importGuestLibrary').click();await p.locator('#lessonStatus').filter({hasText:'إضافة 0'}).waitFor({state:'attached'});
  assert.equal(await p.evaluate(()=>window.rajaLessons.state().position),.42);
  await p.locator('[data-tab-button=settings]').click();
  const dl=p.waitForEvent('download');await p.locator('#rajaExportLessons').click();const file=await dl;
  const bytes=fs.readFileSync(await file.path());const parsed=JSON.parse(bytes);
  assert.equal(parsed.lists.length,1);assert.equal(parsed.positions[guest.id].position,.42);assert.ok(Object.values(parsed.files).every(f=>f.hash));
  const {page:q,switchAccount:switchRestore}=await setup({width:1360,height:900});await switchRestore('test-raja-restore');q.setDefaultTimeout(8000);
  await q.locator('#recorderMenu').click();await q.locator('[data-tab-button=settings]').click();
  const restore=()=>q.locator('#rajaRestoreLessons').setInputFiles({name:'raja.json',mimeType:'application/json',buffer:bytes});
  await restore();await q.waitForFunction(()=>document.querySelector('#rajaBackupStatus').textContent.length>0);assert.match(await q.locator('#rajaBackupStatus').textContent(),/ملفات مطلوبة/);assert.equal(await q.evaluate(()=>window.rajaLessons.snapshot().length),0);
  await q.locator('[data-tab-button=files]').click();await q.locator('#localImport').setInputFiles([{...first,name:'renamed-one.wav'},{...second,name:'renamed-two.wav'}]);await q.waitForFunction(async()=> (await window.rajaLibrary.items()).length===2);
  await q.locator('[data-tab-button=settings]').click();await restore();await q.locator('#rajaBackupStatus').filter({hasText:'تمت استعادة 1'}).waitFor();
  await restore();await q.locator('#rajaBackupStatus').filter({hasText:'موجودة هنا بالفعل'}).waitFor();
  await q.locator('#recorderBack').click();await q.getByRole('button',{name:'كمّل من حيث توقفت',exact:true}).click();await q.waitForFunction(()=>document.querySelector('#lessonAudio').currentTime>=.42);
  assert.equal(await q.locator('#ssAutoRedirect').isChecked(),false);assert.deepEqual(errors,[]);
  console.log('PASS mobile first lesson, resume at 00:00, guest merge, collision preservation, local backup, missing files, fingerprints across profiles, playback after restore, external opt-in');
 }finally{await browser?.close();server?.kill()}
})().catch(e=>{console.error(e);process.exitCode=1});
