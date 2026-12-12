const {test}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const context=vm.createContext({dataPonte_:v=>String(v),denaroPonte_:v=>{const n=Number(v||0);if(!Number.isFinite(n)||n<0)throw Error('money');return Math.round(n*100)},controlloDatePonte_:p=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(p.from)||new Date(p.from).toISOString().slice(0,10)!==p.from)throw Error('date');return p}});
for(const file of ['RegistrazionePrestazioniPonteTest.gs','CorrezioniPrestazioniTest.gs'])vm.runInContext(fs.readFileSync('backend/'+file,'utf8'),context);
const plan=(r,e,c)=>context.pianoCorrezionePrestazioneTest_(r,e,c);
const id='11111111-1111-4111-8111-111111111111';
const row=()=>[id,'2026-01-01','2026-01-02','sara','Test','09:00','12:00',3,'Assistenza','',0,0,'','','Approvato','','TEST','admin','2026-01-02','','','Non saldato'];
const edit=()=>({activity:'Assistenza',date:'2026-01-02',start:'09:00',end:'13:00',mezzo:'',notes:'',ticketCents:0,withForfait:false});
const ctx=()=>({role:'amministratore',reason:'Test',operation:'MODIFICA',hasPaymentDetail:false,otherRows:[],rateCents:1000,forfaitCents:1500});
const paid=()=>{const r=row();r[12]=30;r[13]=30;r[20]='payment-test';r[21]='Saldato';return r};
const pc=()=>({...ctx(),operation:'RETTIFICA',confirmedPaymentId:'payment-test',paidCents:3000,historicalRateCents:1000,previousAdjustmentCents:0,hasPaymentDetail:true});
test('unpaid correction recalculates and resets approval without mutating input',()=>{const r=row(),before=JSON.stringify(r),p=plan(r,edit(),ctx());assert.equal(p.calculation.totalCents,4000);assert.equal(p.after[14],'In attesa');assert.equal(p.after[17],'');assert.equal(p.after[7],4);assert.equal(p.requiresNewAdminDecision,true);assert.equal(JSON.stringify(r),before)});
test('roles, reason, invalid dates, unknown fields and overlapping shifts rejected',()=>{for(const role of ['marianna','sara','sonia',''])assert.throws(()=>plan(row(),edit(),{...ctx(),role}));assert.throws(()=>plan(row(),edit(),{...ctx(),reason:' '}));assert.throws(()=>plan(row(),{...edit(),date:'2026-02-30'},ctx()));assert.throws(()=>plan(row(),{...edit(),person:'sonia'},ctx()));const other=row();other[0]='other';other[5]='12:30';other[6]='14:00';assert.throws(()=>plan(row(),edit(),{...ctx(),otherRows:[other]}),/sovrapposta/)});
test('cancel keeps original, cancelled rows cannot be modified',()=>{const r=row(),p=plan(r,{}, {...ctx(),operation:'ANNULLA'});assert.equal(p.after[0],id);assert.equal(p.after[14],'Annullato');assert.equal(r[14],'Approvato');assert.throws(()=>plan(p.after,edit(),ctx()));});
test('paid shift cannot be directly changed or cancelled; inconsistent references rejected',()=>{assert.throws(()=>plan(paid(),edit(),ctx()));assert.throws(()=>plan(paid(),{}, {...pc(),operation:'ANNULLA'}));assert.throws(()=>plan(paid(),edit(),{...pc(),confirmedPaymentId:'wrong'}));assert.throws(()=>plan(row(),edit(),{...ctx(),hasPaymentDetail:true}));});
test('paid adjustments are positive, negative or zero and preserve payment',()=>{const r=paid(),original=JSON.stringify(r);for(const [end,delta,direction] of [['13:00',1000,'DA_CORRISPONDERE'],['11:00',-1000,'DA_RECUPERARE']]){const p=plan(r,{...edit(),end},pc());assert.equal(p.after,null);assert.equal(p.deltaCents,delta);assert.equal(p.direction,direction);assert.equal(p.paymentId,'payment-test');assert.equal(p.editable.length,0)}assert.equal(plan(r,{...edit(),end:'12:00',notes:'Corrected'},pc()).deltaCents,0);assert.equal(plan(r,edit(),{...pc(),previousAdjustmentCents:500}).deltaCents,500);assert.equal(JSON.stringify(r),original);assert.throws(()=>plan(r,edit(),{...pc(),historicalRateCents:null}));});
test('existing accompaniment forfait stays frozen; new accompaniment uses configured forfait',()=>{const r=row(),e={...edit(),activity:'Accompagnamento',mezzo:'Treno',withForfait:true,ticketCents:300};assert.equal(plan(r,e,ctx()).calculation.totalCents,1800);r[8]='Accompagnamento';r[9]='Autobus';r[11]=12;assert.equal(plan(r,e,ctx()).calculation.totalCents,1500);});

