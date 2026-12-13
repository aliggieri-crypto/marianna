const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync('promotion-candidate/personal/PonteMarianna.html','utf8');
function setup(){
 let day='2026-12-13',calls=[];
 function node(){return {value:'',textContent:'',disabled:false,children:[],append(...v){this.children.push(...v)},replaceChildren(...v){this.children=v},addEventListener(){}};}
 const nodes=Object.fromEntries(['auditFrom','auditTo','auditStatus','auditResults','auditRefresh','start','end'].map(k=>[k,node()]));
 const runner=(success,failure)=>new Proxy({}, {get(_,name){if(name==='withSuccessHandler')return fn=>runner(fn,failure);if(name==='withFailureHandler')return fn=>runner(success,fn);return (...args)=>calls.push({name,args,success,failure});}});
 const ctx=vm.createContext({Date,Intl,monteToday:()=>day,$:q=>nodes[q.slice(1)],document:{createElement:()=>node()},portalLoadingRunner_:()=>runner(),simpleNode:(_,value)=>Object.assign(node(),{textContent:value}),auditSummaryMarianna_:()=>({title:'Synthetic update',message:'Synthetic detail'}),auditActorUi_:()=>{}});
 const a=html.indexOf('let mariannaReadEpoch='),b=html.indexOf('/** Finestra interna',a);assert.ok(a>=0&&b>a);vm.runInContext(html.slice(a,b),ctx);
 const c=html.indexOf('let auditSeq=0'),d=html.indexOf("$('#auditRefresh').addEventListener",c);assert.ok(c>=0&&d>c);vm.runInContext(html.slice(c,d),ctx);
 nodes.auditFrom.value='2026-12-01';nodes.auditTo.value='2026-12-13';
 const run=s=>vm.runInContext(s,ctx);
 const finish=(i=0)=>calls[i].success({test:true,total:1,entries:[{operation:'SYNTHETIC',at:'2026-12-13',detail:'Synthetic data'}]});
 return {nodes,calls,run,finish,nextDay:()=>day='2026-12-14'};
}
test('audit return while pending and after successful response reuses same period without new RPC',()=>{
 const s=setup();s.run('auditLoad(true);auditLoad(true)');assert.equal(s.calls.length,1);s.finish();
 const retained=s.nodes.auditResults.children;s.run('auditLoad(true)');assert.equal(s.calls.length,1);assert.equal(s.nodes.auditResults.children,retained);
});
test('explicit refresh retains visible previous content and requests fresh data',()=>{
 const s=setup();s.run('auditLoad(true)');s.finish();const retained=s.nodes.auditResults.children;
 s.run('auditLoad()');assert.equal(s.calls.length,2);assert.equal(s.nodes.auditResults.children,retained);assert.match(s.nodes.auditStatus.textContent,/aggiornamento in corso/);
 s.finish(1);assert.equal(s.run("mariannaCanReuse_('audit')"),true);
});
test('write invalidation, filter change and day change invalidate audit reuse',()=>{
 const s=setup();s.run('auditLoad(true)');s.finish();s.run('mariannaInvalidateReads_();auditLoad(true)');assert.equal(s.calls.length,2);s.finish(1);
 s.nodes.auditFrom.value='2026-11-01';s.run('auditLoad(true)');assert.equal(s.calls.length,3);assert.equal(s.nodes.auditResults.children.length,0);s.finish(2);
 s.nextDay();s.run('auditLoad(true)');assert.equal(s.calls.length,4);
});
test('late response after invalidation is discarded and failure is never cached',()=>{
 const s=setup();s.run('auditLoad(true);mariannaInvalidateReads_()');s.finish();assert.equal(s.nodes.auditResults.children.length,0);assert.equal(s.nodes.auditRefresh.disabled,false);
 s.run('auditLoad(true)');s.calls[1].failure();assert.equal(s.run("mariannaCanReuse_('audit')"),false);s.run('auditLoad(true)');assert.equal(s.calls.length,3);
});
test('notification opens fresh audit and explicit refresh never reuses cache',()=>{
 assert.match(html,/auditLoad\(!options\?\.auditDate&&!options\?\.auditRefresh\)/);
 assert.match(html,/e\.section==='audit'\?\{auditRefresh:true\}/);
 assert.match(html,/\$\('#auditRefresh'\)\.addEventListener\('click',\(\)=>auditLoad\(\)\)/);
});
