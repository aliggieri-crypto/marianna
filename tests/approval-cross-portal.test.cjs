const {test}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {execFileSync}=require('node:child_process');
const reference='9589f37b6990cd649cdd20a173b5f44bf6875485';
const read=(path,ref)=>ref?execFileSync('git',['show',ref+':'+path],{encoding:'utf8',maxBuffer:8*1024*1024}):fs.readFileSync(path,'utf8');
function slice(s,a,b){const i=s.indexOf(a),j=s.indexOf(b,i+1);assert.ok(i>=0&&j>i,a);return s.slice(i,j);}
const admin=read('backend/Admin.html'),personal=read('backend/PonteMarianna.html');
const {patchAdmin,patchPersonal}=require('../tools/approval-hotfix-candidate.cjs');
const refAdmin=patchAdmin(read('promotion-candidate/admin/Admin.html',reference),admin);
const refPersonal=patchPersonal(read('promotion-candidate/personal/PonteMarianna.html',reference),personal);
function reordered(value){if(Array.isArray(value))return value.map(reordered);if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).reverse().map(k=>[k,reordered(value[k])]));return value;}
const id='11111111-2222-4333-8444-555555555555',adminWho='admin@example.test',personalWho='owner@example.test';
function fixture(ref){
 const head=Array(22).fill('');Object.assign(head,{0:'ID prestazione',2:'Data servizio',3:'ID persona',4:'Persona',5:'Ora inizio',6:'Ora fine',14:'Stato verifica',17:'ID utente approvatore',18:'Data approvazione',20:'ID saldo',21:'Stato pagamento'});
 const row=Array(22).fill('');Object.assign(row,{0:id,1:'2026-01-03T08:00:00Z',2:'2026-01-02',3:'sara',4:'Sara',5:'08:00',6:'09:00',7:1,8:'Pulizie',10:0,11:0,14:'In attesa',16:'Area personale TEST',21:'Non saldato'});
 const ah=['Data e ora','Operazione','Identità verificata','Ruolo','ID oggetto','Dettaglio'];
 const ph=['ID persona','Nome','','Tariffa oraria (€)','','','',''];
 const pay=Array(11).fill('');pay[10]='Fonte pagamento';
 const data={'Prestazioni':[head,row],'Audit':[ah],'Dettaglio saldi':[['ID saldo','ID prestazione','','']],'Pagamenti':[pay],'Persone':[ph,['sara','Sara','',10,'Sì','','',''],['sonia','Sonia','',12,'Sì','','','']]};
 const sheets={};let held=false,flushes=0;
 const book={getId:()=> 'synthetic-archive',getName:()=> ref?'Marianna – archivio operativo':'archivio test prestazioni',getSheetByName:n=>sheets[n]||null};
 for(const [name,rows] of Object.entries(data))sheets[name]={getParent:()=>book,getLastRow:()=>rows.length,appendRow:r=>{assert.equal(held,true);rows.push(Array.from(r));},getRange:(r,c,n=1,m=1)=>{
   const get=()=>Array.from({length:n},(_,i)=>Array.from({length:m},(_,j)=>rows[r-1+i]?.[c-1+j]??''));
   return {getValues:get,getDisplayValues:()=>get().map(a=>a.map(String)),getDisplayValue:()=>String(get()[0][0]),setValue:v=>{assert.equal(held,true);rows[r-1][c-1]=v;},setValues:vv=>{assert.equal(held,true);vv.forEach((a,i)=>a.forEach((v,j)=>rows[r-1+i][c-1+j]=v));}};
 }};
 const props={getProperty:k=>({ENVIRONMENT:ref?'PROD':'TEST',SPREADSHEET_ID:'synthetic-archive',PROD_ARCHIVE_ID:'synthetic-archive',ADMIN_EMAIL:adminWho,PORTAL_USER_EMAIL:personalWho,PAYMENTS_ENABLED_TEST:'true'}[k]||'')};
 class Clock extends Date{constructor(...a){super(...(a.length?a:['2026-01-04T12:00:00Z']));}static now(){return new Clock().getTime();}}
 const ctx=vm.createContext({Date:Clock,PropertiesService:{getScriptProperties:()=>props},LockService:{getScriptLock:()=>({tryLock:()=>{if(held)return false;held=true;return true;},releaseLock:()=>{assert.equal(held,true);held=false;}})},SpreadsheetApp:{openById:id=>{assert.equal(id,'synthetic-archive');return book;},flush:()=>{flushes++;}},Utilities:{formatDate:(v,z,f)=>f==='yyyy-MM-dd'?v.toISOString().slice(0,10):v.toISOString()},book});
 vm.runInContext(read(ref?'promotion-candidate/central/PonteArchivioPrivatoTest.gs':'backend/PonteArchivioPrivatoTest.gs',ref),ctx);
 vm.runInContext(read(ref?'promotion-candidate/central/ArchivioAdminMultiTest.gs':'backend/ArchivioAdminMultiTest.gs',ref),ctx);
 vm.runInContext(slice(read(ref?'promotion-candidate/central/RegistrazionePrestazioniPonteTest.gs':'backend/RegistrazionePrestazioniPonteTest.gs',ref),'function calcolaCompensoPrestazionePonteTest_(','\nfunction '),ctx);
 vm.runInContext("function correzioniRiservateAdminTest_(){return new Set();} function budgetMensilePonteTest_(){return {months:[]};}",ctx);
 const adminRead=()=>ctx.eseguiArchivioAdminMultiTest_({operation:'getPrestazioniTest',args:[]},adminWho);
 const home=()=>ctx.homeMariannaPonteTest_({});
 const preview=()=>ctx.anteprimaPagamentoPonteTest_({person:'sara',from:'2026-01-01',to:'2026-01-04'});
 return {ctx,row,data,adminRead,home,preview,locked:()=>held,flushes:()=>flushes};
}
function adminClient(h,f){
 const c=vm.createContext({});vm.runInContext(slice(h,'function adminEqualPrestazioneData_(','function setBusy('),c);
 return c;
}
function personalClient(h,f){
 const c=vm.createContext({});vm.runInContext(slice(h,'function mariannaEqualReviewData_(','function samePaymentItems_('),c);
 return c;
}
for(const [label,ref,ah,ph] of [['DEV',null,admin,personal],['PROD promotion reference plus exact client patch',reference,refAdmin,refPersonal]]){
 test(label+': actual central admin decision is reflected by fresh personal home and payment preview',()=>{
  const f=fixture(ref),a=adminClient(ah,f),p=personalClient(ph,f);const before=f.adminRead().rows[0],pending=f.home().pending[0];
  assert.equal(f.home().pendingCount,1);assert.equal(f.home().due,0);assert.equal(f.preview().items.length,0);
  assert.equal(a.adminSamePrestazione_(reordered(f.adminRead()),before),true);
  assert.equal(p.mariannaSamePendingReview_(reordered(f.home()),pending),true);
  const result=f.ctx.aggiornaStatoAdminCentralePonteTest_({id,status:'Approvato'},adminWho);assert.equal(result.changed,true);
  assert.equal(f.adminRead().rows[0].status,'Approvato');assert.equal(f.home().pendingCount,0);assert.equal(f.home().due,1000);assert.equal(f.preview().items.length,1);assert.equal(f.preview().items[0].id,id);
  assert.equal(f.row[17],adminWho);assert.ok(f.row[18]);assert.equal(f.data.Audit.length,2);assert.equal(f.data.Audit[1][3],'amministratore');assert.equal(f.data.Pagamenti.length,1);
  assert.equal(p.mariannaSamePendingReview_(f.home(),pending),false);
  assert.throws(()=>f.ctx.decidiTurnoPonteTest_({id,expectedStatus:'In attesa',decision:'Approvato'},personalWho));
  assert.equal(f.ctx.aggiornaStatoAdminCentralePonteTest_({id,status:'Approvato'},adminWho).changed,false);assert.equal(f.data.Audit.length,2);assert.equal(f.locked(),false);
 });
 test(label+': actual personal decision is visible to admin; stale admin preflight cannot approve again',()=>{
  const f=fixture(ref),a=adminClient(ah,f),p=personalClient(ph,f);const before=f.adminRead().rows[0],pending=f.home().pending[0];
  assert.equal(p.mariannaSamePendingReview_(reordered(f.home()),pending),true);assert.equal(p.mariannaSamePendingReview_({test:true,pending:[pending,pending]},pending),false);
  const result=f.ctx.decidiTurnoPonteTest_({id,expectedStatus:'In attesa',decision:'Approvato'},personalWho);assert.equal(result.status,'Approvato');assert.equal(f.flushes(),1);
  assert.equal(f.adminRead().rows[0].status,'Approvato');assert.equal(f.home().pendingCount,0);assert.equal(f.home().due,1000);assert.equal(f.preview().items.length,1);
  assert.equal(a.adminSamePrestazione_(f.adminRead(),before),false);assert.equal(f.row[17],personalWho);assert.equal(f.data.Audit[1][3],'marianna');assert.equal(f.data.Audit.length,2);assert.equal(f.locked(),false);
 });
 test(label+': refusal stays excluded from payment; no duplicate or paid row may change',()=>{
  const f=fixture(ref);f.ctx.aggiornaStatoAdminCentralePonteTest_({id,status:'Rifiutato'},adminWho);assert.equal(f.home().pendingCount,0);assert.equal(f.home().due,0);assert.equal(f.preview().items.length,0);
  f.row[21]='Saldato';assert.throws(()=>f.ctx.aggiornaStatoAdminCentralePonteTest_({id,status:'Approvato'},adminWho));
  f.row[21]='Non saldato';f.data.Prestazioni.push([...f.row]);assert.throws(()=>f.ctx.aggiornaStatoAdminCentralePonteTest_({id,status:'Approvato'},adminWho));assert.equal(f.data.Audit.length,2);assert.equal(f.locked(),false);
 });
}
test('both actual HTML candidates parse; personal comparison preserves all values and rejects changed or duplicate records',()=>{
 for(const h of [admin,personal,refAdmin,refPersonal])for(const [,script] of h.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi))new vm.Script(script);
 const c=personalClient(personal),p={id,paid:'Non saldato',status:'In attesa',compensation:{totalCents:1000,rateCents:1000},trace:{decision:null}};
 assert.equal(c.mariannaSamePendingReview_({test:true,pending:[reordered(p)]},p),true);
 for(const q of [{...p,paid:'Saldato'},{...p,status:'Rifiutato'},{...p,compensation:{...p.compensation,totalCents:1001}},{...p,trace:{decision:{name:'Test'}}}])assert.equal(c.mariannaSamePendingReview_({test:true,pending:[q]},p),false);
 assert.equal(c.mariannaSamePendingReview_({test:true,pending:[p,p]},p),false);
});

