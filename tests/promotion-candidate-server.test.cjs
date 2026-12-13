const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const crypto=require('node:crypto');
const path=require('node:path');
const root=path.join(__dirname,'..','promotion-candidate');
function read(n){return fs.readFileSync(path.join(root,n),'utf8')}
function make(files,values={}){
 const store=new Map(),book={getId:()=>values.bookId||'synthetic-prod',getName:()=>values.bookName||'Marianna – archivio operativo'};
 let locked=false;const lock={tryLock(){if(locked)return false;locked=true;return true},waitLock(){if(locked)throw Error('locked');locked=true},releaseLock(){locked=false}};
 const props={getProperty:k=>values[k]||null};
 const c=vm.createContext({PropertiesService:{getScriptProperties:()=>props},CacheService:{getScriptCache:()=>({get:k=>store.get(k),put:(k,v)=>store.set(k,v)})},LockService:{getScriptLock:()=>lock},SpreadsheetApp:{openById:id=>{assert.equal(id,values.PROD_ARCHIVE_ID);return book}},Utilities:{computeHmacSha256Signature:(s,k)=>Array.from(crypto.createHmac('sha256',k).update(s).digest()),computeDigest:(_a,s)=>Array.from(crypto.createHash('sha256').update(s).digest()),DigestAlgorithm:{SHA_256:'sha256'},Charset:{UTF_8:'utf8'}},console:{error(){},warn(){},log(){}}});
 for(const f of files)vm.runInContext(read(f),c);
 return {c,book,store};
}
const props=()=>({ENVIRONMENT:'PROD',PROD_ARCHIVE_ID:'synthetic-prod',SPREADSHEET_ID:'synthetic-prod',ADMIN_EMAIL:'owner@example.test',PORTAL_USER_EMAIL:'person@example.test',BRIDGE_SECRET:'b'.repeat(64),STAFF_CENTRAL_SECRET_PROD:'s'.repeat(64),STAFF_CENTRAL_WRITES_PROD:'true'});
function sign(data,secret,prefix,actor){data.signature=crypto.createHmac('sha256',secret).update([prefix,data.timestamp,data.nonce,actor,data.action,JSON.stringify(data.data)].join('\n')).digest('hex');return data}
test('central preserves PROD archive guard and signed v2 admin protocol with serialized replay rejection',()=>{
 const p=props(),{c}=make(['central/PonteArchivioPrivatoTest.gs'],p);
 assert.equal(c.archivioPonte_().getId(),'synthetic-prod');
 const req=sign({version:2,email:p.ADMIN_EMAIL,action:'adminBudgetMensileTest',timestamp:Date.now(),nonce:'00000000-0000-4000-8000-000000000001',data:{from:'2026-01-01',to:'2026-01-02'}},p.BRIDGE_SECRET,'PROD',p.ADMIN_EMAIL);
 assert.equal(c.verificaFirmaPonte_(req).from,'2026-01-01');assert.throws(()=>c.verificaFirmaPonte_(req),/ripetuta/);
 assert.throws(()=>c.verificaFirmaPonte_({...req,version:1}),/Azione/);
 assert.throws(()=>c.verificaFirmaPonte_({...req,email:'other@example.test'}),/identità/);
 p.ENVIRONMENT='DEV';assert.throws(()=>c.archivioPonte_(),/Ambiente/);p.ENVIRONMENT='PROD';p.SPREADSHEET_ID='other';assert.throws(()=>c.archivioPonte_(),/Archivio/);
});
test('new staff protocol is bound to PROD, separate key, person and operation; rejects replay and disabled configuration',()=>{
 const p=props(),{c}=make(['central/PonteArchivioPrivatoTest.gs'],p);
 const req=sign({version:2,person:'sara',action:'staffAnteprimaSegnalazioneTest',timestamp:Date.now(),nonce:'00000000-0000-4000-8000-000000000002',data:{person:'sara'}},p.STAFF_CENTRAL_SECRET_PROD,'staff-central-v2-PROD','sara');
 assert.equal(c.verificaFirmaStaffCentraleTest_(req).person,'sara');assert.throws(()=>c.verificaFirmaStaffCentraleTest_(req),/ripetuta/);
 assert.throws(()=>c.verificaFirmaStaffCentraleTest_({...req,person:'sonia'}),/non valida/);
 assert.throws(()=>c.verificaFirmaStaffCentraleTest_({...req,action:'adminBudgetMensileTest'}),/non valida/);
 assert.throws(()=>c.verificaFirmaStaffCentraleTest_({...req,version:1}),/non valida/);
 p.STAFF_CENTRAL_WRITES_PROD='false';assert.throws(()=>c.verificaFirmaStaffCentraleTest_(req),/non disponibile/);
 p.STAFF_CENTRAL_WRITES_PROD='true';p.STAFF_CENTRAL_SECRET_PROD=p.BRIDGE_SECRET;assert.throws(()=>c.verificaFirmaStaffCentraleTest_(req),/non disponibile/);
});
test('correction writes default closed; require PROD, coordinated staff and verification flags, no uncertain write',()=>{
 const p=props(),{c}=make(['central/ArchivioCorrezioniPrestazioniTest.gs'],p);
 assert.equal(c.scritturePrestazioniAbilitateTest_(),false);
 p.SHIFT_CORRECTIONS_ENABLED_PROD='true';p.SHIFT_CORRECTIONS_CENTRAL_VERIFIED_PROD='true';assert.equal(c.scritturePrestazioniAbilitateTest_(),true);
 p.SHIFT_CORRECTIONS_UNCERTAIN_PROD='request';assert.equal(c.scritturePrestazioniAbilitateTest_(),false);delete p.SHIFT_CORRECTIONS_UNCERTAIN_PROD;
 p.ENVIRONMENT='DEV';assert.equal(c.scritturePrestazioniAbilitateTest_(),false);
});
test('staff identity retains production archive guard, digest isolation, revocation and ambiguous fail closed',()=>{
 const p=props(),salt='z'.repeat(64),a='a'.repeat(64),b='b'.repeat(64);p.STAFF_LINK_SALT=salt;
 p.STAFF_LINK_SARA=crypto.createHash('sha256').update(salt+':'+a).digest('hex');p.STAFF_LINK_SONIA=crypto.createHash('sha256').update(salt+':'+b).digest('hex');
 const {c}=make(['staff/Prestazioni.gs'],p);
 assert.equal(c.identitaLinkPersonale_(a),'Sara');assert.equal(c.identitaLinkPersonale_(b),'Sonia');assert.throws(()=>c.identitaLinkPersonale_('c'.repeat(64)));
 delete p.STAFF_LINK_SARA;assert.throws(()=>c.identitaLinkPersonale_(a));
 p.STAFF_LINK_SARA=p.STAFF_LINK_SONIA;assert.throws(()=>c.identitaLinkPersonale_(b));
 p.ENVIRONMENT='DEV';assert.throws(()=>c.identitaLinkPersonale_(b),/Ambiente/);
});
// Use the JavaScript engine's actual global scope, not indentation or a regex
// that mistakes declarations inside a private dispatcher for global exports.
// No Apps Script services or credentials are provided; only definitions load.
function assertUniqueGlobalFunctions(modules){
 const sandbox=vm.createContext({});
 const owners=new Map();
 for(const {name,source} of modules){
  const before=new Map(Object.getOwnPropertyNames(sandbox).filter(k=>typeof sandbox[k]==='function').map(k=>[k,sandbox[k]]));
  new vm.Script(source,{filename:name}).runInContext(sandbox,{timeout:1000});
  for(const k of Object.getOwnPropertyNames(sandbox)){
   if(typeof sandbox[k]!=='function'||before.get(k)===sandbox[k])continue;
   if(owners.has(k))throw Error('Global function collision: '+k+' in '+owners.get(k)+' and '+name);
   owners.set(k,name);
  }
 }
 return owners;
}
test('scope checker accepts private nested helpers and rejects actual global collisions',()=>{
 const first={name:'dispatcher.gs',source:'function dispatch(){\nfunction calc(){return 1;}\nreturn calc();\n}'};
 const second={name:'bridge.gs',source:'function calc(){return 2;}'};
 const owners=assertUniqueGlobalFunctions([first,second]);
 assert.equal(owners.size,2);assert.equal(owners.get('calc'),'bridge.gs');
 assert.throws(()=>assertUniqueGlobalFunctions([second,{name:'duplicate.gs',source:'function calc(){return 3;}'}]),/Global function collision: calc/);
});

test('combined candidate modules parse and have unique global functions across files per project',()=>{
 for(const project of ['admin','personal','central','staff']){
  const files=fs.readdirSync(path.join(root,project)).filter(f=>f.endsWith('.gs')).sort();
  const combined=files.map(f=>read(project+'/'+f)).join('\n;\n');
  new vm.Script(combined);
  assertUniqueGlobalFunctions(files.map(f=>({name:project+'/'+f,source:read(project+'/'+f)})));
  assert.ok(!/MARIANNA\.testSpreadsheetId|STAFF_URL_TEST|staff-central-v1|SHIFT_CORRECTIONS_DEV_ARCHIVE_ID/.test(combined));
 }
});
