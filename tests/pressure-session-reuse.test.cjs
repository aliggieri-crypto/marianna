const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync('backend/PonteMarianna.html','utf8');
test('pressure diary remains reusable during session, including in-flight and empty valid reads',()=>{
 let time=0;const day=()=>new Date(Date.UTC(2026,11,12,10)+time).toISOString().slice(0,10);
 const c=vm.createContext({pressNow:()=>({date:day()})});
 const fn=html.match(/var pressReadDay=[^\n]+\nfunction pressCanReuse_\([^\n]+/)[0];vm.runInContext(fn,c);
 const run=s=>vm.runInContext(s,c);assert.equal(run('pressCanReuse_()'),false);
 run("pressReadDay='2026-12-12';pressReadPending=true");assert.equal(run('pressCanReuse_()'),true);
 run('pressReadPending=false;pressReadReady=true');
 for(const minutes of [1,5,15,30]){time=minutes*60000;assert.equal(run('pressCanReuse_()'),true);}
 time=24*3600000;assert.equal(run('pressCanReuse_()'),false);
 time=0;run('pressReadReady=false;pressReadPending=false');assert.equal(run('pressCanReuse_()'),false);
});
test('diary navigation keeps readings, clears share authorization and retains refresh and save invalidation',()=>{
 assert.match(html,/if\(tab!=='pressione'\)pressClearPdf\(\)/);
 assert.match(html,/if\(!pressCanReuse_\(\)\)pressLoad\(\)/);
 assert.match(html,/function pressInvalidate\(\)\{pressSeq\+\+;pressReadDay='';pressReadPending=false;pressReadReady=false/);
 assert.match(html,/pressReadReady=false;pressReadPending=false;pressSeq\+\+;pressBusy=true/);
 assert.match(html,/pressEl\('pressRefresh'\)\.addEventListener\('click',pressLoad\)/);
 assert.match(html,/pressReadPending=true;pressFindOlder\(seq,p.to\)/);
 assert.match(html,/pressShowLatest\(d.rows\);pressReadReady=true/);
});