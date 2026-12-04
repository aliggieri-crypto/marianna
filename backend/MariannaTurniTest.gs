/**
 * Approvazioni e liquidazioni dal portale limitato di Marianna — SOLO TEST.
 * Richiede MariannaPortalTest.gs, in un progetto Apps Script autonomo e privato.
 * NON installare nel progetto pubblico del personale.
 * Non contiene funzioni di modifica tariffe, categorie o utenti.
 */
const MT_TEST=Object.freeze({
 prest:'Prestazioni',people:'Persone',pays:'Pagamenti',
 details:'Dettaglio saldi',audit:'Audit',
 statuses:['Approvato','Da verificare','Rifiutato'],
 sources:['Poste','Contanti'],
 limit:100000000
});

function configuraPagamentiMariannaTest(){
 checkMarianna_();
 const book=archivioMarianna_();
 const sh=schedaMarianna_(book,MT_TEST.pays,10,
  {0:'ID pagamento',2:'Persona',6:'Totale liquidato (€)',9:'Note'});
 const name=String(sh.getRange(1,11).getDisplayValue()||'').trim();
 if(name&&name!=='Fonte pagamento')throw new Error('Colonna K già utilizzata.');
 if(!name)sh.getRange(1,11).setValue('Fonte pagamento');
 return {configured:true,test:true};
}

function prestazioniMariannaTest(from,to){
 checkMarianna_();
 if(!validDateMarianna_(from)||!validDateMarianna_(to)||from>to)
  throw new Error('Periodo non valido.');
 const book=archivioMarianna_();
 const sh=schedaMarianna_(book,MT_TEST.prest,22,{
  0:'ID prestazione',2:'Data servizio',3:'ID persona',5:'Ora inizio',
  6:'Ora fine',14:'Stato verifica',20:'ID saldo',21:'Stato pagamento'
 });
 return rowsMarianna_(sh,22).map(function(r){
  return {id:String(r[0]),date:dateMarianna_(r[2]),
   personId:String(r[3]).toLowerCase(),person:String(r[4]),
   start:clockMarianna_(r[5]),end:clockMarianna_(r[6]),
   activity:String(r[8]||''),status:String(r[14]||'In attesa'),
   paid:String(r[21]||''),paymentId:String(r[20]||''),
   note:String(r[19]||'')};
 }).filter(function(r){return r.date>=from&&r.date<=to
   &&(r.personId==='sara'||r.personId==='sonia');})
 .sort(function(a,b){return b.date.localeCompare(a.date)||a.person.localeCompare(b.person);});
}

function clockMarianna_(value){
 if(value instanceof Date)
  return Utilities.formatDate(value,'Europe/Rome','HH:mm');
 const s=String(value||'').trim();
 const m=/^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(s);
 if(!m)return s;
 return String(m[1]).padStart(2,'0')+':'+m[2];
}
function minutesMarianna_(str){
 const m=/^([01]\d|2[0-3]):([0-5]\d)$/.exec(str);
 return m?Number(m[1])*60+Number(m[2]):null;
}
function validateTurnIdMarianna_(id){
 if(!/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(String(id||'')))
  throw new Error('ID prestazione non valido.');
}
function findUniqueMarianna_(rows,id){
 const found=[];
 rows.forEach(function(r,i){if(String(r[0])===id)found.push({row:i+2,data:r});});
 if(found.length!==1)throw new Error(found.length?'Identificativo duplicato.':'Turno non trovato.');
 return found[0];
}
function aggiornaTurnoMariannaTest(id,status){
 const who=checkMarianna_();
 validateTurnIdMarianna_(id);
 if(MT_TEST.statuses.indexOf(status)<0)throw new Error('Stato non valido.');
 const lock=LockService.getScriptLock();
 if(!lock.tryLock(20000))throw new Error('Archivio occupato.');
 try{
  const book=archivioMarianna_();
  const sh=schedaMarianna_(book,MT_TEST.prest,22,
   {0:'ID prestazione',14:'Stato verifica',20:'ID saldo',21:'Stato pagamento'});
  const row=findUniqueMarianna_(rowsMarianna_(sh,22),id);
  const r=row.data;
  if(!['sara','sonia'].includes(String(r[3]||'').toLowerCase()))
   throw new Error('Persona non autorizzata.');
  if(String(r[20]||'').trim()||String(r[21]||'').trim()==='Saldato')
   throw new Error('Turno già collegato a un pagamento.');
  const current=String(r[14]||'In attesa');
  if(!['In attesa','Approvato','Da verificare','Rifiutato'].includes(current))
   throw new Error('Stato precedente non valido.');
  if(current===status)return {changed:false,status:status};
  const audit=schedaMarianna_(book,MT_TEST.audit,6,{0:'Data e ora',1:'Operazione'});
  const now=new Date();
  audit.appendRow([now,'MODIFICA_STATO_PRESTAZIONE',who,'marianna',id,
   current+' → '+status]);
  sh.getRange(row.row,15).setValue(status);
  sh.getRange(row.row,18,1,2).setValues([[who,now]]);
  return {changed:true,status:status};
 }finally{lock.releaseLock();}
}

