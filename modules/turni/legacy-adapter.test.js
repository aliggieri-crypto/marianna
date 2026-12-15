'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const A=require('./legacy-adapter'),H=require('./performance-handoff'),E=require('./legacy-evidence');
const digest=s=>crypto.createHash('sha256').update(s).digest('hex');
const id='11111111-1111-4111-8111-111111111111',actor={role:'staff',id:'sara'};
const p={id,person:'sara',date:'2026-12-15',start:'09:30',end:'10:42',activity:'Assistenza',mezzo:'',notes:'=nota',ticketCents:0,withForfait:false};
function fixture(){
 let rows=[],audit=[],plans=[],formula=false,allowed=true,locked=false,calls=0;
 const sheet=(data,width)=>({getLastRow:()=>data.length+1,getRange(r,c,n,w){assert.equal(w,width);return {getValues:()=>data.slice(r-2,r-2+n),getFormulas:()=>[Array(width).fill(formula?'=1':'')]};}});
 const adapter=A.create({H,E,digest,archive:()=>({getSheetByName:n=>n==='Prestazioni'?sheet(rows,22):n==='Audit'?sheet(audit,6):n==='Registro correzioni prestazioni'?{}:null}),
  authorized:(role,identity)=>allowed&&role==='staff'&&identity==='sara',validate:x=>({...x,minutes:72}),
  save(x,who,role,guard){calls++;assert.equal(who,'sara');assert.equal(role,'assistente');locked=true;try{if(!guard())throw Error('guard');rows.push([x.id,'timestamp',x.date,x.person,'A',x.start,x.end,1.2,x.activity,x.mezzo,x.ticketCents/100,0,'','','In attesa','','Area personale TEST','','',x.notes,'','Non saldato']);audit.push(['timestamp','REGISTRA_PRESTAZIONE_TEST',who,role,x.id,'']);}finally{locked=false;}},
  normalizeRow:x=>x,date:x=>x,cents:x=>Math.round(Number(x||0)*100),readPlans:()=>plans,effectiveRows:x=>x});
 const api=adapter.make('sara','staff',actor);
 const q={performanceId:id,personId:'sara',shiftId:'shift',originalActorRole:'staff',originalActorId:'sara',expectedDigest:digest(H.canonical(H.normalized(p)))};
 return {api,q,rows,audit,plans,formula:v=>formula=v,allow:v=>allowed=v,calls:()=>calls,locked:()=>locked};
}
test('legacy adapter saves through existing registrar callback, proves exact row/audit and prevents reused IDs',()=>{
 const f=fixture();assert.equal(f.api.assertUnused(id,actor),true);f.api.saveLegacy(p,actor);
 assert.equal(f.calls(),1);assert.equal(f.locked(),false);
 assert.equal(f.api.assertUnused(id,actor),false);
 assert.equal(f.api.readAuthoritative(f.q).status,'registered');
 assert.throws(()=>f.api.saveLegacy(p,actor),/guard/);assert.equal(f.rows.length,1);
});
test('legacy adapter blocks formula, wrong source/person, duplicate audit, correction before link and revoked access',()=>{
 const f=fixture();f.api.saveLegacy(p,actor);
 f.formula(true);assert.throws(()=>f.api.readAuthoritative(f.q));f.formula(false);
 f.rows[0][16]='Admin manuale TEST';assert.throws(()=>f.api.readAuthoritative(f.q));f.rows[0][16]='Area personale TEST';
 f.audit.push(f.audit[0]);assert.throws(()=>f.api.readAuthoritative(f.q));f.audit.pop();
 f.plans.push({event:{shiftId:id,action:'CORREGGI'}});assert.throws(()=>f.api.readAuthoritative(f.q));f.plans.pop();
 f.rows[0][14]='Annullato';assert.throws(()=>f.api.readAuthoritative(f.q));f.rows[0][14]='In attesa';
 f.allow(false);assert.throws(()=>f.api.assertUnused(id,actor));assert.throws(()=>f.api.readAuthoritative(f.q));
});
