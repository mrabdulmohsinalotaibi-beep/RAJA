const test=require('node:test'),assert=require('node:assert/strict'),core=require('../dropbox-core.js');
test('encrypted RAJA pack has account-bound, authenticated data and does not leak plaintext',async()=>{
 const a=await core.importer('sample secret one'),wrong=await core.importer('sample secret two');
 const plain={format:'raja-listening-backup-v1',lists:[{name:'اسم حساس لا يظهر'}],files:{}};
 const out=await core.seal(plain,a,'dbid:accountOne');
 assert(!out.includes(plain.lists[0].name));
 assert.deepEqual(await core.open(out,a,'dbid:accountOne'),plain);
 await assert.rejects(core.open(out,wrong,'dbid:accountOne'),/تعذّر/);
 await assert.rejects(core.open(out,a,'dbid:accountTwo'),/تعذّر/);
 const tamper=JSON.parse(out);tamper.cipher=(tamper.cipher[0]==='A'?'B':'A')+tamper.cipher.slice(1);
 await assert.rejects(core.open(JSON.stringify(tamper),a,'dbid:accountOne'),/تعذّر/);
});
test('validates callback state and restricts backup file names',()=>{
 const now=Date.now(),state=core.random(),verifier=core.random(),p={state,verifier,at:now};
 assert(core.stateOK(state,p,now));
 assert(!core.stateOK(core.random(),p,now));
 assert(!core.stateOK(state,p,now+600001));
 assert(!core.stateOK(state,{...p,verifier:'bad'},now));
 assert.throws(()=>core.filename('../x'));
 assert(!core.fileEntry({'.tag':'file',path_lower:'/other-app.json',rev:'revabc',size:8}));
});