const crypto=require('node:crypto');
context.correzioneDigestTest_=data=>crypto.createHash('sha256').update(JSON.stringify(data)).digest('hex');
vm.runInContext(fs.readFileSync('backend/FlussoCorrezioniPrestazioniTest.gs','utf8'),context);
const workflow=(s,c,a)=>context.pianoFlussoPrestazioniTest_(s,c,a,'2026-12-12T10:00:00Z');
const admin={id:'admin@example.invalid',role:'amministratore'},sara={id:'sara',role:'staff'},sonia={id:'sonia',role:'staff'};
const req=n=>'22222222-2222-4222-8222-'+String(n).padStart(12,'0');
const snap=()=>({row:row(),revision:'r1',events:[],reports:[],calculationContext:ctx()});
const reportCmd=()=>({action:'SEGNALA',requestId:req(1),shiftId:id,revision:'r1',category:'DATA_ORARIO',description:'Orario da verificare'});
const correction=()=>({action:'CORREGGI',requestId:req(2),shiftId:id,revision:'r1',operation:'MODIFICA',edit:edit(),reason:'Correzione orario',reportId:'',reportRevision:null});
const decision=(action)=>({action,requestId:req(3),shiftId:id,revision:'r1',reportId:req(1),reportRevision:1,reason:'Verifica effettuata'});
test('staff may report only their own shifts; new report never mutates shift and notifies admins',()=>{
 const s=snap(),before=JSON.stringify(s),p=workflow(s,reportCmd(),sara);
 assert.equal(p.report.status,'IN_ATTESA');assert.equal(p.shift,null);assert.equal(p.notifications[0].role,'admin');assert.equal(JSON.stringify(s),before);
 for(const a of [sonia,admin,{id:'marianna',role:'marianna'}])assert.throws(()=>workflow(s,reportCmd(),a));
 assert.throws(()=>workflow(s,{...reportCmd(),description:' '},sara));
 assert.throws(()=>workflow({...s,reports:[p.report]},{...reportCmd(),requestId:req(4)},sara),/già una segnalazione/);
});
test('request retry is idempotent and changed payload or stale revision rejected',()=>{
 const s=snap(),p=workflow(s,reportCmd(),sara),next={...s,revision:'r2',events:[p.event],reports:[p.report]};
 assert.equal(workflow(next,reportCmd(),sara).duplicate,true);
 assert.throws(()=>workflow(next,{...reportCmd(),description:'Changed'},sara),/già utilizzato/);
 assert.throws(()=>workflow(next,correction(),admin),/cambiata/);
});
test('report lifecycle, revision checks and acceptance only as part of correction plan',()=>{
 const s=snap(),p=workflow(s,reportCmd(),sara);s.reports=[p.report];s.events=[p.event];
 const examined=workflow(s,decision('ESAMINA'),admin);assert.equal(examined.report.status,'IN_ESAME');
 assert.throws(()=>workflow(s,decision('RESPINGI'),sara));
 const rejected=workflow(s,decision('RESPINGI'),admin);assert.equal(rejected.report.status,'RESPINTA');assert.equal(rejected.shift,null);
 assert.equal(rejected.notifications[0].target,'sara');
 s.reports=[examined.report];assert.throws(()=>workflow(s,decision('RESPINGI'),admin),/cambiata/);
 const cmd={...correction(),reportId:req(1),reportRevision:2};
 const c=workflow(s,cmd,admin);assert.equal(c.report.status,'ACCOLTA');assert.equal(c.report.correctionId,cmd.requestId);assert.equal(c.shift.after[14],'In attesa');
 assert.equal(c.shift.requiresNewAdminDecision,true);assert.ok(c.notifications.some(n=>n.role==='marianna'));
 assert.throws(()=>workflow(s,{...cmd,edit:{...edit(),start:'14:00'}},admin));
 assert.equal(s.reports[0].status,'IN_ESAME');
});
test('correction and cancellation only by admin; paid correction is a separate pending adjustment',()=>{
 const s=snap();assert.throws(()=>workflow(s,correction(),sara));assert.throws(()=>workflow(s,correction(),{id:'marianna',role:'marianna'}));
 const cancel=workflow(s,{...correction(),operation:'ANNULLA',edit:{}},admin);assert.equal(cancel.shift.after[14],'Annullato');assert.equal(s.row[14],'Approvato');
 const p=workflow({...s,row:paid(),calculationContext:pc()},{...correction(),operation:'RETTIFICA'},admin);
 assert.equal(p.shift,null);assert.equal(p.adjustment.deltaCents,1000);assert.equal(p.adjustment.status,'PENDENTE');assert.equal(p.adjustment.paymentId,'payment-test');
 assert.throws(()=>workflow({...s,row:paid(),calculationContext:pc()},correction(),admin));
});
test('history projection limits staff to own corrections, hides report and actor internals',()=>{
 const s=snap(),p=workflow(s,correction(),admin);const entries=[p.event,{...p.event,person:'sonia'},workflow(s,reportCmd(),sara).event];
 const own=context.storicoFlussoPrestazioniTest_(entries,sara);assert.equal(own.length,1);assert.equal(own[0].person,'sara');assert.equal(own[0].actor,undefined);assert.equal(own[0].fingerprint,undefined);
 assert.equal(context.storicoFlussoPrestazioniTest_(entries,{id:'marianna',role:'marianna'}).length,2);
 assert.equal(context.storicoFlussoPrestazioniTest_(entries,admin)[0].actor,admin.id);
 assert.throws(()=>context.storicoFlussoPrestazioniTest_(entries,{id:'other',role:'staff'}));
});