/** Anteprima: rilettura delle prestazioni approvate e mai liquidate. */
function riepilogoPagamentiMariannaTest(personId,from,to){
 checkMarianna_();
 return calcolaPagamentiMarianna_(personId,from,to,null);
}
function calcolaPagamentiMarianna_(personId,from,to,expectedIds){
 const person=String(personId||'').trim().toLowerCase();
 if(!['sara','sonia'].includes(person))throw new Error('Persona non autorizzata.');
 if(!validDateMarianna_(from)||!validDateMarianna_(to)||from>to)
  throw new Error('Periodo non valido.');
 const book=archivioMarianna_();
 const people=schedaMarianna_(book,MT_TEST.people,8,
  {0:'ID persona',1:'Nome',3:'Tariffa oraria (€)'});
 const rows=rowsMarianna_(people,8).filter(function(r){return String(r[0]).toLowerCase()===person;});
 if(rows.length!==1)throw new Error('Persona mancante o duplicata.');
 const rate=readCentsMarianna_(rows[0][3]);
 if(rate<=0)throw new Error('Tariffa non configurata.');
 const name=String(rows[0][1]);
 const sh=schedaMarianna_(book,MT_TEST.prest,22,{
  0:'ID prestazione',2:'Data servizio',3:'ID persona',14:'Stato verifica',
  20:'ID saldo',21:'Stato pagamento'});
 const pays=schedaMarianna_(book,MT_TEST.pays,11,{
  0:'ID pagamento',6:'Totale liquidato (€)',9:'Note',10:'Fonte pagamento'});
 const det=schedaMarianna_(book,MT_TEST.details,4,
  {0:'ID pagamento',1:'ID prestazione'});
 const prev=rowsMarianna_(det,4);
 const referenced=new Set(prev.map(function(r){return String(r[1]);}));
 const blockers=[],items=[];
 rowsMarianna_(sh,22).forEach(function(r){
  if(String(r[3]).toLowerCase()!==person)return;
  const date=dateMarianna_(r[2]);
  if(date<from||date>to||String(r[14])!=='Approvato')return;
  const id=String(r[0]);
  if(String(r[20]||'').trim()||String(r[21]||'').trim()==='Saldato'||referenced.has(id))return;
  if(String(r[21]||'').trim()&&!['Non saldato'].includes(String(r[21]).trim())){
   blockers.push({id:id,reason:'Stato pagamento non riconosciuto'});return;
  }
  const a=minutesMarianna_(clockMarianna_(r[5])),b=minutesMarianna_(clockMarianna_(r[6]));
  if(a===null||b===null||b<=a){blockers.push({id:id,reason:'Orari non validi'});return;}
  const extra1=readCentsMarianna_(r[10]),extra2=readCentsMarianna_(r[11]);
  if(extra1<0||extra2<0){blockers.push({id:id,reason:'Rimborsi negativi'});return;}
  const cents=Math.round((b-a)*rate/60)+extra1+extra2;
  if(cents<=0||cents>MT_TEST.limit){blockers.push({id:id,reason:'Importo non valido'});return;}
  items.push({id:id,date:date,start:clockMarianna_(r[5]),end:clockMarianna_(r[6]),
   minutes:b-a,workCents:Math.round((b-a)*rate/60),cents:cents});
 });
 const ids=items.map(function(x){return x.id;});
 if(new Set(ids).size!==ids.length)throw new Error('Turni duplicati.');
 if(expectedIds!==null){
  if(!Array.isArray(expectedIds)||ids.length!==expectedIds.length||
   new Set(expectedIds).size!==expectedIds.length||
   expectedIds.some(function(x){return ids.indexOf(String(x))<0}))
    throw new Error('Il riepilogo è cambiato: aggiornalo.');
 }
 const totalCents=items.reduce(function(a,b){return a+b.cents;},0);
 if(totalCents>MT_TEST.limit)throw new Error('Importo eccessivo.');
 return {person:name,personId:person,from:from,to:to,items:items,blocked:blockers,
  totalCents:totalCents,
  totalHours:Math.round(items.reduce(function(a,b){return a+b.minutes;},0)/60*100)/100,
  test:true};
}
function confermaPagamentoMariannaTest(requestId,personId,from,to,ids,expectedCents,source){
 const who=checkMarianna_();
 const key=String(requestId||'').trim();
 if(!/^mpay-[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(key))
  throw new Error('ID pagamento non valido.');
 if(MT_TEST.sources.indexOf(source)<0)throw new Error('Seleziona Poste o Contanti.');
 const lock=LockService.getScriptLock();
 if(!lock.tryLock(20000))throw new Error('Archivio occupato.');
 try{
  const book=archivioMarianna_();
  const pays=schedaMarianna_(book,MT_TEST.pays,11,{
   0:'ID pagamento',6:'Totale liquidato (€)',9:'Note',10:'Fonte pagamento'});
  const existing=rowsMarianna_(pays,11);
  const already=existing.filter(function(r){return String(r[0])===key;});
  if(already.length){
   // Non ripetere una scrittura dopo un timeout di rete.
   if(already.length===1&&String(already[0][9])==='CONFERMATO_TEST'&&
    String(already[0][10])===source&&
    readCentsMarianna_(already[0][6])===Number(expectedCents))
    return {paymentId:key,duplicate:true,totalCents:Number(expectedCents)};
   throw new Error('Pagamento già presente o incompleto: controllare lo storico.');
  }
  if(existing.some(function(r){return String(r[9]||'').indexOf('IN_CORSO_TEST')===0}))
   throw new Error('Pagamento incompleto da verificare prima di procedere.');
  const preview=calcolaPagamentiMarianna_(personId,from,to,ids);
  if(!preview.items.length||preview.blocked.length)
   throw new Error('Nessuna prestazione saldabile oppure turni da verificare.');
  if(!Number.isSafeInteger(Number(expectedCents))||
   Number(expectedCents)!==preview.totalCents)
   throw new Error('Importo cambiato. Aggiorna il riepilogo.');
  const detail=schedaMarianna_(book,MT_TEST.details,4,
   {0:'ID pagamento',1:'ID prestazione'});
  const shift=schedaMarianna_(book,MT_TEST.prest,22,
   {0:'ID prestazione',12:'Compenso ore (€)',13:'Totale (€)',20:'ID saldo',21:'Stato pagamento'});
  const audit=schedaMarianna_(book,MT_TEST.audit,6,{0:'Data e ora',1:'Operazione'});
  const now=new Date();
  const hours=preview.totalHours;
  pays.appendRow([key,now,preview.person,from,to,hours,preview.totalCents/100,
   who,now,'IN_CORSO_TEST',source]);
  const allocations=preview.items.map(function(item){
   return [key,item.id,item.cents/100,now];
  });
  const start=detail.getLastRow()+1;
  detail.getRange(start,1,allocations.length,4).setValues(allocations);
  SpreadsheetApp.flush();
  const raw=rowsMarianna_(shift,22);
  preview.items.forEach(function(item){
   const row=findUniqueMarianna_(raw,item.id);
   if(String(row.data[14])!=='Approvato'||String(row.data[20]||'').trim())
    throw new Error('Prestazione cambiata: pagamento lasciato in verifica.');
   shift.getRange(row.row,13,1,2).setValues([[
    item.workCents/100,item.cents/100
   ]]);
   shift.getRange(row.row,21,1,2).setValues([[key,'Saldato']]);
  });
  SpreadsheetApp.flush();
  // L'ID è univoco e già sotto lock: marcare la stessa riga.
  const row=findUniqueMarianna_(rowsMarianna_(pays,11),key);
  pays.getRange(row.row,10).setValue('CONFERMATO_TEST');
  audit.appendRow([now,'CONFERMA_PAGAMENTO_TEST',who,'marianna',key,
   preview.person+' · '+from+' / '+to+' · '+preview.items.length+
   ' turni · '+(preview.totalCents/100).toFixed(2)+' euro · '+source]);
  return {paymentId:key,duplicate:false,count:preview.items.length,
   totalCents:preview.totalCents,source:source};
 }finally{lock.releaseLock();}
}
