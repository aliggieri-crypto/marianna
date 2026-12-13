// Synthetic coordinated execution: actual candidate code, no Google services or real data.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto'),path=require('node:path');
const root=path.join(__dirname,'..','promotion-candidate');
const day='2026-01-02';
const ids=['10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000003'];
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
function fixture({legacy=false, journal=true}={}){
 const common={ENVIRONMENT:'PROD',PROD_ARCHIVE_ID:'synthetic-prod',SPREADSHEET_ID:'synthetic-prod',ADMIN_EMAIL:'owner@example.test',PORTAL_USER_EMAIL:'person@example.test',BRIDGE_SECRET:'b'.repeat(64),ADMIN_BRIDGE_SECRET:'b'.repeat(64),BRIDGE_URL:'https://script.google.com/macros/s/synthetic/exec',ADMIN_BRIDGE_URL:'https://script.google.com/macros/s/synthetic/exec'};
 const tokens=['a'.repeat(64),'c'.repeat(64)],salt='s'.repeat(64);
 const staffProps={...common,STAFF_LINK_SALT:salt,STAFF_LINK_SARA:hash(salt+':'+tokens[0]),STAFF_LINK_SONIA:hash(salt+':'+tokens[1])};
 const sheets={
 Persone:[['ID persona','Nome','','Tariffa oraria (€)'],['sara','Sara','',10],['sonia','Sonia','',12]],
 Prestazioni:[['ID prestazione','Data inserimento','Data servizio','ID persona','Persona','Ora inizio','Ora fine','Ore','Attività','Mezzo','Costo biglietti (€)','Forfait (€)','Compenso ore (€)','Totale (€)','Stato verifica','Segnalazione duplicato','Fonte registrazione','ID utente approvatore','Data approvazione','Note','ID saldo','Stato pagamento'],
 [ids[0],day,day,'sara','Sara','09:00','10:00',1,'Pulizie','',0,0,'','','Approvato','','Area personale','','','','','Non saldato'],
 [ids[1],day,day,'sonia','Sonia','14:00','16:00',2,'Assistenza','',0,0,'','','Approvato','','Area personale','','','','','Non saldato'],
 [ids[2],day,day,'sara','Sara','10:00','10:30',0.5,'Assistenza','',0,0,'','','Annullato','','Area personale','','','','','Non saldato']],
 Pagamenti:[['ID pagamento','Data pagamento','Persona','Periodo dal','Periodo al','Ore saldate','Totale liquidato (€)','Confermato da','Data conferma','Note','Fonte pagamento']],
 'Dettaglio saldi':[['ID pagamento','ID prestazione','Compenso saldato (€)','Data associazione']],
 Audit:[['Data e ora','Operazione','Identità','Ruolo','ID record','Dettaglio']],
 'Registro correzioni prestazioni':[['ID richiesta','ID prestazione','ID persona','Data e ora ISO','Azione','Impronta richiesta','Evento JSON']]
 };
 let reads=0;
 const book={getId:()=>common.PROD_ARCHIVE_ID,getName:()=> 'Marianna – archivio operativo',getSheetByName(name){
  if(!Object.hasOwn(sheets,name))return null;
  const data=sheets[name];return {getParent:()=>book,getLastColumn:()=>data[0].length,getLastRow:()=>data.length,getRange(r,c,n,w){
   const get=()=>data.slice(r-1,r-1+n).map(row=>row.slice(c-1,c-1+w));
   return {getValues:get,getDisplayValues:()=>get().map(row=>row.map(String))};
  }};
 }};
 if(!journal)delete sheets['Registro correzioni prestazioni'];
 const before=JSON.stringify(sheets);
 function load(project,props,identity,transport){
  const cache=new Map();
  const c=vm.createContext({
   PropertiesService:{getScriptProperties:()=>({getProperty:k=>props[k]||null})},
   Session:{getActiveUser:()=>({getEmail:()=>identity.value}),getEffectiveUser:()=>({getEmail:()=>identity.value})},
   Utilities:{getUuid:()=>crypto.randomUUID(),computeHmacSha256Signature:(s,k)=>Array.from(crypto.createHmac('sha256',k).update(s).digest()),computeDigest:(_a,s)=>Array.from(crypto.createHash('sha256').update(s).digest()),DigestAlgorithm:{SHA_256:'sha256'},Charset:{UTF_8:'utf8'}},
   SpreadsheetApp:{openById:id=>{assert.equal(id,common.PROD_ARCHIVE_ID);reads++;return book}},
   LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock(){}})},
   CacheService:{getScriptCache:()=>({get:k=>cache.get(k),put:(k,v)=>cache.set(k,v)})},
   ContentService:{MimeType:{JSON:'json',TEXT:'text'},createTextOutput:s=>({getContent:()=>s,setMimeType(){return this;}})},
   UrlFetchApp:{fetch:(_url,options)=>{if(!transport)throw Error('Network disabled');return transport(options)}},
   console:{log(){},warn(){},error(){}}
  });
  for(const name of fs.readdirSync(path.join(root,project)).filter(x=>x.endsWith('.gs')).sort()){
   let source=fs.readFileSync(path.join(root,project,name),'utf8');
   if(legacy&&((project==='admin'&&name==='PonteAdminClientTest.gs')||(project==='personal'&&name==='PonteIdentitaMariannaTest.gs')||(project==='staff'&&name==='Prestazioni.gs'))){
    const baselineRef='0733a6ab6744950bc098f8dcc275f91772e4523f';
    source=require('node:child_process').execFileSync('git',['show',baselineRef+':backend/'+name],{encoding:'utf8'});
    const plan=JSON.parse(fs.readFileSync(path.join(root,'..','promotion-release-plan.json'),'utf8'));
    const op=plan.projects[project].operations.find(x=>x.candidatePath==='promotion-candidate/'+project+'/'+name);
    assert.ok(op);
    assert.equal(hash(source.replace(/\r\n/g,'\n').replace(/\n+$/,'')),op.baselineSha256,'Legacy source must match actual published digest: '+project);
   }
   vm.runInContext(source,c,{filename:project+'/'+name,timeout:1000});
  }
  return c;
 }
 const owner={value:common.ADMIN_EMAIL},personal={value:common.PORTAL_USER_EMAIL};
 const central=load('central',common,owner);
 const transport=options=>({getResponseCode:()=>200,getContentText:()=>central.doPost({postData:{contents:options.payload}}).getContent()});
 const admin=load('admin',common,owner,transport),holder=load('personal',common,personal,transport),staff=load('staff',staffProps,{value:''});
 return {admin,holder,staff,central,owner,personal,common,staffProps,tokens,reads:()=>reads,unchanged:()=>assert.equal(JSON.stringify(sheets),before)};
}
test('published legacy admin and personal clients read from candidate bridge before and after empty journal migration',()=>{
 for(const journal of [false,true]){
  const f=fixture({legacy:true,journal});
  const a=f.admin.chiamaPonteAdminTest_('adminOperazioneArchivioTest',{operation:'getPrestazioniTest',args:[]});
  assert.equal(a.rows.length,3);
  const p=f.holder.leggiDatiMariannaPonteTest('turni',day,day);
  assert.equal(p.count,3);
  f.personal.value='other@example.test';
  assert.throws(()=>f.holder.leggiDatiMariannaPonteTest('turni',day,day));
  f.owner.value='other@example.test';
  assert.throws(()=>f.admin.chiamaPonteAdminTest_('adminOperazioneArchivioTest',{operation:'getPrestazioniTest',args:[]}));
  f.unchanged();
 }
});
test('published legacy staff server still reads its own synthetic shifts with central writes off',()=>{
 const f=fixture({legacy:true,journal:false});
 for(const [i,t] of f.tokens.entries()){
  const r=f.staff.riepilogoPersonaleTest(t,day,day);
  assert.equal(r.person,i?'sonia':'sara');
  // The actual published staff API returns times, not record IDs.
  const own=i?'14:00':'09:00',other=i?'09:00':'14:00';
  assert.ok(r.rows.some(row=>row.date===day&&row.start===own));
  assert.ok(!r.rows.some(row=>row.start===other));
  assert.equal(r.totals.approvedDue,i?2400:1000);
 }
 f.unchanged();
});
