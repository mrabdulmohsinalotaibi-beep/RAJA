const {chromium}=require('playwright'),assert=require('node:assert/strict'),{spawn}=require('node:child_process'),path=require('node:path');
const site='http://127.0.0.1:8793',port=8793;
const files=new Map(),ops=[];let rev=0,browser;
const wav={name:'only-local.wav',mimeType:'audio/wav',buffer:Buffer.alloc(16044)};
const b=wav.buffer;b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(8000,24);b.writeUInt32LE(16000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(b.length-44,40);
const file=(p,text)=>({'.tag':'file',path_lower:p,rev:'raja000'+(++rev),size:Buffer.byteLength(text),server_modified:new Date().toISOString(),text});
(async()=>{
 const server=spawn('python3',['-m','http.server',String(port),'--bind','127.0.0.1'],{cwd:path.join(__dirname,'..'),stdio:'ignore'});
 try{
  await new Promise(r=>setTimeout(r,350));browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
  const errors=[];
  async function page(enabled,account='one'){
   const p=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'});p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
   await p.route('**/api/dropbox-config',r=>r.fulfill({json:{key:enabled?'testkey123':''}}));
   await p.route('https://www.dropbox.com/oauth2/authorize?**',r=>{
    const q=new URL(r.request().url()).searchParams;
    assert.equal(q.get('response_type'),'code');assert.equal(q.get('code_challenge_method'),'S256');
    assert.equal(q.get('redirect_uri'),site+'/auth/dropbox/callback');assert.equal(q.get('token_access_type'),null);
    return r.fulfill({contentType:'text/html',body:'<script>location.replace('+JSON.stringify(site+'/auth/dropbox/callback?'+new URLSearchParams({state:q.get('state'),code:'TESTCODE-'+account}))+')</script>'});
   });
   await p.route('**/auth/dropbox/callback?**',async r=>{
    const callback=(await import('../functions/auth/dropbox/callback.js')).onRequestGet;
    const res=callback({request:new Request(r.request().url())});
    return r.fulfill({status:res.status,headers:Object.fromEntries(res.headers)});
   });
   await p.route('https://*.dropboxapi.com/**',async route=>{
    const req=route.request(),url=new URL(req.url()),headers={'Access-Control-Allow-Origin':site,'Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'POST, OPTIONS'};
    if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
    const reply=(json,status=200)=>route.fulfill({json,status,headers}), data=req.postData();
    if(url.pathname==='/oauth2/token'){
     const p=new URLSearchParams(data);
     assert.equal(p.get('code'),'TESTCODE-'+account);assert.match(p.get('code_verifier'),/^[A-Za-z0-9_-]{43}$/);
     return reply({access_token:'token-'+account,account_id:'dbid:account_'+account,expires_in:3600,scope:'files.metadata.read files.content.read files.content.write'});
    }
    assert.equal(req.headers().authorization,'Bearer token-'+account);
    const store=files.get(account)||new Map();files.set(account,store);
    if(url.pathname.endsWith('/revoke'))return route.fulfill({status:200,headers});
    if(url.pathname.endsWith('/list_folder'))return reply({entries:[...store.values()].map(({text,...meta})=>meta),has_more:false});
    if(url.pathname.endsWith('/get_metadata')){
     const prev=store.get(JSON.parse(data).path);
     return prev?reply(prev):reply({error:{'.tag':'path',path:{'.tag':'not_found'}}},409);
    }
    const arg=JSON.parse(req.headers()['dropbox-api-arg']);
    if(url.pathname.endsWith('/upload')){
     assert.equal(arg.autorename,false);assert.match(data,/"cipher":/);assert(!data.includes(wav.name));assert(!data.includes('قائمة سحابية'));
     if(store.has(arg.path))assert.equal(arg.mode.update,store.get(arg.path).rev);
     else assert.equal(arg.mode,'add');
     const result={...file(arg.path,data),content_hash:await require('../dropbox-core.js').contentHash(data)};store.set(arg.path,result);ops.push(['upload',account]);return reply(result);
    }
    if(url.pathname.endsWith('/download')){
     const record=[...store.values()].find(x=>'rev:'+x.rev===arg.path);
     return route.fulfill({status:record?200:404,headers,body:record?.text||''});
    }
    throw Error('unexpected endpoint '+url.pathname);
   });
   await p.goto(site);await p.evaluate(()=>window.rajaLessonsReady);
   return p;
  }
  async function settings(p){if(await p.locator('#recorderMenu').isVisible())await p.locator('#recorderMenu').click();await p.locator('[data-tab-button=settings]').click()}
  async function link(p){await p.locator('#rajaDbxLink').click();await p.locator('#rajaDbxStatus').filter({hasText:'تم الربط'}).waitFor({timeout:10000})}
  async function unlock(p,pass='عبارة اختبار آمنة جدًا'){await p.locator('#rajaDbxPass').fill(pass);await p.locator('#rajaDbxUnlock').click()}
  const disabled=await page(false);await settings(disabled);assert(!await disabled.locator('#rajaDropbox').isVisible());await disabled.close();
  const a=await page(true);await a.getByRole('button',{name:'أضف أول درس',exact:true}).click();await a.locator('#lessonName').fill('قائمة سحابية');await a.locator('#lessonPartMinutes').fill('0');await a.locator('#lessonFiles').setInputFiles(wav);await a.locator('#lessonCreate button[type=submit]').click();await a.locator('.lesson-row').first().waitFor({state:'attached'});
  await settings(a);await link(a);await unlock(a);await a.locator('#rajaDbxStatus').filter({hasText:'النسخ مفتوحة'}).waitFor();assert.equal(ops.length,0);assert(!await a.locator('#rajaDbxAuto').isChecked());
  await a.locator('#rajaDbxSave').click();await a.locator('#rajaDbxStatus').filter({hasText:'حُفظت نسخة'}).waitFor();assert.equal(ops.length,1);
  assert(!await a.evaluate(()=>Object.values(localStorage).concat(Object.values(sessionStorage)).some(v=>/token-one|عبارة اختبار آمنة جدًا/.test(v))));
  const r=await page(true);await settings(r);await link(r);await unlock(r,'عبارة خاطئة للاختبار فقط');await r.locator('#rajaDbxStatus').filter({hasText:'تعذّر فتح النسخة'}).waitFor();assert(await r.locator('#rajaDbxRestore').isDisabled());
  await unlock(r);await r.locator('#rajaDbxRestore').click();await r.locator('#rajaDbxStatus').filter({hasText:'ملفات مطلوبة'}).waitFor();
  await r.locator('[data-tab-button=files]').click();await r.locator('#localImport').setInputFiles(wav);await r.waitForFunction(async()=> (await window.rajaLibrary.items()).length===1);
  await r.locator('[data-tab-button=settings]').click();await r.locator('#rajaDbxRestore').click();await r.locator('#rajaDbxStatus').filter({hasText:'تمت استعادة 1'}).waitFor();
  await r.locator('#rajaDbxRestore').click();await r.locator('#rajaDbxStatus').filter({hasText:'موجودة هنا بالفعل'}).waitFor();
  const separate=await page(true,'two');await settings(separate);await link(separate);await unlock(separate);await separate.locator('#rajaDbxRestore').click();await separate.locator('#rajaDbxStatus').filter({hasText:'لا توجد نسخة محفوظة'}).waitFor();assert.equal(ops.length,1);
  await a.locator('#rajaDbxAuto').check();await a.evaluate(()=>window.rajaLessons.setRepeat(2));
  await a.waitForFunction(()=>document.querySelector('#rajaDbxStatus').textContent.includes('حُفظت نسخة'),{},{timeout:22000});assert.equal(ops.length,2);
  await a.locator('#rajaDbxUnlink').click();await a.locator('#rajaDbxStatus').filter({hasText:'انفصل Dropbox'}).waitFor();assert.deepEqual(errors,[]);
  console.log('PASS mobile default disabled, PKCE, no upload before opt-in, encrypted upload, wrong phrase, local media relink, no overwrite, account isolation, automatic session update and disconnect');
 }finally{await browser?.close();server.kill()}
})().catch(e=>{console.error(e);process.exitCode=1});
