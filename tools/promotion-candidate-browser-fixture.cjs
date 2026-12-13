// Disposable synthetic environment. No Google API, credentials, actual sheets or network.
const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../promotion-candidate/staff/Prestazioni.gs'),'utf8');
const ids=['10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002'];
const roles=['Sara','Sonia'];
const hash=v=>crypto.createHash('sha256').update(v).digest('hex');
const shiftsHead=['ID prestazione','Data inserimento','Data servizio','ID persona','Persona','Ora inizio','Ora fine','Ore','Attività','Mezzo','Costo biglietti (€)','Forfait (€)','Compenso ore (€)','Totale (€)','Stato verifica','Segnalazione duplicato','Fonte registrazione','ID utente approvatore','Data approvazione','Note','ID saldo','Stato pagamento'];
const payHead=['ID pagamento','Data pagamento','Persona','Periodo dal','Periodo al','Ore saldate','Totale liquidato (€)','Confermato da','Data conferma','Note','Fonte pagamento'];
function makeFixture(day='2026-12-01'){
 const tokens=roles.map(()=>crypto.randomBytes(32).toString('hex'));
 const salt=crypto.randomBytes(32).toString('hex');
 const props=new Map([['ENVIRONMENT','PROD'],['PROD_ARCHIVE_ID','synthetic-prod'],['SPREADSHEET_ID','synthetic-prod'],['STAFF_LINK_SALT',salt],...roles.map((p,i)=>['STAFF_LINK_'+p.toUpperCase(),hash(salt+':'+tokens[i])])]);
 const rows=roles.map((p,i)=>[ids[i],day,day,p.toLowerCase(),p,i?'14:00':'09:00',i?'16:00':'10:00',i?2:1,i?'Assistenza':'Pulizie','',0,0,'','','Approvato','','FIXTURE','','','','','Non saldato']);
 const sheets={
  Persone:[['ID persona','Nome','', 'Tariffa oraria (€)'],['sara','Sara', '',10],['sonia','Sonia','',12]],
  Prestazioni:[shiftsHead,...rows],
  Pagamenti:[payHead],
  'Dettaglio saldi':[['ID pagamento','ID prestazione','Compenso saldato (€)','Data associazione']]
 };
 let opens=0; const calls=[];
 const book={getId:()=> 'synthetic-prod',getName:()=> 'Marianna – archivio operativo', getSheetByName(name){
  if(!Object.hasOwn(sheets,name))throw Error('Fixture sheet not found');
  const data=sheets[name];return {getLastRow:()=>data.length,getRange(r,c,n,w){
   const get=()=>data.slice(r-1,r-1+n).map(row=>row.slice(c-1,c-1+w));
   return {getValues:get,getDisplayValues:()=>get().map(row=>row.map(String))};
  }};
 }};
 const ctx=vm.createContext({
  PropertiesService:{getScriptProperties:()=>({getProperty:k=>props.get(k)||null})},
  Utilities:{DigestAlgorithm:{SHA_256:'SHA_256'},computeDigest:(algo,s)=>Array.from(crypto.createHash('sha256').update(s).digest())},
  SpreadsheetApp:{openById:id=>{if(id!==props.get('SPREADSHEET_ID'))throw Error('Wrong fixture archive');opens++;return book;}},
  // Corrections and notifications are intentionally synthetic, not a journal-integration test.
  notifRegistroPrestazioniTest_:()=>({}),
  dettagliRettificheReportTest_:()=>[],
  storicoRegolamentiVisibiliTest_:()=>({entries:[]}),
  storicoCorrezioniVisibileTest_:(_plans,role,person)=>{if(role!=='staff'||!['sara','sonia'].includes(person))throw Error('Invalid role');return {corrections:[],reports:[]}},
  notifListCoreTest_:(_book,role,person)=>{if(role!=='staff'||!['sara','sonia'].includes(person))throw Error('Invalid role');return {test:true,total:0,unread:0,entries:[]}}
 });
 vm.runInContext(source,ctx,{filename:'Prestazioni.gs'});
 // Read the existing code's expected identifier internally; no real Sheets call exists.
 // Archive ID is synthetic and fixed by the fixture above.
 const allowed=new Set(['verificaLinkPersonaleTest','riepilogoPersonaleTest','datiSegnalazionePersonaleTest','storicoCorrezioniPersonaleTest','notifichePersonaleTest']);
 function rpc(name,args){if(!allowed.has(name))throw Error('Fixture RPC denied');calls.push(name);return ctx[name](...args);}
 return {tokens,roles,ids,day,rpc,props,hash,salt,calls,opens:()=>opens};
}
module.exports={makeFixture};
