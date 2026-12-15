const {chromium}=require('playwright'),assert=require('node:assert/strict'),{spawn}=require('node:child_process'),path=require('node:path');
function wav(n){const b=Buffer.alloc(44+8000*2*n);b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(8000,24);b.writeUInt32LE(16000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(b.length-44,40);return b}
(async()=>{
 const server=spawn('python3',['-m','http.server','8792','--bind','127.0.0.1'],{cwd:path.join(__dirname,'..'),stdio:'ignore'});let browser;
 try{
  await new Promise(r=>setTimeout(r,500));browser=await chromium.launch({headless:true});
  const p=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'}),errors=[];
  p.setDefaultTimeout(8000);p.on('pageerror',e=>errors.push(e.message));await p.route('**/api/auth/me',r=>r.fulfill({json:{configured:false,user:null}}));
  await p.goto('http://127.0.0.1:8792');await p.evaluate(()=>window.rajaLessonsReady);
  const openFiles=async()=>{await p.locator('#recorderMenu').click();await p.locator('.management-tabs [data-tab-button=files]').click()};
  const play=()=>p.locator('#localItems [data-file-play]').click();
  const pauseAt=async(t)=>await p.evaluate(t=>{const a=document.querySelector('#lessonAudio');a.currentTime=t;a.pause();a.dispatchEvent(new Event('timeupdate'));a.dispatchEvent(new Event('pause'))},t);
  const ready=()=>p.waitForFunction(()=>{const a=document.querySelector('#lessonAudio');return a.currentTime>0&&!a.paused});
  const expectAt=async(t)=>{await ready();const v=await p.locator('#lessonAudio').evaluate(a=>a.currentTime);assert.ok(v>=t-.15&&v<t+1.5,'expected resume near '+t+', got '+v)};
  await openFiles();await p.locator('#localImport').setInputFiles({name:'تجربة الاستئناف.wav',mimeType:'audio/wav',buffer:wav(40)});
  await p.locator('#localItems .lib-options').click();await p.locator('#libraryItemMenu').getByRole('button',{name:'أضف إلى قائمة',exact:true}).click();await p.locator('#libraryPlaylistName').fill('قائمة مستقلة');
  await p.locator('#libraryPlaylistForm [type=submit]').click();await p.locator('#localStatus').filter({hasText:'أُضيف إلى'}).waitFor();
  await play();await ready();await pauseAt(11.5);
  await play();await expectAt(11.5);
  await pauseAt(17.25);await p.reload();await p.evaluate(()=>window.rajaLessonsReady);
  await openFiles();await play();await expectAt(17.25);
  await p.locator('#recorderBack').click();await p.locator('#recorderReplay').click();await expectAt(0);
  assert.deepEqual(errors,[]);console.log('PASS named-list file resumes from library after navigating away and reloading; explicit replay starts at zero');
 }finally{await browser?.close();server.kill()}
})().catch(e=>{console.error(e);process.exitCode=1});
