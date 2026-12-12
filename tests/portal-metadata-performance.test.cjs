const {test}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const staff=fs.readFileSync('backend/Prestazioni.gs','utf8'),portal=fs.readFileSync('backend/PonteMarianna.html','utf8');
test('personal summary shares validated reads only within one request',()=>{
 const counts={headers:0,rows:0};const book={getSheetByName:n=>n==='Prestazioni'?{getLastRow:()=>2,getRange:(r,c,n,w)=>({getDisplayValues:()=>{counts.headers++;return [['ID','Nome'].slice(0,w)]},getValues:()=>{counts.rows++;return [[1,'Test'].slice(0,w)]}})}:null};
 const c=vm.createContext({book});vm.runInContext(staff.slice(staff.indexOf('function letturaRiepilogoPersonale_(')),c);
 const read=vm.runInContext('letturaRiepilogoPersonale_(book)',c);const first=read('Prestazioni',['ID','Nome']);first[0][0]=99;
 assert.equal(read('Prestazioni',['ID',null])[0][0],1);assert.equal(counts.rows,1);assert.equal(counts.headers,1);
 assert.throws(()=>read('Prestazioni',['Wrong']));assert.throws(()=>read('Missing',['ID']));
 vm.runInContext('letturaRiepilogoPersonale_(book)',c)('Prestazioni',['ID','Nome']);assert.equal(counts.rows,2);
 assert.match(staff,/datiReportPrestazioniPonteTest_\(\{person:person,[^\n]+,read\)/);
 assert.match(staff,/storicoPagamentiPonteTest_\(\{person:person,[^\n]+,read\)/);
});
test('budget launches independent reads and retains date and financial checks',()=>{
 assert.match(portal,/homeRead=mariannaFreshRead_\('homeMariannaTest'\),expenseRead=mariannaFreshRead_\('leggiDatiMariannaPonteTest','spese'/);
 assert.match(portal,/homeRead\.catch\(\(\)=>\{\}\);expenseRead\.catch/);
 assert.match(portal,/expenseRead\.then\(d=>/);
 assert.match(portal,/d\.expenseCents\+d\.paidCents!==d\.totalCents/);
 assert.match(portal,/d\.totalCents!==expected/);
});
test('server sets DEV metadata with authenticated admin profile and no access-link changes',()=>{
 const admin=fs.readFileSync('backend/AdminTest.gs','utf8'),personal=fs.readFileSync('backend/PonteIdentitaMariannaTest.gs','utf8');
 assert.match(admin,/const who=checkAdmin_\(\)/);assert.match(admin,/profile\.user===who/);assert.match(admin,/setTitle\(titoloSchedaAdminTest_\(who\)\)\.setFaviconUrl/);
 assert.match(personal,/verificaIdentitaPonte_\(\);\s+return HtmlService/);
 assert.match(personal,/setTitle\('Marianna - DEV'\)\.setFaviconUrl/);
 assert.match(staff,/setTitle\('Collaboratori - DEV'\)\.setFaviconUrl/);
});