const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const crypto=require('node:crypto');
const path=require('node:path');
const root=path.join(__dirname,'..','promotion-candidate');
function read(name){return fs.readFileSync(path.join(root,name),'utf8');}
function context(name,properties,active,effective,reply={ok:true,environment:'PROD',test:true,data:{success:true}}){
 const out={title:'',setTitle(v){this.title=v;return this;},addMetaTag(){return this;},setFaviconUrl(){return this;}};
 const state={active,effective,requests:[],reply};
 const ctx=vm.createContext({PropertiesService:{getScriptProperties:()=>({getProperty:k=>properties[k]||null})},Session:{getActiveUser:()=>({getEmail:()=>state.active}),getEffectiveUser:()=>({getEmail:()=>state.effective})},HtmlService:{createHtmlOutputFromFile:()=>out},Utilities:{getUuid:()=>'00000000-0000-4000-8000-000000000001',computeHmacSha256Signature:(data,key)=>Array.from(crypto.createHmac('sha256',key).update(data).digest())},UrlFetchApp:{fetch:(url,opts)=>{state.requests.push({url,opts});return {getResponseCode:()=>200,getContentText:()=>JSON.stringify(state.reply)}}},console:{warn(){}}});
 vm.runInContext(read(name),ctx);
 return {ctx,state,out};
}
test('candidate admin preserves PROD gate, active/effective identity and authorized roles',()=>{
 const props={ENVIRONMENT:'PROD',ADMIN_EMAIL:'owner@example.test',ADMIN_EXTRA_EMAILS:'delegate@example.test',ADMIN_PROFILES_TEST:'{"owner@example.test":{"name":"Example Owner"}}'};
 const {ctx,state}=context('admin/AdminTest.gs',props,'owner@example.test','owner@example.test');
 assert.equal(ctx.checkAdmin_(),'owner@example.test');assert.equal(ctx.doGet().title,'Gestionale Marianna - Example');
 state.active=state.effective='delegate@example.test';assert.equal(ctx.checkAdmin_(),'delegate@example.test');assert.throws(()=>ctx.checkAdminOwner_());
 state.active='owner@example.test';assert.throws(()=>ctx.checkAdmin_(),/\[A2\]/);
 state.active=state.effective='stranger@example.test';assert.throws(()=>ctx.checkAdmin_(),/\[A3\]/);
 state.active=state.effective='owner@example.test';props.ENVIRONMENT='DEV';assert.throws(()=>ctx.doGet(),/Ambiente operativo/);
});
test('candidate personal retains signed PROD v2 request and rejects TEST response',()=>{
 const props={ENVIRONMENT:'PROD',PORTAL_USER_EMAIL:'person@example.test',BRIDGE_URL:'https://script.google.com/macros/s/synthetic/exec',BRIDGE_SECRET:'a'.repeat(64)};
 const {ctx,state}=context('personal/PonteIdentitaMariannaTest.gs',props,'person@example.test','person@example.test');
 assert.equal(ctx.doGet().title,'Gestionale Marianna - Marianna');
 assert.equal(ctx.leggiDatiMariannaPonteTest('spese','2026-01-01','2026-01-02').success,true);
 const p=JSON.parse(state.requests[0].opts.payload);
 assert.equal(p.version,2);assert.equal(p.email,'person@example.test');
 assert.equal(p.signature,crypto.createHmac('sha256',props.BRIDGE_SECRET).update(['PROD',String(p.timestamp),p.nonce,p.email,p.action,JSON.stringify(p.data)].join('\n')).digest('hex'));
 state.reply={ok:true,environment:'DEV',test:true,data:{success:true}};assert.throws(()=>ctx.leggiDatiMariannaPonteTest('spese','2026-01-01','2026-01-02'),/negato/);
 state.active='other@example.test';assert.throws(()=>ctx.doGet(),/Accesso non autorizzato/);
 state.active='person@example.test';props.ENVIRONMENT='DEV';assert.throws(()=>ctx.doGet(),/Ambiente operativo/);
});
test('all staged files parse; report names are consistent and diagnostic stays private',()=>{
 for(const file of ['admin/AdminTest.gs','personal/PonteIdentitaMariannaTest.gs','central/ReportPrestazioniPonteTest.gs'])new vm.Script(read(file));
 for(const file of ['personal/PonteMarianna.html','staff/AreaPersonale.html']){
  const html=read(file);const scripts=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)];assert.ok(scripts.length);for(const s of scripts)new vm.Script(s[1]);assert.ok(!html.includes('_TEST.pdf'));assert.ok(!html.includes('dati fittizi'));
 }
 const report=read('central/ReportPrestazioniPonteTest.gs');assert.ok(report.includes('function diagnosticaReportPrestazioniTest_()'));assert.ok(!report.includes('function diagnosticaReportPrestazioniTest()'));assert.ok(!report.includes('_TEST.pdf'));assert.ok(report.includes('righeEffettiveRettificheTest_'));assert.ok(report.includes('dettagliRettificheReportTest_'));
});
