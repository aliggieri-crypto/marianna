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
 assert.match(staff,/datiReportPrestazioniPonteTest_\(\{person:person,[^\n]+,read,plans\)/);
 assert.match(staff,/storicoPagamentiPonteTest_\(\{person:person,[^\n]+,read,plans\)/);
 assert.match(staff,/read=letturaRiepilogoPersonale_\(book\),plans=notifRegistroPrestazioniTest_\(book\)/);
});
test('budget launches independent reads and retains date and financial checks',()=>{
 assert.match(portal,/homeRead=mariannaFreshRead_\('homeMariannaTest'\),expenseRead=mariannaFreshRead_\('leggiDatiMariannaPonteTest','spese'/);
 assert.match(portal,/homeRead\.catch\(\(\)=>\{\}\);expenseRead\.catch/);
 assert.match(portal,/expenseRead\.then\(d=>/);
 assert.match(portal,/d\.expenseCents\+d\.paidCents!==d\.totalCents/);
 assert.match(portal,/d\.totalCents!==expected/);
});
test('DEV titles and PNG favicon failure preserve portal access',()=>{
 const admin=fs.readFileSync('backend/AdminTest.gs','utf8'),personal=fs.readFileSync('backend/PonteIdentitaMariannaTest.gs','utf8');
 function run(source,filename,auth,params,throwsIcon){
  let title='',icon='',checked=0;const output={addMetaTag(){return this},setTitle(t){title=t;return this},setFaviconUrl(u){icon=u;if(throwsIcon)throw Error('unsupported');return this}};
  const start=source.indexOf('function doGet('),end=source.indexOf('\nfunction ',start+1);
  const c=vm.createContext({HtmlService:{createHtmlOutputFromFile(n){assert.equal(n,filename);return output}},checkAdmin_(){checked++;if(!auth)throw Error('denied');return 'test@example.invalid'},verificaIdentitaPonte_(){checked++;if(!auth)throw Error('denied')},titoloSchedaAdminTest_:()=> 'Gestionale Marianna - Alessandro - DEV',console:{warn(){}}});
  vm.runInContext(source.slice(start,end),c);
  if(!auth){assert.throws(()=>c.doGet(params),/denied/);return;}
  assert.equal(c.doGet(params),output);assert.match(icon,/favicon-dev\.png$/);return {title,checked};
 }
 for(const fail of [false,true]){
  assert.equal(run(admin,'Admin',true,{},fail).title,'Gestionale Marianna - Alessandro - DEV');
  assert.equal(run(personal,'PonteMarianna',true,{},fail).title,'Gestionale Marianna - Marianna - DEV');
  for(const [hint,name] of [['sara','Sara'],['sonia','Sonia'],['invalid','Collaboratori'],[undefined,'Collaboratori']])assert.equal(run(staff,'AreaPersonale',true,{parameter:{profilo:hint}},fail).title,'Gestionale Marianna - '+name+' - DEV');
 }
 run(admin,'Admin',false,{},true);run(personal,'PonteMarianna',false,{},true);
 const c=vm.createContext({identitaAdminTest:()=>({user:'u',name:c.name})});vm.runInContext(admin.slice(admin.indexOf('function titoloSchedaAdminTest_(')),c);
 for(const name of ['Alessandro','Valentina']){c.name=name+' Test';assert.equal(c.titoloSchedaAdminTest_('u'),'Gestionale Marianna - '+name+' - DEV');}
 assert.equal(c.titoloSchedaAdminTest_('other'),'Gestionale Marianna - Amministratore - DEV');
 assert.match(staff,/function identitaLinkPersonale_\(token\)/);
 const png=fs.readFileSync('assets/favicon-dev.png');assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');assert.equal(png.readUInt32BE(16),64);assert.equal(png.readUInt32BE(20),64);
});
