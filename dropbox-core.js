((root)=>{
'use strict';
const FORMAT='athat-raja-dropbox-v1',LIMIT=8*1024*1024,ROUNDS=600000;
const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true});
const b64=bytes=>{
 let out='';for(let i=0;i<bytes.length;i+=8192)out+=String.fromCharCode(...bytes.subarray(i,i+8192));
 return btoa(out).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
};
const from64=value=>{
 if(typeof value!=='string'||!value.length||!/^[A-Za-z0-9_-]+$/.test(value))throw Error('invalid envelope');
 return Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
};
const random=(bytes=32)=>b64(crypto.getRandomValues(new Uint8Array(bytes)));
const digest=async text=>b64(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(text))));
async function contentHash(text){
 const bytes=enc.encode(text),block=4*1024*1024;
 const hashes=new Uint8Array(Math.ceil(bytes.length/block)*32);
 for(let i=0;i<bytes.length;i+=block)hashes.set(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes.subarray(i,i+block))),i/block*32);
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',hashes)),n=>n.toString(16).padStart(2,'0')).join('');
}
const safePass=value=>typeof value==='string'&&[...value].length>=12&&value.length<=256;
async function importer(phrase){
 if(!safePass(phrase))throw Error('اكتب عبارة استعادة من ١٢ حرفًا على الأقل.');
 return crypto.subtle.importKey('raw',enc.encode(phrase),'PBKDF2',false,['deriveKey']);
}
const derive=(material,salt)=>crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',iterations:ROUNDS,salt},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
const aad=account=>enc.encode(FORMAT+':'+account);
async function seal(data,material,account){
 const plain=enc.encode(JSON.stringify(data));if(plain.length>LIMIT)throw Error('النسخة أكبر من الحد المدعوم.');
 const iv=crypto.getRandomValues(new Uint8Array(12)),salt=crypto.getRandomValues(new Uint8Array(16));
 const key=await derive(material,salt);
 const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(account)},key,plain);
 return JSON.stringify({format:FORMAT,algorithm:'AES-GCM-256/PBKDF2-SHA256',iterations:ROUNDS,iv:b64(iv),salt:b64(salt),cipher:b64(new Uint8Array(cipher))});
}
async function open(text,material,account){
 if(typeof text!=='string'||text.length>LIMIT*1.34+4096)throw Error('النسخة أكبر من الحد المدعوم.');
 try{
  const x=JSON.parse(text);
  if(x.format!==FORMAT||x.iterations!==ROUNDS||x.algorithm!=='AES-GCM-256/PBKDF2-SHA256')throw Error();
  const iv=from64(x.iv),salt=from64(x.salt),cipher=from64(x.cipher);
  if(iv.length!==12||salt.length!==16||cipher.length<17||cipher.length>LIMIT+16)throw Error();
  const key=await derive(material,salt);
  const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:aad(account)},key,cipher);
  const data=JSON.parse(dec.decode(plain));
  if(data?.format!=='raja-listening-backup-v1'||!Array.isArray(data.lists))throw Error();
  return data;
 }catch{throw Error('تعذّر فتح النسخة. تأكد من عبارة الاستعادة وحساب Dropbox.')}
}
const filename=id=>{if(!/^[a-z0-9]{32}$/.test(id))throw Error('invalid device');return '/raja-listening-v1-'+id+'.json'};
const fileEntry=x=>x?.['.tag']==='file'&&/^\/raja-listening-v1-[a-z0-9]{32}\.json$/.test(x.path_lower||'')&&/^[a-z0-9]{6,128}$/i.test(x.rev||'')&&Number.isInteger(x.size)&&x.size>0&&x.size<=LIMIT*1.34+4096;
const stateOK=(input,pending,now)=>!!pending&&typeof input==='string'&&input.length>=30&&input===pending.state&&/^[A-Za-z0-9_-]{40,100}$/.test(pending.verifier||'')&&Number.isSafeInteger(pending.at)&&pending.at<=now&&now-pending.at<10*60*1000;
const api={LIMIT,random,digest,contentHash,importer,seal,open,filename,fileEntry,stateOK};
if(typeof module==='object'&&module.exports)module.exports=api;else root.RajaDropboxCore=Object.freeze(api);
})(globalThis);