for(const [label,ah,ph] of [['DEV',admin,personal],['PROD candidate',refAdmin,refPersonal]]){
 test(label+': existing notifications refresh only affected views once, including after busy/dialog clears',()=>{
  let aLoads=0,pLoads=0,aVisible=true,modal=false;
  const doc={hidden:false,querySelector:()=>modal?{}:null};
  const ac=vm.createContext({document:doc,$:()=>({hidden:!aVisible}),load:()=>{aLoads++;vm.runInContext('adminApprovalRefreshPending_=false',ac);},busy:false,scrittureVisteEconomicheAdmin_:0});
  vm.runInContext("const adminSessionReads_=new Map([['prestazioni',{}],['audit',{}],['pressione',{}]]);"+slice(ah,'function adminReadForget_(','function adminInvalidateSession_('),ac);
  const aNotice=(id,read=false,section='prestazioni',title='Prestazione approvata')=>({id,read,section,title});
  const aObserve=e=>{ac.adminObserveApprovals_(e);ac.adminApprovalTryRefresh_();};
  aObserve([aNotice('history',true)]);assert.equal(aLoads,0);
  aObserve([aNotice('history',true),aNotice('new')]);assert.equal(aLoads,1);
  assert.equal(vm.runInContext("adminSessionReads_.has('pressione')",ac),true);assert.equal(vm.runInContext("adminSessionReads_.has('prestazioni')",ac),false);
  aObserve([aNotice('new',true)]);assert.equal(aLoads,1);
  ac.busy=true;aObserve([aNotice('next')]);assert.equal(aLoads,1);ac.busy=false;modal=true;ac.adminApprovalTryRefresh_();assert.equal(aLoads,1);modal=false;ac.adminApprovalTryRefresh_();assert.equal(aLoads,2);ac.adminApprovalTryRefresh_();assert.equal(aLoads,2);
  aVisible=false;aObserve([aNotice('third')]);assert.equal(aLoads,2);aVisible=true;ac.adminApprovalTryRefresh_();assert.equal(aLoads,3);
  aObserve([aNotice('other',false,'spese')]);assert.equal(aLoads,3);
  const pc=vm.createContext({document:doc,tab:'review',simplePayBusy:false,simpleReviewBusy:false,mariannaWrites:0,simpleLoad:()=>{pLoads++;vm.runInContext('mariannaApprovalRefreshPending_=false',pc);}});
  vm.runInContext(slice(ph,'const mariannaReadViews=new Map();','function mariannaInvalidateReads_(')+"mariannaReadViews.set('home',{});mariannaReadViews.set('review',{});mariannaReadViews.set('budget',{});",pc);
  const pNotice=(id,read=false,section='review',title='Prestazione approvata')=>({id,read,section,title});
  const pObserve=e=>{pc.mariannaObserveApprovals_(e);pc.mariannaApprovalTryRefresh_();};
  pObserve([pNotice('history',true)]);assert.equal(pLoads,0);
  pObserve([pNotice('new')]);assert.equal(pLoads,1);assert.equal(vm.runInContext("mariannaReadViews.has('home')||mariannaReadViews.has('review')",pc),false);assert.equal(vm.runInContext("mariannaReadViews.has('budget')",pc),true);
  pObserve([pNotice('new',true)]);assert.equal(pLoads,1);
  pc.simpleReviewBusy=true;pObserve([pNotice('next')]);assert.equal(pLoads,1);pc.simpleReviewBusy=false;modal=true;pc.mariannaApprovalTryRefresh_();assert.equal(pLoads,1);modal=false;pc.mariannaApprovalTryRefresh_();assert.equal(pLoads,2);
  pc.tab='pressione';pObserve([pNotice('third')]);assert.equal(pLoads,2);pc.tab='home';pc.mariannaApprovalTryRefresh_();assert.equal(pLoads,3);
  pObserve([pNotice('other',false,'home','Pressione registrata')]);assert.equal(pLoads,3);
 });
}
