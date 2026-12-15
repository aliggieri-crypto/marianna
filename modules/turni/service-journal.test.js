'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const D=require('./domain'),I=require('./service-interval'),R=require('./service-readers'),C=require('./service-corrections'),J=require('./service-journal');
const read=f=>fs.readFileSync(path.resolve(__dirname,'../..',f),'utf8'),backend=n=>read('backend/'+n+'.gs');
const registration=backend('RegistrazionePrestazioniPonteTest');
const c=C.patch(registration,backend('CorrezioniPrestazioniTest'),backend('FlussoCorrezioniPrestazioniTest'));
const readers=R.patch(Object.fromEntries(['PonteArchivioPrivatoTest','PagamentiCentraliPonteTest','ReportPrestazioniPonteTest','RettificheSaldateTest'].map(n=>[n+'.gs',backend(n)])));
const j=J.patch(backend('ArchivioCorrezioniPrestazioniTest'),backend('NotificheComuniTest'),readers.sources['RettificheSaldateTest.gs'],c.flow);
const id='11111111-1111-4111-8111-111111111111',payId='mpay-22222222-2222-4222-8222-222222222222';
const reqId='33333333-3333-4333-8333-333333333333',nextId='44444444-4444-4444-8444-444444444444';
const old=()=>[id,'timestamp','2026-12-15','sara','Sara','09:00','10:00',1,'Assistenza','',0,0,'','','Approvato','','Area personale TEST','','','','','Non saldato'];
const night=()=>I.extend(D,old(),'2026-12-15T22:00+01:00','2026-12-16T06:00+01:00');
const edit=(end='07:00')=>({activity:'Assistenza',date:'2026-12-15',start:'22:00',end,startLocal:'2026-12-15T22:00+01:00',endLocal:'2026-12-16T'+end+'+01:00',mezzo:'',notes:'',ticketCents:0,withForfait:false});
const clone=x=>JSON.parse(JSON.stringify(x));
function setup(){
 const ctx=vm.createContext({controlloDatePonte_:p=>p,dataPonte_:v=>String(v),denaroPonte_:v=>Math.round(Number(v)*100),correzioneDigestTest_:v=>crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex')});
 vm.runInContext(R.runtimeSource(read('modules/turni/domain.js'),read('modules/turni/service-interval.js'))+C.runtimeSource()+J.runtimeSource(),ctx);
 for(const s of [c.validator,c.correction,j.flow,j.paid,j.common,j.archive])vm.runInContext(s,ctx);
 const source=backend('ArchivioCorrezioniTest');
 const a=source.indexOf('function correzioneCellTest_('),b=source.indexOf('function correzioneBatchTest_(',a);
 vm.runInContext(source.slice(a,b),ctx);
 const begin=registration.indexOf('function calcolaCompensoPrestazionePonteTest_('),end=registration.indexOf('/** Configurazione riservata',begin);
 vm.runInContext(registration.slice(begin,end),ctx);
 return ctx;
}
function call(ctx,code,vars={}){Object.assign(ctx,vars);return JSON.parse(vm.runInContext('JSON.stringify('+code+')',ctx));}
function makePlan(ctx,row,{paid=false,requestId=reqId,previous=[],effective=null,previousAdjustmentCents=0,end='07:00'}={}){
 const calculationContext={hasPaymentDetail:paid,rateCents:1000,forfaitCents:2500,otherRows:[],...(paid?{confirmedPaymentId:payId,paidCents:8000,historicalRateCents:1000,previousIds:previous,previousAdjustmentCents,...(effective?{effectiveBefore:effective}:{})}:{})};
 return call(ctx,"pianoFlussoPrestazioniTest_(snapshot,cmd,{role:'amministratore',id:'fixture'},'2026-12-20T08:00:00Z')",{snapshot:{row,events:[],reports:[],revision:'revision-1',calculationContext},cmd:{action:'CORREGGI',requestId,shiftId:id,revision:'revision-1',operation:paid?'RETTIFICA':'MODIFICA',edit:edit(end),reason:'Orario verificato',reportId:'',reportRevision:null}});
}
const paidRow=()=>Object.assign(night(),{12:80,13:80,20:payId,21:'Saldato'});
const envelope=p=>[p.event.requestId,p.event.shiftId,p.event.person,p.event.at,p.event.action,p.event.fingerprint,JSON.stringify(p)];
function location(width=24){return {sh:{getSheetId:()=>1,getLastColumn:()=>width,getRange:()=>({getDisplayValues:()=>[R.headers]})},index:1};}
const journal={getSheetId:()=>2},audit={getSheetId:()=>3};
test('candidate journal is isolated, legacy shape and historical digest unchanged',()=>{
 assert.equal(j.deployable,false);assert.equal(j.writerAllowed,false);
 const ctx=setup(),r=old(),p=makePlan(ctx,r);
 const legacy=call(ctx,'normalizzaRigaCorrezionePrestazioneTest_(row)',{row:r});assert.deepEqual(legacy,r);
 const rev=call(ctx,'revisioneArchivioPrestazioniTest_(row,[])',{row:r});
 assert.equal(rev,crypto.createHash('sha256').update(JSON.stringify([r,[]])).digest('hex'));
 assert.equal(p.shift.after.length,24);
});
test('atomic correction request contains only editable fields plus journal and audit; 22-column archive blocks extension',()=>{
 const ctx=setup(),r=old(),plan=makePlan(ctx,r);
 const vars={plan,location:location(),journal,audit};
 const requests=call(ctx,'richiesteArchivioPrestazioniTest_(plan,location,journal,audit)',vars);
 assert.equal(requests.filter(x=>x.appendCells).length,2);
 const indices=requests.filter(x=>x.updateCells).map(x=>x.updateCells.start.columnIndex);
 assert.ok(indices.includes(22)&&indices.includes(23));assert.ok(!indices.includes(0)&&!indices.includes(3)&&!indices.includes(20));
 assert.throws(()=>call(ctx,'richiesteArchivioPrestazioniTest_(plan,location,journal,audit)',{...vars,location:location(22)}),/Schema esteso non predisposto/);
 const forged=clone(plan);forged.shift.after[3]='sonia';forged.event.after[3]='sonia';
 assert.throws(()=>call(ctx,'richiesteArchivioPrestazioniTest_(plan,location,journal,audit)',{...vars,plan:forged}));
 let writes=0,halts=0;
 const adapter={apply(req){writes++;assert.equal(req.length,requests.length);throw Error('response lost');},read:()=>({envelopes:[plan],auditCount:1,row:plan.shift.after}),halt(){halts++;}};
 assert.equal(call(ctx,'eseguiPianoArchivioPrestazioniTest_(plan,location,journal,audit,adapter)',{...vars,adapter}).recovered,true);
 assert.equal(writes,1);assert.equal(halts,0);
 adapter.read=()=>({envelopes:[plan],auditCount:1,row:r});
 assert.throws(()=>call(ctx,'eseguiPianoArchivioPrestazioniTest_(plan,location,journal,audit,adapter)',{...vars,adapter}),/Esito scrittura non verificato/);
 assert.equal(writes,2);assert.equal(halts,1);
});
test('paid correction chain retains original settlement and overlays explicit interval without rewriting money',()=>{
 const ctx=setup(),r=paidRow(),p=makePlan(ctx,r,{paid:true});
 const reg=call(ctx,'leggiRegistroPrestazioniTest_(rows)',{rows:[envelope(p)]});assert.equal(reg.adjustments.length,1);
 assert.equal(p.adjustment.deltaCents,1000);
 const effective=call(ctx,'righeEffettiveRettificheTest_(rows,plans)',{rows:[r],plans:[p]})[0];
 assert.equal(effective[7],9);assert.equal(effective[23],'2026-12-16T07:00+01:00');assert.equal(effective[13],80);assert.equal(effective[20],payId);
 assert.deepEqual(call(ctx,'verificaCatenaRettificheTest_(plans,row)',{plans:[p],row:r}),p.adjustment.corrected);
 const detail=call(ctx,"dettagliRettificheReportTest_(plans,'sara','2026-12-15','2026-12-16','paid')",{plans:[p]})[0];
 assert.equal(detail.historicalCents,8000);assert.equal(detail.correctedCents,9000);assert.equal(detail.pendingDeltaCents,1000);
 assert.equal(detail.originalEndLocal,'2026-12-16T06:00+01:00');assert.equal(detail.endLocal,'2026-12-16T07:00+01:00');
 assert.equal(call(ctx,"storicoCorrezioniVisibileTest_(plans,'staff','sonia')",{plans:[p]}).corrections.length,0);
 assert.equal(call(ctx,"storicoCorrezioniVisibileTest_(plans,'staff','sara')",{plans:[p]}).corrections[0].after.endLocal,detail.endLocal);
 const forged=clone(p);forged.adjustment.corrected[23]='2026-12-16T08:00+01:00';
 assert.throws(()=>call(ctx,'leggiRegistroPrestazioniTest_(rows)',{rows:[envelope(forged)]}));
 const changed=r.slice();changed[22]='2026-12-15T21:00+01:00';
 assert.throws(()=>call(ctx,'righeEffettiveRettificheTest_(rows,plans)',{rows:[changed],plans:[p]}));
});
test('second paid correction requires prior settlement and computes only remaining delta',()=>{
 const ctx=setup(),r=paidRow(),p=makePlan(ctx,r,{paid:true});
 const q=makePlan(ctx,r,{paid:true,requestId:nextId,previous:[reqId],effective:p.adjustment.corrected,previousAdjustmentCents:1000,end:'08:00'});
 assert.equal(q.adjustment.deltaCents,1000);
 assert.throws(()=>call(ctx,'verificaCatenaRettificheTest_(plans,row)',{plans:[p,q],row:r}),/precedente non regolata/);
 const x={event:{requestId:'55555555-5555-4555-8555-555555555555',shiftId:id,person:'sara',role:'amministratore',action:'REGOLA'},settlement:{id:'55555555-5555-4555-8555-555555555555',adjustmentId:reqId,shiftId:id,person:'sara',paymentId:payId,cents:1000,direction:'Uscita',account:'Contanti',reference:'fixture'}};
 assert.equal(call(ctx,'verificaCatenaRettificheTest_(plans,row)',{plans:[p,x,q],row:r})[7],10);
 const detail=call(ctx,"dettagliRettificheReportTest_(plans,'sara','2026-12-15','2026-12-16','paid')",{plans:[p,x,q]})[0];
 assert.equal(detail.historicalCents,8000);assert.equal(detail.correctedCents,10000);assert.equal(detail.settledDeltaCents,1000);assert.equal(detail.pendingDeltaCents,1000);
});

test('native notification events retain legacy keys and show both extended dates; audit-less extended row does not invent an event',()=>{
 const ctx=setup(),r=night(),oldRow=old();oldRow[0]=nextId;
 const audit=[['2026-12-17T10:00:00Z','REGISTRA_PRESTAZIONE_TEST','sara','assistente',id,'Registrazione area personale (TEST)'],['2026-12-17T11:00:00Z','REGISTRA_PRESTAZIONE_TEST','sara','assistente',nextId,'Registrazione area personale (TEST)']];
 const fixed=Date.parse('2026-12-20T12:00:00Z');
 class FixedDate extends Date{constructor(...a){super(...(a.length?a:[fixed]));}static now(){return fixed;}}
 const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
 const sh={getLastColumn:()=>24},book={getSheetByName:n=>n==='Prestazioni'?sh:null};
 const missing=night();missing[0]=reqId;missing[1]='2026-12-17T12:00:00Z';
 Object.assign(ctx,{Date:FixedDate,book,turniExtendedRows_:()=>[r,oldRow,missing],notifRowsTest_:(b,n)=>n==='Audit'?audit:[],notifRegistroPrestazioniTest_:()=>[],notifStartTest_:()=>Date.parse('2026-12-01T00:00:00Z'),notifHashTest_:hash});
 const events=call(ctx,'notifEventsTest_(book)');
 assert.equal(events.length,2);
 const explicit=events.find(e=>e.description.includes('2026-12-16T06:00+01:00'));
 assert.ok(explicit);assert.match(explicit.description,/2026-12-15T22:00\+01:00/);
 assert.equal(explicit.key,hash(JSON.stringify([Date.parse(audit[0][0]),audit[0][1],'sara',id,audit[0][5]])));
 const legacy=events.find(e=>!e.description.includes('T22:00'));
 assert.equal(legacy.description,'Sara · 2026-12-15 · Assistenza');
 assert.equal(legacy.key,hash(JSON.stringify([Date.parse(audit[1][0]),audit[1][1],'sara',nextId,audit[1][5]])));
 assert.equal(call(ctx,"notifVisibleTest_(event,'staff','sonia')",{event:explicit}),false);
});

test('central and staff notification copies preserve approval identity and recipient isolation for overnight service',()=>{
 const row=night(),at='2026-12-17T10:00:00Z',op='MODIFICA_STATO_PRESTAZIONE',actor='fixture@example.invalid',detail='In attesa → Approvato';
 const audit=[[at,op,actor,'amministratore',id,detail]];
 const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
 const expected=hash(JSON.stringify([Date.parse(at),op,actor,id,detail]));
 const staff=J.patch(backend('ArchivioCorrezioniPrestazioniTest'),backend('NotificheAssistentiTest'),readers.sources['RettificheSaldateTest.gs'],c.flow);
 const outputs=[];
 for(const src of [j.common,staff.common]){
  const ctx=vm.createContext({dataPonte_:v=>String(v)});
  vm.runInContext(R.runtimeSource(read('modules/turni/domain.js'),read('modules/turni/service-interval.js'))+J.runtimeSource()+src,ctx);
  const fixed=Date.parse('2026-12-20T12:00:00Z');
  const sh={getLastColumn:()=>24},book={getSheetByName:n=>n==='Prestazioni'?sh:null};
  Object.assign(ctx,{Date:class extends Date{static now(){return fixed;}},book,turniExtendedRows_:()=>[row],notifRowsTest_:(b,n)=>n==='Audit'?audit:[],notifRegistroPrestazioniTest_:()=>[],notifStartTest_:()=>Date.parse('2026-12-01T00:00:00Z'),notifHashTest_:hash});
  const events=call(ctx,'notifEventsTest_(book)');assert.equal(events.length,1);
  const event=events[0];assert.equal(event.key,expected);
  assert.match(event.staffDetail,/2026-12-15T22:00\+01:00/);assert.match(event.staffDetail,/2026-12-16T06:00\+01:00/);
  assert.equal(call(ctx,"notifVisibleTest_(event,'staff','sara')",{event}),true);
  assert.equal(call(ctx,"notifVisibleTest_(event,'staff','sonia')",{event}),false);
  assert.equal(call(ctx,"notifVisibleTest_(event,'admin',actor)",{event,actor}),false);
  outputs.push(event);
 }
 assert.deepEqual(outputs[0],outputs[1]);
});
