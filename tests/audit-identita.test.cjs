const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(require('node:path').join(__dirname,'../backend/PonteArchivioPrivatoTest.gs'),'utf8');
function context(raw,mail='OWNER@example.invalid'){
 const calls={AUDIT_NAMES_TEST:0,PORTAL_USER_EMAIL:0};
 const ctx=vm.createContext({PropertiesService:{getScriptProperties:()=>({getProperty(k){calls[k]++;return k==='AUDIT_NAMES_TEST'?raw:mail;}})}});
 vm.runInContext(source,ctx);
 return {ctx,calls};
}
test('audit: preserve names, fallback and assistant special cases; one property read',()=>{
 const {ctx,calls}=context(JSON.stringify({'owner@example.invalid':' Nome fittizio ','bad':' ','long':'a'.repeat(101)}));
 for(let i=0;i<100;i++){
 assert.equal(ctx.auditNomeTest_(' OWNER@example.invalid '),'Nome fittizio');
 assert.equal(ctx.auditNomeTest_('missing'),'missing');
 assert.equal(ctx.auditNomeTest_('bad'),'bad');
 assert.equal(ctx.auditNomeTest_('long'),'long');
 assert.equal(ctx.auditNomeTest_('SARA'),'Sara');
 assert.equal(ctx.auditNomeTest_(''),'Non disponibile');
 assert.equal(ctx.auditPortalEmailTest_(),'owner@example.invalid');
 }
 assert.deepEqual(calls,{AUDIT_NAMES_TEST:1,PORTAL_USER_EMAIL:1});
});
test('audit: malformed and null mappings preserve fallback',()=>{
 for(const raw of ['{','null','[]','"text"']){
 const {ctx}=context(raw);
 assert.equal(ctx.auditNomeTest_('missing'),'missing');
 }
});
test('audit: separate executions use separate configuration',()=>{
 const a=context('{"x":"Uno"}'),b=context('{"x":"Due"}');
 assert.equal(a.ctx.auditNomeTest_('x'),'Uno');
 assert.equal(b.ctx.auditNomeTest_('x'),'Due');
});
