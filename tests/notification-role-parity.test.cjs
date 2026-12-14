// Read-only parity of actual notification modules. No account, archive or network.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const hot='9589f37b6990cd649cdd20a173b5f44bf6875485';
const dev=fs.readFileSync('backend/NotificheAssistentiTest.gs','utf8');
const common=fs.readFileSync('backend/NotificheComuniTest.gs','utf8');
const readHot=p=>execFileSync('git',['show',hot+':'+p],{encoding:'utf8'});
const staff=readHot('promotion-candidate/staff/NotificheComuniTest.gs');
const central=readHot('promotion-candidate/central/NotificheComuniTest.gs');
const t='2026-01-03T10:00:00Z';
const hash=v=>crypto.createHash('sha256').update(String(v)).digest('hex');
const pad=(n,items)=>Object.assign(Array(n).fill(''),items);
function fixture(source,environment,{flag='true',missingOptional=false}={}){
 const label=environment==='DEV'?'Area personale TEST':'Area personale';
 const rows={
  'Configurazione notifiche':[['Parametro','Valore'],['attive_dal','2026-01-01T00:00:00Z']],
  'Letture notifiche':[['Destinatario','ID evento','Data lettura']],
  Prestazioni:[['header'],pad(22,{0:'shift-a',1:t,2:'2026-01-03',3:'sara',4:'Sara',8:'Assistenza',16:label}),
   pad(22,{0:'shift-b',1:t,2:'2026-01-03',3:'sonia',4:'Sonia',8:'Pulizie',16:label})],
  Pagamenti:[['header'],pad(11,{0:'pay-a',1:'2026-01-03',2:'sara',6:20,9:'CONFERMATO_TEST'}),
   pad(11,{0:'pay-b',1:'2026-01-03',2:'sonia',6:35,9:'CONFERMATO_TEST'})],
  'Trasferimenti liquidità':[['header'],pad(7,{0:'tr',2:'Poste',3:'Postepay',4:50})],
  'Movimenti esterni':[['header'],pad(11,{0:'ext',2:'Entrata',4:'Voce sintetica',5:'Nota sintetica',7:12})],
  Spese:[['header'],pad(9,{0:'expense',3:'Spesa sintetica',5:4})],
  Audit:[['header'],[t,'MODIFICA_STATO_PRESTAZIONE','owner@example.invalid','amministratore','shift-a','In attesa → Approvato'],
   [t,'CONFERMA_PAGAMENTO_TEST','owner@example.invalid','amministratore','pay-a',''],
   [t,'CONFERMA_PAGAMENTO_TEST','owner@example.invalid','amministratore','pay-b',''],
   [t,'TRASFERIMENTO_LIQUIDITA_TEST','owner@example.invalid','amministratore','tr',''],
   [t,'MOVIMENTO_ESTERNO_TEST','owner@example.invalid','amministratore','ext',''],
   [t,'REGISTRA_SPESA_TEST','owner@example.invalid','amministratore','expense','']],
  'Monte ore assistenti':[['header'],['sara','2026-01-03',120,t,'owner@example.invalid']],
  'Verifiche movimenti':[['header']]
 };
 if(missingOptional)delete rows['Movimenti esterni'];
 const calls={legacy:0,batch:0,write:0};
 const book={getId:()=> 'synthetic',getSheetByName(name){
  if(!Object.hasOwn(rows,name))return null;
  const data=rows[name];
  return {getLastRow:()=>data.length,getRange(r,c,n,w){return {
   getValues(){calls.legacy++;return data.slice(r-1,r-1+n).map(row=>Array.from({length:w},(_,i)=>row[c-1+i]??''));},
   getDisplayValues(){return data.slice(r-1,r-1+n).map(row=>Array.from({length:w},(_,i)=>String(row[c-1+i]??'')));}
  }},appendRow(){calls.write++;throw Error('read-only fixture');}};
 }};
 const ctx=vm.createContext({Date,Utilities:{computeDigest:(_a,s)=>Array.from(Buffer.from(hash(s),'hex')),DigestAlgorithm:{SHA_256:'sha256'},Charset:{UTF_8:'utf8'}},
  dataPonte_:String,PropertiesService:{getScriptProperties:()=>({getProperty:()=>flag})},console:{log(){}},
  Sheets:{Spreadsheets:{get(id,options){assert.equal(id,'synthetic');calls.batch++;
   const sheets=options.ranges.map(range=>{
    const name=range.split("'")[1],width=range.charCodeAt(range.length-1)-64;
    assert.ok(rows[name]);return {properties:{title:name,gridProperties:{rowCount:100}},data:[{startRow:1,startColumn:0,rowData:rows[name].slice(1).map(row=>({values:Array.from({length:width},(_,i)=>{
     const v=row[i]??'';return {effectiveValue:typeof v==='number'?{numberValue:v}:{stringValue:String(v)}};
    })}))}]};
   });
   return {properties:{timeZone:'Europe/Rome'},sheets};
  }}}});
 vm.runInContext(source,ctx);
 const initial=JSON.stringify(rows);
 return {calls,list(role,id){return JSON.parse(JSON.stringify(ctx.notifListCoreTest_(book,role,id)));},
  read(role,id,key){rows['Letture notifiche'].push([role+':'+id,key,t]);},
  unchanged(){assert.equal(calls.write,0);},initial};
}
test('correct staff mapping differs only by operational source label',()=>{
 assert.equal(dev.replace("==='Area personale TEST'","==='Area personale'"),staff);
 assert.doesNotMatch(dev,/Sheets\.Spreadsheets/);assert.doesNotMatch(staff,/Sheets\.Spreadsheets/);
});
test('both staff identities have identical events, unread counts and isolated results',()=>{
 for(const id of ['sara','sonia']){
  const a=fixture(dev,'DEV'),b=fixture(staff,'PROD');
  const first=a.list('staff',id),second=b.list('staff',id);
  assert.deepEqual(first,second);assert.ok(first.total>0);
  assert.ok(first.entries.some(e=>e.title==='Pagamento registrato'));
  assert.ok(first.entries.every(e=>!e.detail.includes(id==='sara'?'Sonia':'Sara')));
  const key=first.entries[0].id;a.read('staff',id,key);b.read('staff',id,key);
  const x=a.list('staff',id),y=b.list('staff',id);assert.deepEqual(x,y);assert.equal(x.unread,first.unread-1);
  assert.equal(a.calls.legacy,b.calls.legacy);assert.equal(a.calls.batch,0);assert.equal(b.calls.batch,0);
  a.unchanged();b.unchanged();
 }
});
test('central batch matches legacy results for admin and personal; staff remains legacy',()=>{
 for(const [role,id] of [['admin','viewer@example.invalid'],['marianna','marianna'],['staff','sara']]){
  const a=fixture(common,'DEV'),b=fixture(common,'DEV',{flag:'false'}),p=fixture(central,'PROD');
  const x=a.list(role,id),y=b.list(role,id),z=p.list(role,id);
  assert.deepEqual(x,y);assert.deepEqual(x,z);assert.ok(x.total>0);
  if(role==='staff'){assert.equal(a.calls.batch,0);assert.equal(a.calls.legacy,b.calls.legacy);}
  else{assert.equal(a.calls.batch,1);assert.equal(a.calls.legacy,b.calls.legacy-4);}
  console.log('NOTIFICATION_READS',role,'legacy',b.calls.legacy,'batch_path',a.calls.legacy+a.calls.batch,'advanced',a.calls.batch);
  a.unchanged();b.unchanged();p.unchanged();
 }
});
test('missing optional sheet preserves central legacy fallback without advanced request',()=>{
 const a=fixture(common,'DEV',{missingOptional:true}),b=fixture(common,'DEV',{flag:'false',missingOptional:true});
 assert.deepEqual(a.list('admin','viewer@example.invalid'),b.list('admin','viewer@example.invalid'));
 assert.equal(a.calls.batch,0);assert.equal(a.calls.legacy,b.calls.legacy);
});

test('central hotfix already contains the same batch implementation and environment-specific label',()=>{
 assert.equal(common.replace("==='Area personale TEST'","==='Area personale'").replace('function diagnosticaNotificheTest(){','function diagnosticaNotificheTest_(){'),central);
 for(const [role,id] of [['admin','viewer@example.invalid'],['marianna','marianna'],['staff','sara']]){
  for(const flag of ['true','false']){
   const a=fixture(common,'DEV',{flag}),b=fixture(central,'PROD',{flag});
   assert.deepEqual(a.list(role,id),b.list(role,id));
   assert.deepEqual(a.calls,b.calls);
   assert.equal(b.calls.batch,role!=='staff'&&flag==='true'?1:0);
   console.log('NOTIFICATION_REFERENCE',role,flag,'legacy',b.calls.legacy,'advanced',b.calls.batch);
  }
 }
});
