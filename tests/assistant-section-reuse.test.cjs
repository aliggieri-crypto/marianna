const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const html=fs.readFileSync('backend/AreaPersonale.html','utf8');
test('assistant reuse is scoped, session limited and pending requests are deduplicated',()=>{
 let now=100000;const c=vm.createContext({Date:{now:()=>now}});
 const fn=html.match(/function reuseSectionRead_\([^\n]+/)[0];
 vm.runInContext("let token='a',person='Sara';"+fn,c);
 const check=(r,f='2026-12-01',t='2026-12-31')=>{c.r=r;c.f=f;c.t=t;return vm.runInContext('reuseSectionRead_(r,f,t)',c)};
 const r={token:'a',person:'Sara',from:'2026-12-01',to:'2026-12-31',at:90000,pending:false};
 assert.equal(check(r),true);for(const minutes of [1,5,15,30]){now=90000+minutes*60000;assert.equal(check(r),true);}
 assert.equal(check({...r,at:0,pending:true}),true);
 assert.equal(check({...r,person:'Sonia'}),false);assert.equal(check({...r,token:'b'}),false);
 assert.equal(check(r,'2026-11-01'),false);assert.equal(check(null),false);
 vm.runInContext("token=''",c);assert.equal(check(r),false);
});
test('assistant navigation and mutations respect invalidation and manual reload',()=>{
 assert.match(html,/if\(which==='monte'\)\{if\(!reuseSectionRead_\(monteRead/);
 assert.match(html,/else if\(!isRegister&&!reuseSectionRead_\(summaryRead/);
 assert.match(html,/updateTransport\(\);invalidate\(\);monteInvalidate\(\)/);
 assert.match(html,/function invalidate\(\)\{summaryRead=null/);
 assert.match(html,/function monteInvalidate\(\)\{monteRead=null/);
 assert.match(html,/\$\('refresh'\)\.addEventListener\('click',refresh\)/);
 assert.match(html,/monteEl\('monteRefresh'\)\.addEventListener\('click',monteLoad\)/);
 assert.match(html,/token='';summaryRead=null;staffPdfReset\(\);sequence\+\+;monteInvalidate\(\)/);
});

test('same period refresh retains previous assistant views',()=>{
 assert.match(html,/const keep=!!\(summary&&summary.from===from&&summary.to===to\)/);
 assert.match(html,/keep=panel.dataset.renderedFrom===from&&panel.dataset.renderedTo===to/);
 assert.match(html,/if\(keep\)\{monteRead=null;panel.dataset.seq/);
 assert.match(html,/!summaryRead\|\|summaryRead.pending/);
});
