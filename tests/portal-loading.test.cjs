const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const files=['Admin','PonteMarianna','AreaPersonale','Marianna'];
function source(file){const html=fs.readFileSync(path.join(__dirname,'../backend',file+'.html'),'utf8');const a=html.indexOf('/* Loading feedback controller.'),b=html.indexOf('</script>',a);assert.ok(a>=0&&b>a);return html.slice(a,b);}
function setup(){
 let now=0,id=0;const timeouts=new Map(),intervals=new Map(),calls=[];
 const nodes=Object.fromEntries(['Feedback','Message','Percent','Bar'].map(n=>['portalLoading'+n,{hidden:n==='Feedback',textContent:'',value:0}]));
 const runner=(success,failure)=>new Proxy({}, {get(_,name){if(name==='withSuccessHandler')return fn=>runner(fn,failure);if(name==='withFailureHandler')return fn=>runner(success,fn);return (...args)=>{if(name==='syncError')throw Error('sync');calls.push({name,args,success,failure});};}});
 const ctx=vm.createContext({document:{getElementById:n=>nodes[n]},google:{script:{run:runner()}},Date:{now:()=>now},setInterval:fn=>{intervals.set(++id,fn);return id;},clearInterval:n=>intervals.delete(n),setTimeout:fn=>{timeouts.set(++id,fn);return id;},clearTimeout:n=>timeouts.delete(n)});
 vm.runInContext(source('Admin'),ctx);const run=vm.runInContext('portalLoadingRunner_',ctx);
 return {run,calls,nodes,intervals,advance(n){now+=n;for(const f of intervals.values())f();},flush(){for(const f of [...timeouts.values()])f();timeouts.clear();}};
}
test('same controller in all live and legacy views',()=>{for(const f of files){assert.equal(source(f),source('Admin'));const html=fs.readFileSync(path.join(__dirname,'../backend',f+'.html'),'utf8');assert.equal((html.match(/google\.script\.run/g)||[]).length,2);}});
test('progress waits for all requests, preserves args and callback results',()=>{
 const s=setup();let received;
 s.run().withSuccessHandler(x=>received=x).withFailureHandler(()=>{}).one('a',2);
 s.run().withSuccessHandler(()=>{}).withFailureHandler(()=>{}).two();
 assert.deepEqual(s.calls[0].args,['a',2]);assert.equal(s.nodes.portalLoadingFeedback.hidden,false);
 s.advance(20000);assert.ok(s.nodes.portalLoadingBar.value<=90);assert.match(s.nodes.portalLoadingMessage.textContent,/lungo/);
 s.calls[0].success('ok');assert.equal(received,'ok');assert.equal(s.nodes.portalLoadingFeedback.hidden,false);
 s.calls[1].success();assert.equal(s.nodes.portalLoadingBar.value,100);assert.equal(s.intervals.size,0);s.flush();assert.equal(s.nodes.portalLoadingFeedback.hidden,true);
});
test('failed and synchronous requests end feedback without success',()=>{
 const s=setup();let error;
 s.run().withSuccessHandler(()=>{}).withFailureHandler(e=>error=e).one();s.calls[0].failure('bad');
 assert.equal(error,'bad');assert.equal(s.nodes.portalLoadingBar.hidden,true);assert.match(s.nodes.portalLoadingMessage.textContent,/non riuscita/);s.flush();
 assert.throws(()=>s.run().withSuccessHandler(()=>{}).withFailureHandler(()=>{}).syncError());
 assert.equal(s.intervals.size,0);s.flush();assert.equal(s.nodes.portalLoadingFeedback.hidden,true);
});
test('background notification list does not activate progress',()=>{
 const s=setup();for(const n of ['notificheAdminTest','notificheMariannaTest','notifichePersonaleTest'])s.run().withSuccessHandler(()=>{}).withFailureHandler(()=>{})[n]();
 assert.equal(s.calls.length,3);assert.equal(s.nodes.portalLoadingFeedback.hidden,true);
});
test('callback can start a dependent request without premature completion',()=>{
 const s=setup();s.run().withSuccessHandler(()=>s.run().withSuccessHandler(()=>{}).withFailureHandler(()=>{}).two()).withFailureHandler(()=>{}).one();
 s.calls[0].success();assert.ok(s.nodes.portalLoadingBar.value<100);s.calls[1].success();assert.equal(s.nodes.portalLoadingBar.value,100);
});
