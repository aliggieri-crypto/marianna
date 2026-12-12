const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync('backend/PonteMarianna.html','utf8');
function setup(){
 let now=100000,day='2026-12-12',from='2025-12-01',to='2026-11-30';
 const calls=[];
 const runner=(success,failure)=>new Proxy({}, {get(_,name){if(name==='withSuccessHandler')return fn=>runner(fn,failure);if(name==='withFailureHandler')return fn=>runner(success,fn);return (...args)=>{if(name==='syncError')throw Error('sync');calls.push({name,args,success,failure});};}});
 const ctx=vm.createContext({Date:{now:()=>now},monteToday:()=>day,$:q=>({value:q==='#start'?from:to}),portalLoadingRunner_:()=>runner()});
 const a=html.indexOf('let mariannaReadEpoch='),b=html.indexOf('/** Finestra interna',a);assert.ok(a>=0&&b>a);vm.runInContext(html.slice(a,b),ctx);
 const run=code=>vm.runInContext(code,ctx);
 return {run,calls,advance:n=>now+=n,day:()=>day='2026-12-13',period:()=>from='2025-11-01'};
}
test('session reuse survives elapsed time and respects date and filter',()=>{
 const s=setup();s.run("mariannaRemember_('home',mariannaReadKey_('home'),mariannaReadEpoch);mariannaRemember_('budget',mariannaReadKey_('budget'),mariannaReadEpoch)");
 assert.equal(s.run("mariannaCanReuse_('home')"),true);assert.equal(s.run("mariannaCanReuse_('budget')"),true);
 for(const minutes of [1,5,15,30]){s.advance(minutes*60000);assert.equal(s.run("mariannaCanReuse_('home')"),true);assert.equal(s.run("mariannaCanReuse_('budget')"),true);}s.period();assert.equal(s.run("mariannaCanReuse_('budget')"),false);
 s.run("mariannaRemember_('home',mariannaReadKey_('home'),mariannaReadEpoch)");s.day();assert.equal(s.run("mariannaCanReuse_('home')"),false);
});
test('write start, concurrent writes, success, failure and sync error invalidate reads',()=>{
 const s=setup(),remember="mariannaRemember_('home',mariannaReadKey_('home'),mariannaReadEpoch)";
 s.run(remember);s.run("let prior=mariannaReadEpoch;let result='';mariannaWriteRunner_().withSuccessHandler(r=>result=r).withFailureHandler(()=>{}).save('a',2);");
 assert.equal(s.run("mariannaCanReuse_('home')"),false);s.run(remember);assert.equal(s.run("mariannaCanReuse_('home')"),false);
 s.run("mariannaWriteRunner_().withSuccessHandler(()=>{}).withFailureHandler(()=>{}).other()");
 assert.deepEqual(s.calls[0].args,['a',2]);s.calls[0].success('ok');assert.equal(s.run('result'),'ok');assert.equal(s.run('mariannaWrites'),1);
 s.calls[1].failure('bad');assert.equal(s.run('mariannaWrites'),0);
 s.run("mariannaRemember_('home',mariannaReadKey_('home'),prior)");assert.equal(s.run("mariannaCanReuse_('home')"),false);
 s.run(remember);assert.throws(()=>s.run("mariannaWriteRunner_().syncError()"));assert.equal(s.run('mariannaWrites'),0);assert.equal(s.run("mariannaCanReuse_('home')"),false);
});
test('review reuse and manual refresh preserve transaction checks',()=>{
 assert.match(html,/if\(!mariannaCanReuse_\('home'\)\)simpleLoad\(\)/);
 assert.match(html,/tab!=='budget'\|\|!mariannaCanReuse_\('budget'\)/);
 assert.match(html,/\$\('#simpleReload'\)\.addEventListener\('click',simpleLoad\)/);
 assert.match(html,/\$\('#simpleBudgetReload'\)\.addEventListener\('click',\(\)=>refresh\(\)\)/);
 assert.match(html,/mariannaReviewPart_\(seq,'hours'\)/);assert.match(html,/mariannaReviewPart_\(seq,'payments'\)/);assert.match(html,/mariannaFreshRead_\('homeMariannaTest'\)/);assert.match(html,/mariannaFreshRead_\('anteprimaPagamentoMariannaPonteTest'/);
 assert.match(html,/else\{reviewSnapshot=r;simpleRenderReview\(r\);reviewRendered=true;[^\n]*simpleLoadHours\(seq,r\);simpleLoadPayments\(seq,r\)/);
});

test('previous rendered views and form selections survive navigation',()=>{
 assert.match(html,/if\(!homeRendered\)simpleResetHome/);
 assert.match(html,/if\(!reviewRendered\)\{/);
 assert.match(html,/if\(!budgetRendered\)\$\('#budgetResult'\)/);
 assert.match(html,/if\(!moveOpened&&!moveRequest\)/);
 assert.match(html,/if\(!expenseCategoriesAt\)select.replaceChildren/);
 assert.match(html,/out.inert=true/);
});

test('transaction preflight refuses changed or missing records',()=>{const s=setup();assert.equal(s.run("sameReviewItem_({id:'a',status:'Approvato'},{id:'a',status:'In attesa'})"),false);assert.equal(s.run("samePaymentItems_(null,{},[])"),false);assert.equal(s.run("samePaymentItems_({test:true,person:'sara',from:'a',to:'b',canConfirm:true,items:[{id:'a',cents:200}],excluded:[]},{person:'sara',from:'a',to:'b',items:[{id:'a',cents:100}]},[{id:'a',cents:100}])"),false);});
