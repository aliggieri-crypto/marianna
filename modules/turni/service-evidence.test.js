'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const D=require('./domain'),I=require('./service-interval'),R=require('./service-readers'),E=require('./service-evidence');
const read=f=>fs.readFileSync(path.resolve(__dirname,f),'utf8');
const names=['performance-handoff.js','legacy-adapter.js','legacy-evidence.js','notice-policy.js','apps-script-bridge.js'];
const sources=Object.fromEntries(names.map(n=>[n,read(n)]));
const p=E.patch(sources);
const id='11111111-1111-4111-8111-111111111111';
const payload={id,person:'sara',date:'2026-12-15',start:'22:00',end:'06:00',activity:'Assistenza',notes:'',mezzo:'',ticketCents:0,withForfait:false,startLocal:'2026-12-15T22:00+01:00',endLocal:'2026-12-16T06:00+01:00'};
const digest=s=>crypto.createHash('sha256').update(s).digest('hex');
const row=()=>I.extend(D,[id,'timestamp',payload.date,'sara','Sara','09:00','10:00',1,'Assistenza','',0,0,'','','In attesa','','Area personale TEST','','','','','Non saldato'],payload.startLocal,payload.endLocal);
const context=()=>{const ctx=vm.createContext({digest});vm.runInContext([read('domain.js'),...names.slice(0,4).map(n=>p[n])].join('\n;\n'),ctx);return ctx;};
const call=(ctx,expr,args={})=>{ctx.json=JSON.stringify(args);return JSON.parse(vm.runInContext('JSON.stringify((()=>{const x=JSON.parse(json);return '+expr+';})())',ctx));};
test('explicit payload hash includes both offsets, ordinary payload hash remains unchanged',()=>{
 const ctx=context(),legacy={...payload,date:'2026-12-15',start:'09:00',end:'10:00'};delete legacy.startLocal;delete legacy.endLocal;
 const H=require('./performance-handoff');
 assert.equal(call(ctx,'digest(TurniPerformanceHandoff.canonical(TurniPerformanceHandoff.normalized(x)))',legacy),digest(H.canonical(H.normalized(legacy))));
 const a=call(ctx,'TurniPerformanceHandoff.normalized(x)',payload);assert.deepEqual(a,payload);
 const fall={...payload,date:'2027-10-31',start:'02:10',end:'03:00',startLocal:'2027-10-31T02:10+02:00',endLocal:'2027-10-31T03:00+01:00'};
 const hash=v=>call(ctx,'digest(TurniPerformanceHandoff.canonical(TurniPerformanceHandoff.normalized(x)))',v);
 assert.notEqual(hash(fall),hash({...fall,startLocal:'2027-10-31T02:10+01:00'}));
 const missing={...fall};delete missing.endLocal;assert.throws(()=>hash(missing),/INVALID_COMMAND/);
 assert.throws(()=>hash({...fall,start:'02:11'}),/INVALID_COMMAND/);
});
test('readback binds exact complete interval, effective row, identity and audit formula, manual association requires exact preview',()=>{
 const ctx=context(),rows=[row()],audits=[['timestamp','REGISTRA_PRESTAZIONE_TEST','sara','assistente',id,'']],plans=[];
 let formula=false,effective=null;
 const sh=(data,w)=>({getLastColumn:()=>w,getLastRow:()=>data.length+1,getRange(r,c,n,cols){assert.equal(cols,w);return {getValues:()=>data.slice(r-2,r-2+n),getFormulas:()=>Array.from({length:n},()=>Array(w).fill(formula?'=1':''))};}});
 const book={getSheetByName:n=>n==='Prestazioni'?sh(rows,24):n==='Audit'?sh(audits,6):{}};
 Object.assign(ctx,{archive:()=>book,readServiceRows:()=>rows,validateServiceInterval:(r,d,a,b)=>R.extended(r,d,a,b),readPlans:()=>plans,effectiveRows:x=>effective||x,normalizeRow:x=>x,date:x=>x,cents:x=>Math.round(Number(x||0)*100),authorized:()=>true,validate:x=>x,save(){throw Error('no write');}});
 vm.runInContext("const H=TurniPerformanceHandoff,A=TurniLegacyAdapter.create({H,E:TurniLegacyEvidence,digest,archive,authorized,validate,save,normalizeRow,date,cents,readPlans,effectiveRows,readServiceRows,validateServiceInterval});const api=A.make('sara','staff',{id:'sara',role:'staff'}),manager=A.make('fixture','admin',{id:'manager',role:'admin'});",ctx);
 const q={performanceId:id,shiftId:'shift',personId:'sara',originalActorRole:'staff',originalActorId:'sara',expectedDigest:call(ctx,'digest(H.canonical(H.normalized(x)))',payload)};
 assert.equal(call(ctx,'api.readAuthoritative(x)',q).status,'registered');
 assert.equal(call(ctx,'api.readLinkedStatus(x)',q).status,'registered');
 assert.throws(()=>call(ctx,'manager.readManualAssociation(x)',{...q,operation:'linkPerformance'}),/PERFORMANCE_DRAFT_REVIEW_REQUIRED/);
 const preview=call(ctx,'manager.readManualAssociation(x)',{...q,operation:'linkPerformance',preview:true}).preview;
 assert.equal(preview.startLocal,payload.startLocal);assert.equal(preview.endLocal,payload.endLocal);
 assert.match(preview.fingerprint,/^[a-f0-9]{64}$/);
 assert.equal(Object.hasOwn(preview,'notes'),false);
 const list=call(ctx,'manager.readManualCandidates(x)',{personId:'sara',date:payload.date,excludedIds:[]});
 assert.equal(list.length,1);assert.equal(list[0].endLocal,payload.endLocal);
 assert.throws(()=>call(ctx,'api.readManualAssociation(x)',{...q,operation:'linkPerformance',preview:true}),/FORBIDDEN/);
 assert.deepEqual(call(ctx,'manager.readManualCandidates(x)',{personId:'sara',date:payload.date,excludedIds:[id]}),[]);
 formula=true;assert.throws(()=>call(ctx,'api.readAuthoritative(x)',q));formula=false;
 effective=[I.extend(D,row().slice(0,22),payload.startLocal,'2026-12-16T07:00+01:00')];assert.throws(()=>call(ctx,'api.readAuthoritative(x)',q));effective=null;
 rows[0]=I.extend(D,row().slice(0,22),payload.startLocal,'2026-12-16T07:00+01:00');assert.throws(()=>call(ctx,'api.readAuthoritative(x)',q));
 // Native journal shape and exact native audit delimiter, as emitted by
 // ArchivioCorrezioniPrestazioniTest.gs and FlussoCorrezioniPrestazioniTest.gs.
 const before=row(),after=before.slice();after[14]='Annullato';
 const requestId='22222222-2222-4222-8222-222222222222';
 rows[0]=after;
 plans.push({event:{action:'CORREGGI',operation:'ANNULLA',shiftId:id,requestId,role:'amministratore',person:'sara',actor:'fixture@example.invalid',before,after}});
 assert.deepEqual(call(ctx,"manager.verifiedAnnulments('sara')"),[]);
 audits.push(['timestamp','FLUSSO_PRESTAZIONI_TEST','fixture@example.invalid','amministratore',id,'CORREGGI · ANNULLA · '+requestId]);
 assert.deepEqual(call(ctx,"manager.verifiedAnnulments('sara')"),[id]);
 assert.equal(call(ctx,'api.readLinkedStatus(x)',q).status,'annulled');
 assert.throws(()=>call(ctx,"api.verifiedAnnulments('sara')"),/FORBIDDEN/);
 formula=true;assert.deepEqual(call(ctx,"manager.verifiedAnnulments('sara')"),[]);formula=false;
 audits[1][2]='other@example.invalid';assert.deepEqual(call(ctx,"manager.verifiedAnnulments('sara')"),[]);

});
test('night evidence finds previous-day overlap and ambiguity without automatic association',()=>{
 const ctx=context(),record={id,personId:'sara',date:payload.date,start:payload.start,end:payload.end,startLocal:payload.startLocal,endLocal:payload.endLocal,status:'Approvato'};
 const shift={id:'shift',personId:'sara',start:D.instant('2026-12-16T05:30+01:00'),end:D.instant('2026-12-16T06:30+01:00')};
 const result=(r,s=shift)=>call(ctx,'TurniNoticePolicy.evidence(TurniDomain,x.shift,x.records)',{shift:s,records:[r]});
 assert.equal(result(record),'overlap');
 assert.equal(result(record,{...shift,start:D.instant('2026-12-16T06:00+01:00')}),'absent');
 assert.equal(result({...record,endLocal:'2026-12-16T07:00+01:00'}),'ambiguous');
 assert.equal(result({...record,status:'Annullato'}),'ambiguous');
 assert.equal(result({...record,status:'Annullato',annulmentVerified:true}),'absent');
 assert.equal(result({...record,personId:'sonia'}),'absent');
});
test('source anchor drift fails closed, no extended writer route',()=>{
 assert.throws(()=>E.patch({...sources,'legacy-adapter.js':sources['legacy-adapter.js'].replace('v.length===22','v.length===21')}),/EVIDENCE_ANCHOR_MISMATCH/);
 assert.ok(p['apps-script-bridge.js'].includes('save:registraPrestazioneManualePonteTest_'));
 for(const s of Object.values(p))new vm.Script(s);
});
