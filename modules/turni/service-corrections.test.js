'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),crypto=require('node:crypto');
const D=require('./domain'),I=require('./service-interval'),R=require('./service-readers'),C=require('./service-corrections');
const read=f=>fs.readFileSync(path.resolve(__dirname,'../..',f),'utf8');
const registration=read('backend/RegistrazionePrestazioniPonteTest.gs');
const source=read('backend/CorrezioniPrestazioniTest.gs'),flow=read('backend/FlussoCorrezioniPrestazioniTest.gs');
const candidate=C.patch(registration,source,flow);
const id='11111111-1111-4111-8111-111111111111',payId='mpay-22222222-2222-4222-8222-222222222222';
const row=()=>[id,'timestamp','2026-12-15','sara','Sara','09:00','10:00',1,'Assistenza','',0,0,'','','Approvato','','Area personale TEST','','','','','Non saldato'];
const night=()=>I.extend(D,row(),'2026-12-15T22:00+01:00','2026-12-16T06:00+01:00');
const edit=(extra={})=>({activity:'Assistenza',date:'2026-12-15',start:'22:00',end:'07:00',startLocal:'2026-12-15T22:00+01:00',endLocal:'2026-12-16T07:00+01:00',mezzo:'',notes:'',ticketCents:0,withForfait:false,...extra});
const context=(extra={})=>({role:'amministratore',reason:'Orario verificato',operation:'MODIFICA',hasPaymentDetail:false,rateCents:1000,forfaitCents:2500,otherRows:[],...extra});
function run(r,e,c){
 const ctx=vm.createContext({row:r,edit:e,context:c,controlloDatePonte_:p=>p,dataPonte_:v=>String(v),denaroPonte_:v=>Math.round(Number(v)*100),
  correzioneDigestTest_:v=>crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex')});
 vm.runInContext(R.runtimeSource(read('modules/turni/domain.js'),read('modules/turni/service-interval.js'))+C.runtimeSource(),ctx);
 vm.runInContext(candidate.validator+'\n'+candidate.correction+'\n'+candidate.flow,ctx);
 const begin=registration.indexOf('function calcolaCompensoPrestazionePonteTest_('),end=registration.indexOf('/** Configurazione riservata',begin);
 vm.runInContext(registration.slice(begin,end),ctx);
 return {ctx,plan:()=>JSON.parse(vm.runInContext('JSON.stringify(pianoCorrezionePrestazioneTest_(row,edit,context))',ctx))};
}
test('candidate validator and pure correction flow are not deployable; legacy validator remains unchanged',()=>{
 assert.equal(candidate.deployable,false);assert.equal(candidate.writerAllowed,false);
 for(const code of [candidate.validator,candidate.correction,candidate.flow])new vm.Script(code);
 assert.ok(registration.includes('b<=a||'));
 assert.throws(()=>C.patch(registration,source.replace('after[8]=v.activity;','after[8]=0;'),flow),/CORRECTION_ANCHOR_MISMATCH/);
});
test('unpaid extended correction preserves before, uses actual duration, resets approval and keeps one record',()=>{
 const r=night(),before=JSON.stringify(r),plan=run(r,edit(),context()).plan();
 assert.equal(JSON.stringify(r),before);assert.deepEqual(plan.before,r);assert.equal(plan.after.length,24);
 assert.equal(plan.after[23],'2026-12-16T07:00+01:00');assert.equal(plan.after[7],9);
 assert.equal(plan.calculation.totalCents,9000);assert.equal(plan.after[14],'In attesa');
 assert.equal(plan.after[12],'');assert.equal(plan.after[13],'');assert.ok(plan.editable.includes(23));assert.equal(plan.requiresNewAdminDecision,true);
});
test('extended time cannot be dropped, mismatched and partial offsets fail; new overlap crosses date',()=>{
 const r=night(),e=edit(),c=context(),legacy={...e};delete legacy.startLocal;delete legacy.endLocal;
 assert.throws(()=>run(r,legacy,c).plan());
 assert.throws(()=>run(r,{...e,end:'08:00'},c).plan(),/incoerente/);
 assert.throws(()=>run(r,{...e,endLocal:undefined},c).plan());
 const other=row();other[0]='33333333-3333-4333-8333-333333333333';other[2]='2026-12-16';other[5]='06:30';other[6]='07:30';
 assert.throws(()=>run(r,e,context({otherRows:[other]})).plan(),/sovrapposta/);
 other[5]='07:00';other[6]='08:00';assert.equal(run(r,e,context({otherRows:[other]})).plan().after[7],9);
});
test('paid extended correction produces only a historical delta and one adjustment, no overwritten payment',()=>{
 const r=night();r[12]=80;r[13]=80;r[20]=payId;r[21]='Saldato';
 const c=context({operation:'RETTIFICA',confirmedPaymentId:payId,paidCents:8000,previousAdjustmentCents:0,historicalRateCents:1000,rateCents:2000,hasPaymentDetail:true});
 const {ctx,plan}=run(r,edit(),c);const p=plan();
 assert.equal(p.after,null);assert.deepEqual(p.before,r);assert.equal(p.corrected[12],80);assert.equal(p.corrected[13],80);assert.equal(p.corrected[20],payId);assert.equal(p.deltaCents,1000);
 assert.equal(p.calculation.totalCents,9000);
 ctx.snapshot={row:r,events:[],reports:[],revision:'revision-1',calculationContext:c};
 ctx.cmd={action:'CORREGGI',requestId:'44444444-4444-4444-8444-444444444444',shiftId:id,revision:'revision-1',operation:'RETTIFICA',edit:edit(),reason:'Orario verificato',reportId:'',reportRevision:null};
 const f=JSON.parse(vm.runInContext("JSON.stringify(pianoFlussoPrestazioniTest_(snapshot,cmd,{role:'amministratore',id:'fixture'},'2026-12-20T08:00:00Z'))",ctx));
 assert.equal(f.shift,null);assert.equal(f.adjustment.deltaCents,1000);assert.equal(f.adjustment.status,'PENDENTE');assert.deepEqual(f.event.before,r);
 assert.equal(f.adjustment.corrected[23],'2026-12-16T07:00+01:00');
});
test('annulment preserves explicit interval; legacy same-day edits stay 22 columns and historical semantics',()=>{
 const r=night(),p=run(r,{},context({operation:'ANNULLA'})).plan();
 assert.equal(p.after[14],'Annullato');assert.deepEqual(p.after.slice(22),r.slice(22));
 const legacy=row(),e={activity:'Assistenza',date:'2026-12-15',start:'09:00',end:'10:30',mezzo:'',notes:'',ticketCents:0,withForfait:false};
 const q=run(legacy,e,context()).plan();assert.equal(q.after.length,22);assert.equal(q.calculation.totalCents,1500);assert.ok(!q.editable.includes(22));
});
test('paid accompanying service preserves one historical forfait, no additional payment for a longer night',()=>{
 const r=night();Object.assign(r,{8:'Accompagnamento',9:'Treno',10:5,11:25,12:0,13:30,20:payId,21:'Saldato'});
 const c=context({operation:'RETTIFICA',confirmedPaymentId:payId,paidCents:3000,previousAdjustmentCents:0,historicalRateCents:null,hasPaymentDetail:true,forfaitCents:9999});
 const e=edit({activity:'Accompagnamento',mezzo:'Treno',ticketCents:500,withForfait:true});
 const p=run(r,e,c).plan();assert.equal(p.deltaCents,0);assert.equal(p.calculation.forfaitCents,2500);assert.equal(p.calculation.refundCents,500);assert.equal(p.calculation.workCents,0);
});
