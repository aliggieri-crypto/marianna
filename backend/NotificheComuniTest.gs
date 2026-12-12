/** Notifiche TEST: comune al ponte privato e all'area personale.
 * Tutte le funzioni sono private. Le identità sono fornite esclusivamente
 * da wrapper autenticati, mai dal browser. Nessun dato reale nel sorgente.
 */
const NOTIF_TEST=Object.freeze({
 config:'Configurazione notifiche',reads:'Letture notifiche',mail:'Registro invii notifiche',prefs:'Preferenze notifiche',
 headers:{
 'Configurazione notifiche':['Parametro','Valore'],
 'Letture notifiche':['Destinatario','ID evento','Data lettura'],
 'Registro invii notifiche':['Destinatario','ID evento','Stato','Data aggiornamento'],
 'Preferenze notifiche':['Destinatario','Preferenze JSON','Data aggiornamento']
 },
 actors:['marianna','sara','sonia','amministratore'],
 categories:['prestazioni','approvazioni','pagamenti','movimenti','pressione','gestione']
});
function notifRowsTest_(book,name,cols,required=true){
 const sh=book.getSheetByName(name);if(!sh){if(required)throw Error('Notifiche non configurate.');return [];}
 const n=sh.getLastRow();if(n>50001)throw Error('Archivio notifiche da archiviare.');
 if(NOTIF_TEST.headers[name]&&sh.getRange(1,1,1,cols).getDisplayValues()[0].some((v,i)=>v!==NOTIF_TEST.headers[name][i]))throw Error('Struttura notifiche non conforme.');
 return n>1?sh.getRange(2,1,n-1,cols).getValues():[];
}
function notifTimeTest_(v){const n=v instanceof Date?v.getTime():Date.parse(String(v||''));return Number.isFinite(n)?n:0;}
function notifStartTest_(book){
 const rows=notifRowsTest_(book,NOTIF_TEST.config,2);
 const r=rows.find(x=>x[0]==='attive_dal');const t=r?notifTimeTest_(r[1]):0;
 if(!t)throw Error('Notifiche non ancora attivate.');return t;
}
function notifHashTest_(v){return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,String(v),Utilities.Charset.UTF_8).map(x=>('0'+(x&255).toString(16)).slice(-2)).join('');}
function notifMoneyTest_(v){return Number.isFinite(Number(v))?Number(v).toFixed(2).replace('.',',')+' €':'Importo da controllare';}
function notifActorRoleTest_(who,role){
 const s=String(who||'').trim().toLowerCase();
 return role==='amministratore'?'amministratore':role==='marianna'?'marianna':['sara','sonia'].includes(s)?s:'';
}
function notifActorNameTest_(who,role){
 const r=notifActorRoleTest_(who,role);
 return r==='marianna'?'Marianna':r==='sara'?'Sara':r==='sonia'?'Sonia':r==='amministratore'?(typeof auditNomeTest_==='function'?auditNomeTest_(who):'Amministratore'):'Utente';
}
/** DEV: lettura delle descrizioni per la sola campanella.
 * Audit, Prestazioni, Monte ore e Verifiche restano originali: i timestamp
 * entrano nell'hash degli eventi. Nessuna modifica a invii o registri.
 */
function notifLookupBatchTest_(book){
 const specs={
  'Pagamenti':{cols:11,used:[0,1,2,6,9]},
  'Trasferimenti liquidità':{cols:7,used:[0,2,3,4]},
  'Movimenti esterni':{cols:11,used:[0,2,4,5,7]},
  'Spese':{cols:9,used:[0,3,5]}
 };
 // Le due schede opzionali possono mancare in installazioni precedenti.
 // In quel caso si mantiene la semantica del lettore originale.
 if(!book.getSheetByName('Trasferimenti liquidità')||!book.getSheetByName('Movimenti esterni'))return null;
 const names=Object.keys(specs);
 const result=Sheets.Spreadsheets.get(book.getId(),{
  ranges:names.map(n=>"'"+n+"'!A2:"+String.fromCharCode(64+specs[n].cols)),
  fields:'properties(timeZone),sheets(properties(title,gridProperties(rowCount)),data(startRow,startColumn,rowData(values(effectiveValue,effectiveFormat(numberFormat(type))))))'
 });
 if(!result.properties||result.properties.timeZone!=='Europe/Rome')return null;
 const out=new Map();
 for(const sh of result.sheets||[]){
  const name=sh.properties&&sh.properties.title;
  if(!Object.prototype.hasOwnProperty.call(specs,name)||out.has(name))throw Error('Risposta notifiche non conforme.');
  const cap=sh.properties.gridProperties&&sh.properties.gridProperties.rowCount;
  // Conserva il limite getLastRow anche se esistono dati fuori intervallo.
  if(!Number.isInteger(cap)||cap>50001)return null;
  const spec=specs[name],grids=sh.data||[];
  if(grids.length!==1||grids[0].startRow!==1||(grids[0].startColumn||0)!==0)throw Error('Intervallo notifiche non conforme.');
  const rows=[];
  for(const row of grids[0].rowData||[]){
   const values=[];
   for(let i=0;i<spec.cols;i++){
    const cell=(row.values||[])[i]||{},v=cell.effectiveValue||{};
    let value='';
    if(!spec.used.includes(i)){values.push(value);continue;}
    if(Object.prototype.hasOwnProperty.call(v,'numberValue')){
     const type=cell.effectiveFormat&&cell.effectiveFormat.numberFormat&&cell.effectiveFormat.numberFormat.type;
     if(['DATE','DATE_TIME','TIME'].includes(type)){
      if(name!=='Pagamenti'||i!==1||type==='TIME')return null;
      const dt=new Date(Date.UTC(1899,11,30)+Math.floor(v.numberValue)*86400000);
      if(!Number.isFinite(dt.getTime()))return null;
      value=dt.toISOString().slice(0,10);
     }else value=v.numberValue;
    }else if(Object.prototype.hasOwnProperty.call(v,'stringValue'))value=v.stringValue;
    else if(Object.prototype.hasOwnProperty.call(v,'boolValue'))value=v.boolValue;
    else if(v.errorValue)return null;
    values.push(value);
   }
   rows.push(values);
  }
  out.set(name,rows);
 }
 if(out.size!==names.length)throw Error('Schede notifiche mancanti.');
 return out;
}

/** Shared read-only journal adapter. No preview or uncommitted Audit record creates a notification. */
function notifRegistroPrestazioniTest_(book){
 const sh=book.getSheetByName('Registro correzioni prestazioni');
 if(!sh)return [];
 const headers=['ID richiesta','ID prestazione','ID persona','Data e ora ISO','Azione','Impronta richiesta','Evento JSON'];
 if(sh.getLastColumn()!==7||sh.getRange(1,1,1,7).getDisplayValues()[0].some((v,i)=>v!==headers[i]))throw Error('Registro correzioni non conforme.');
 const n=sh.getLastRow();if(n>30001)throw Error('Registro correzioni troppo grande.');
 const rows=n>1?sh.getRange(2,1,n-1,7).getValues():[],seen=new Set();
 return rows.map(r=>{
  const p=JSON.parse(r[6]),e=p&&p.event;
  if(!e||p.duplicate!==false||e.requestId!==r[0]||e.shiftId!==r[1]||e.person!==r[2]||e.at!==r[3]||e.action!==r[4]||e.fingerprint!==r[5]||seen.has(e.requestId)||!['sara','sonia'].includes(e.person)||!Array.isArray(p.notifications)||!notifTimeTest_(e.at))throw Error('Registro correzioni incoerente.');
  seen.add(e.requestId);return p;
 });
}
function notifCorrezioniPrestazioniTest_(plans,start){
 const events=[];
 for(const p of plans){
  const e=p.event,time=notifTimeTest_(e.at);
  if(time<start||time>Date.now()+60000)continue;
  const person=e.person,actor=String(e.actor||'').trim().toLowerCase(),actorRole=notifActorRoleTest_(actor,e.role);
  if(!actor||!actorRole)throw Error('Autore correzione non valido.');
  const name=person==='sara'?'Sara':'Sonia';
  const base={time,actor,actorRole,actorName:e.role==='amministratore'?'Amministratore':name,target:person,category:'prestazioni',section:'prestazioni'};
  function emit(type,audience,title,description,section){
   const key=notifHashTest_(JSON.stringify(['shift-journal',e.requestId,type]));
   events.push(Object.assign({},base,{key,op:type,audience,title,description,section,staffDetail:audience==='staff'?description:'',mariannaDetail:audience==='marianna'?description:''}));
  }
  if(e.action==='SEGNALA'){
   if(e.role!=='staff'||actor!==person||!p.report||p.report.status!=='IN_ATTESA')throw Error('Segnalazione incoerente.');
   emit('SHIFT_REPORT_NEW','admin','Nuova segnalazione',name+' ha segnalato un errore in una prestazione.','segnalazioni');
  }else if(e.action==='RESPINGI'){
   if(e.role!=='amministratore'||!p.report||p.report.status!=='RESPINTA')throw Error('Decisione incoerente.');
   emit('SHIFT_REPORT_REJECTED','staff','Segnalazione respinta','L’amministratore ha esaminato la tua segnalazione e l’ha respinta. Consulta lo storico.','correzioni');
   emit('SHIFT_REPORT_REJECTED_ADMIN','admin','Segnalazione respinta','Segnalazione di '+name+' respinta.','segnalazioni');
  }else if(e.action==='CORREGGI'){
   if(e.role!=='amministratore'||!['MODIFICA','ANNULLA','RETTIFICA'].includes(e.operation))throw Error('Correzione incoerente.');
   const verb=e.operation==='ANNULLA'?'annullata':e.operation==='RETTIFICA'?'rettificata':'modificata';
   const title='Prestazione '+verb;
   emit('SHIFT_CORRECTION_ADMIN','admin',title,'Prestazione di '+name+' '+verb+'.','prestazioni');
   emit('SHIFT_CORRECTION_MARIANNA','marianna',title,'La prestazione di '+name+' è stata '+verb+'. Non devi approvarla di nuovo. Consulta il registro.','audit');
   emit('SHIFT_CORRECTION_STAFF','staff',p.report?'Segnalazione accolta':title,'Una tua prestazione è stata '+verb+'. Consulta lo storico.','correzioni');
  }
 }
 return events;
}
/** Minimal history projection. No actor email, raw row, fingerprint, or other staff data. */
function storicoCorrezioniVisibileTest_(plans,role,identity){
 if(!['marianna','staff'].includes(role)||role==='staff'&&!['sara','sonia'].includes(identity))throw Error('Accesso non autorizzato.');
 const safe=r=>Array.isArray(r)&&r.length===22?{date:r[2],start:r[5],end:r[6],activity:r[8],mezzo:r[9],status:r[14]}:null;
 const corrections=[],reports=new Map();
 for(const p of plans){
  const e=p.event;if(role==='staff'&&e.person!==identity)continue;
  if(e.action==='CORREGGI')corrections.push({id:e.shiftId,at:e.at,person:e.person,operation:e.operation,before:safe(e.effectiveBefore||e.before),after:safe(e.after||e.corrected)});
  if(role==='staff'&&p.report)reports.set(p.report.id,{id:p.report.id,shiftId:p.report.shiftId,createdAt:p.report.createdAt,status:p.report.status,category:p.report.category,description:p.report.description,decisionReason:p.report.decisionReason||''});
 }
 return {corrections:corrections.reverse(),reports:Array.from(reports.values()).reverse()};
}

function notifEventsTest_(book,lookups){
 const lookup=(name,cols,required=true)=>lookups&&lookups.has(name)?lookups.get(name):notifRowsTest_(book,name,cols,required);
 const start=notifStartTest_(book),events=[],seen=new Set(),registered=new Set();
 const shifts=new Map(notifRowsTest_(book,'Prestazioni',22).filter(r=>r[0]).map(r=>[String(r[0]),r]));
 const payments=new Map(lookup('Pagamenti',11).filter(r=>r[0]&&String(r[9])==='CONFERMATO_TEST').map(r=>[String(r[0]),r]));
 const transfers=new Map(lookup('Trasferimenti liquidità',7,false).map(r=>[String(r[0]),r]));
 const external=new Map(lookup('Movimenti esterni',11,false).map(r=>[String(r[0]),r]));
 const expenses=new Map(lookup('Spese',9).map(r=>[String(r[0]),r]));
 const defs={
 REGISTRA_PRESTAZIONE_TEST:['prestazioni','Prestazione registrata','prestazioni'],
 MODIFICA_STATO_PRESTAZIONE:['approvazioni','Stato prestazione aggiornato','prestazioni'],
 CONFERMA_PAGAMENTO_TEST:['pagamenti','Pagamento registrato','pagamenti'],
 REGISTRA_SPESA_TEST:['pagamenti','Spesa registrata','spese'],
 REGISTRA_PRESSIONE_TEST:['pressione','Pressione registrata','pressione'],
 REGISTRA_ENTRATA_TEST:['movimenti','Entrata registrata','spese'],
 TRASFERIMENTO_LIQUIDITA_TEST:['movimenti','Trasferimento registrato','liquidita'],
 MOVIMENTO_ESTERNO_TEST:['movimenti','Movimento con altra persona','spese'],
 RILEVA_SALDO_POSTE_TEST:['gestione','Saldo libretto aggiornato','liquidita'],
 RILEVA_SALDO_POSTEPAY_TEST:['gestione','Saldo Postepay aggiornato','liquidita'],
 RILEVA_CONTANTI_TEST:['gestione','Contanti rilevati','liquidita'],
 IMPOSTA_MONTE_ORE_TEST:['gestione','Monte ore aggiornato','monte'],
 IMPOSTA_FORFAIT_TEST:['gestione','Forfait aggiornato','prestazioni'],
 NUOVA_PENSIONE_TEST:['gestione','Pensione configurata','pensioni'],
 VARIA_PENSIONE_TEST:['gestione','Pensione modificata','pensioni'],
 VERIFICA_MOVIMENTO_TEST:['gestione','Verifica movimento modificata','movimenti']
 };
 function add(at,op,who,role,id,detail,targetOverride){
  if(op==='FLUSSO_PRESTAZIONI_TEST')return; // represented only by the committed journal
  const time=notifTimeTest_(at),actor=String(who||'').trim().toLowerCase(),actorRole=notifActorRoleTest_(actor,role),def=defs[op]|| (actorRole==='amministratore'?['gestione','Operazione amministrativa','audit']:null);
  if(!def||!actorRole||!actor||!id||time<start||time>Date.now()+60000)return;
  const shift=shifts.get(String(id)),pay=payments.get(String(id)),tr=transfers.get(String(id)),ext=external.get(String(id)),exp=expenses.get(String(id));
  let target=targetOverride||'',description=String(detail||'').slice(0,350),staffDetail='',mariannaDetail='',title=def[1];
  if(op==='REGISTRA_PRESTAZIONE_TEST'||op==='MODIFICA_STATO_PRESTAZIONE'){
   if(!shift)return;target=String(shift[3]).toLowerCase();
   const base=String(shift[4])+' · '+dataPonte_(shift[2])+' · '+String(shift[8]);
   if(op==='REGISTRA_PRESTAZIONE_TEST'){description=base;staffDetail='È stata registrata una tua prestazione: '+base;mariannaDetail=base+'. Controlla se è giusta.';}
   else {const m=/→\s*(Approvato|Da verificare|Rifiutato)/.exec(description);if(!m)return;const state=m[1];description=base+' · '+state;staffDetail=base+' · '+state;mariannaDetail=state==='Approvato'?base+'. Controlla se devi ancora pagare.':description;title=state==='Approvato'?'Prestazione approvata':state==='Rifiutato'?'Prestazione rifiutata':'Prestazione da verificare';}
  }else if(op==='CONFERMA_PAGAMENTO_TEST'){
   if(!pay)return;target=String(pay[2]).trim().toLowerCase();description=String(pay[2])+' · '+notifMoneyTest_(pay[6])+' · '+dataPonte_(pay[1]);staffDetail='È stato registrato un pagamento di '+notifMoneyTest_(pay[6])+'.';mariannaDetail=description;
  }else if(op==='TRASFERIMENTO_LIQUIDITA_TEST'){
   if(!tr)return;const name=k=>k==='Poste'?'Libretto':String(k);description=name(tr[2])+' → '+name(tr[3])+' · '+notifMoneyTest_(tr[4]);mariannaDetail=description;title=tr[3]==='Postepay'?'Ricarica Postepay registrata':tr[3]==='Contanti'?'Prelievo registrato':'Trasferimento registrato';
  }else if(op==='MOVIMENTO_ESTERNO_TEST'){
   if(!ext)return;description=String(ext[2])+' · '+String(ext[4])+' · '+String(ext[5])+' · '+notifMoneyTest_(ext[7]);mariannaDetail=description;title=ext[2]==='Entrata'?'Soldi ricevuti':'Soldi dati';
  }else if(op==='REGISTRA_SPESA_TEST'){
   if(!exp)return;description=String(exp[3])+' · '+notifMoneyTest_(exp[5]);mariannaDetail=description;
  }else if(op==='REGISTRA_PRESSIONE_TEST'){description='È stata registrata una misurazione della pressione.';}
  else if(op==='IMPOSTA_MONTE_ORE_TEST'||op==='IMPOSTA_FORFAIT_TEST'){
   if(!target)target=String(id).toLowerCase().split(/[\s|]/)[0];
   if(['sara','sonia'].includes(target))staffDetail=op==='IMPOSTA_MONTE_ORE_TEST'?'Il tuo monte ore è stato aggiornato.':'Il tuo forfait di accompagnamento è stato aggiornato.';
  }
  const key=notifHashTest_(JSON.stringify([time,op,actor,String(id),String(detail||'')]));
  if(seen.has(key))return;seen.add(key);
  events.push({key,time,op,actor,actorRole,actorName:notifActorNameTest_(who,role),target,title,description,staffDetail,mariannaDetail,category:def[0],section:def[2]});
 }
 notifRowsTest_(book,'Audit',6).forEach(r=>{if(r[1]==='REGISTRA_PRESTAZIONE_TEST')registered.add(String(r[4]));add(r[0],String(r[1]),r[2],String(r[3]),r[4],r[5]);});
 shifts.forEach((r,id)=>{if(String(r[16])==='Area personale TEST'&&['sara','sonia'].includes(String(r[3]).toLowerCase())&&!registered.has(id))add(r[1],'REGISTRA_PRESTAZIONE_TEST',r[4],'assistente',id,String(r[4])+' · '+dataPonte_(r[2])+' · '+String(r[8]));});
 notifRowsTest_(book,'Monte ore assistenti',5).forEach(r=>{if(r[0]&&r[3])add(r[3],'IMPOSTA_MONTE_ORE_TEST',r[4],'amministratore',String(r[0])+' '+dataPonte_(r[1]),String(r[0])+' · '+Number(r[2])+' minuti settimanali',String(r[0]).toLowerCase());});
 notifRowsTest_(book,'Verifiche movimenti',5,false).forEach(r=>{if(r[0]&&r[3])add(r[3],'VERIFICA_MOVIMENTO_TEST',r[4],'amministratore',String(r[0]),String(r[2])==='SI'?'Movimento verificato':'Verifica annullata');});
 events.push(...notifCorrezioniPrestazioniTest_(notifRegistroPrestazioniTest_(book),start));
 return events.sort((a,b)=>b.time-a.time||a.key.localeCompare(b.key));
}
function notifVisibleTest_(e,role,identity){
 if(e.audience)return e.audience===role&&(role==='admin'?e.actor!==identity:role==='staff'?e.target===identity:role==='marianna');
 if(role==='admin')return e.actor!==identity;
 if(role==='marianna')return e.actorRole!=='marianna'&&!!e.mariannaDetail;
 if(role==='staff')return e.target===identity&&!!e.staffDetail&&e.actorRole!==identity;
 return false;
}
function notifRecipientTest_(role,id){return role+':'+String(id).trim().toLowerCase();}
function notifViewTest_(e,role,read){
 return {id:e.key,at:new Date(e.time).toISOString(),title:e.title,detail:role==='admin'?e.actorName+' · '+e.description:role==='marianna'?e.mariannaDetail:e.staffDetail,read,
 ...(e.audience?{correction:true}:{}),section:e.audience?e.section:role==='admin'?e.section:role==='marianna'?['prestazioni','approvazioni','pagamenti'].includes(e.category)&&['prestazioni','pagamenti'].includes(e.section)?'review':e.section==='spese'?'budget':'home':e.section==='pagamenti'?'payments':e.section==='monte'?'monte':'shifts'};
}
function notifListCoreTest_(book,role,identity,probe){
 let lookups=null;
 if(probe&&typeof probe==='object')probe.used='legacy';
 const enabled=probe===false?false:probe&&typeof probe==='object'?probe.mode==='batch':
   ['admin','marianna'].includes(role)&&PropertiesService.getScriptProperties().getProperty('NOTIF_BATCH_TEST')!=='false';
 if(enabled){
  const t=Date.now();let status='ok';
  try{
   lookups=notifLookupBatchTest_(book);
   if(lookups){if(probe&&typeof probe==='object')probe.used='batch';}else status='legacy';
  }catch(e){status=/DEADLINE_EXCEEDED/i.test(String(e&&e.message||e))?'deadline':'errore';throw e;}
  finally{console.log(JSON.stringify({diagnostica:'notifiche-dev',fase:'lettura_multischeda',ms:Date.now()-t,esito:status}));}
 }
 const key=notifRecipientTest_(role,identity);
 const read=new Set(notifRowsTest_(book,NOTIF_TEST.reads,3).filter(r=>r[0]===key).map(r=>String(r[1])));
 const all=notifEventsTest_(book,lookups).filter(e=>notifVisibleTest_(e,role,identity));
 if(probe&&typeof probe==='object')probe.events=JSON.stringify(all);
 // Mostra tutte le non lette prima delle lette; non espone identità o dati grezzi.
 const ordered=all.slice().sort((a,b)=>Number(read.has(a.key))-Number(read.has(b.key))||b.time-a.time);
 return {test:true,unread:all.filter(e=>!read.has(e.key)).length,total:all.length,entries:ordered.slice(0,200).map(e=>notifViewTest_(e,role,read.has(e.key))),extra:Math.max(0,all.length-200)};
}
function notifMarkCoreTest_(book,role,identity,id,all){
 if(typeof all!=='boolean'||(!all&&!/^[a-f0-9]{64}$/.test(String(id))))throw Error('Notifica non valida.');
 const lock=LockService.getScriptLock();if(!lock.tryLock(15000))throw Error('Archivio occupato.');
 try{
  const key=notifRecipientTest_(role,identity),read=new Set(notifRowsTest_(book,NOTIF_TEST.reads,3).filter(r=>r[0]===key).map(r=>String(r[1])));
  const events=notifEventsTest_(book).filter(e=>notifVisibleTest_(e,role,identity));
  if(!all&&!events.some(e=>e.key===id))throw Error('Notifica non disponibile.');
  const rows=events.filter(e=>(all||e.key===id)&&!read.has(e.key)).map(e=>[key,e.key,new Date()]);
  if(rows.length){const sh=book.getSheetByName(NOTIF_TEST.reads);rows.forEach(r=>sh.appendRow(r));}
  return notifListCoreTest_(book,role,identity,false);
 }finally{lock.releaseLock();}
}

/** Solo editor proprietario ponte TEST. Nessun invio, nessuna marcatura di lettura. */
function diagnosticaNotificheTest(){
 if(typeof notifOwnerEditorTest_!=='function')throw Error('Eseguire nel ponte TEST.');
 const book=notifOwnerEditorTest_(),who=String(Session.getActiveUser().getEmail()||'').trim().toLowerCase();
 const roles=[['admin',who]];
 const marianna=String(PropertiesService.getScriptProperties().getProperty('PORTAL_USER_EMAIL')||'').trim().toLowerCase();
 if(marianna)roles.push(['marianna',marianna]);
 const start=Date.now(),results=[];
 for(const [role,id] of roles){
  if(Date.now()-start>60000){results.push({ruolo:role,esito:'non_eseguito_limite'});continue;}
  let mode='legacy',t=Date.now();
  try{
   const a={mode:'legacy'},b={mode:'batch'},old=notifListCoreTest_(book,role,id,a),msLegacy=Date.now()-t;
   if(Date.now()-start>60000){results.push({ruolo:role,msLegacy,esito:'non_eseguito_limite'});continue;}
   mode='batch';t=Date.now();
   const fresh=notifListCoreTest_(book,role,id,b),msBatch=Date.now()-t;
   const same=JSON.stringify(old)===JSON.stringify(fresh)&&a.events===b.events;
   results.push({ruolo:role,msLegacy,msBatch,modoEffettivo:b.used,risultatiIdentici:same,esito:!same?'differenza':b.used==='batch'?'ok':'fallback_legacy'});
  }catch(e){results.push({ruolo:role,modo:mode,ms:Date.now()-t,esito:/DEADLINE_EXCEEDED/i.test(String(e&&e.message||e))?'deadline':'errore'});}
 }
 results.forEach(r=>console.log(JSON.stringify(Object.assign({diagnostica:'notifiche-dev'},r))));
 const ok=results.every(r=>r.esito==='ok');
 console.log(JSON.stringify({diagnostica:'notifiche-dev',fase:'fine',ms:Date.now()-start,esito:ok?'ok':'verificare'}));
 return {test:true,ok,results};
}


/** Operational projection, not an accounting projection. Never rewrite historical
 * amounts, payment dates or original payment links. Full journal is authoritative. */
function indiceRettificheEffettiveTest_(plans){
 const index=new Map(),settled=new Set(),ids=new Set();
 for(const p of plans){
  const e=p.event;if(!e||ids.has(e.requestId))throw Error('Registro rettifiche incoerente.');ids.add(e.requestId);
  if(p.adjustment){
   const a=p.adjustment,previous=index.get(a.shiftId),row=a.corrected;
   if(e.action!=='CORREGGI'||e.operation!=='RETTIFICA'||a.id!==e.requestId||a.shiftId!==e.shiftId||a.person!==e.person||
      !Array.isArray(row)||row.length!==22||row[0]!==a.shiftId||row[3]!==a.person||row[20]!==a.paymentId||row[21]!=='Saldato'||
      !Array.isArray(e.before)||e.before.length!==22||[0,1,3,4,12,13,14,15,16,17,18,20,21].some(i=>JSON.stringify(row[i])!==JSON.stringify(e.before[i]))||
      !Number.isSafeInteger(a.deltaCents)||!a.calculation||!Number.isSafeInteger(a.calculation.totalCents)||
      JSON.stringify(a.previousIds||[])!==JSON.stringify(previous?previous.ids:[])||
      previous&&(previous.pending&&!settled.has(previous.id)||JSON.stringify(e.before)!==JSON.stringify(previous.original)||JSON.stringify(e.effectiveBefore)!==JSON.stringify(previous.row)))throw Error('Catena rettifiche incoerente.');
   index.set(a.shiftId,{id:a.id,ids:(previous?previous.ids:[]).concat(a.id),row,original:e.before,person:a.person,paymentId:a.paymentId,pending:a.deltaCents!==0,lastDelta:a.deltaCents,calculation:a.calculation,cumulativeDelta:(previous?previous.cumulativeDelta:0)+a.deltaCents});
  }
  if(p.settlement){
   const x=p.settlement,a=index.get(e.shiftId);
   if(e.action!=='REGOLA'||e.role!=='amministratore'||!a||a.id!==x.adjustmentId||!a.pending||settled.has(x.adjustmentId)||x.id!==e.requestId||x.shiftId!==e.shiftId||x.person!==a.person||x.paymentId!==a.paymentId||x.cents!==Math.abs(a.lastDelta)||x.direction!==(a.lastDelta>0?'Uscita':'Entrata')||!['Poste','Postepay','Contanti'].includes(x.account))throw Error('Regolamento incoerente.');
   settled.add(x.adjustmentId);a.pending=false;
  }
 }
 return index;
}
function righeEffettiveRettificheTest_(rows,plans){
 const index=indiceRettificheEffettiveTest_(plans),seen=new Set();
 const result=rows.map(r=>{
  const id=String(r[0]),a=index.get(id);if(!a)return r;
  if(seen.has(id)||String(r[3]).trim().toLowerCase()!==a.person||String(r[20])!==a.paymentId||String(r[21])!=='Saldato')throw Error('Prestazione storica da riconciliare.');
  seen.add(id);
  const copy=r.slice();for(const i of [2,5,6,7,8,9,10,11,19])copy[i]=a.row[i];
  return copy;
 });
 if(seen.size!==index.size)throw Error('Prestazione rettificata mancante.');
 return result;
}


/** Keep the service-period report's original accounting totals intact.
 * Show the effective service and its cumulative differences as a separate detail. */
function dettagliRettificheReportTest_(plans,person,from,to,filter){
 if(!['sara','sonia'].includes(person))throw Error('Persona non autorizzata.');
 if(!['all','approved','paid'].includes(filter))return [];
 const index=indiceRettificheEffettiveTest_(plans),out=[];
 for(const a of index.values()){
  if(a.person!==person)continue;
  const originalDate=dataPonte_(a.original[2]),date=dataPonte_(a.row[2]);
  if(!(originalDate>=from&&originalDate<=to||date>=from&&date<=to))continue;
  const related=plans.filter(p=>p.event.shiftId===a.row[0]&&p.settlement);
  const settled=related.reduce((n,p)=>n+(p.settlement.direction==='Uscita'?p.settlement.cents:-p.settlement.cents),0);
  const historical=denaroPonte_(a.original[13]),pending=a.cumulativeDelta-settled;
  if(![historical,settled,pending,a.calculation.totalCents].every(Number.isSafeInteger)||historical+a.cumulativeDelta!==a.calculation.totalCents)throw Error('Importi rettifica incoerenti.');
  out.push({id:a.row[0],originalDate,originalStart:a.original[5],originalEnd:a.original[6],originalActivity:a.original[8],date,start:a.row[5],end:a.row[6],activity:a.row[8],historicalCents:historical,correctedCents:a.calculation.totalCents,settledDeltaCents:settled,pendingDeltaCents:pending});
 }
 return out;
}

/** Payment-history view: settlements are distinct from original wage payments.
 * Scope by authenticated role before returning any entry; no receipt or actor identity. */
function storicoRegolamentiVisibiliTest_(plans,person,from,to,source){
 if(!['all','sara','sonia'].includes(person)||!['all','Poste','Postepay','Contanti','unknown'].includes(source))throw Error('Filtri non validi.');
 indiceRettificheEffettiveTest_(plans);
 const rows=[];
 for(const p of plans){
  if(!p.settlement)continue;
  const x=p.settlement,e=p.event;
  if(e.action!=='REGOLA'||x.id!==e.requestId||x.person!==e.person||x.shiftId!==e.shiftId||!['sara','sonia'].includes(x.person)||
    !['Poste','Postepay','Contanti'].includes(x.account)||!['Entrata','Uscita'].includes(x.direction)||!Number.isSafeInteger(x.cents)||x.cents<=0||
    typeof x.date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(x.date))throw Error('Regolamento incoerente.');
  if(person!=='all'&&person!==x.person||x.date<from||x.date>to||source!=='all'&&source!==x.account)continue;
  rows.push({id:x.id,adjustmentId:x.adjustmentId,paymentId:x.paymentId,person:x.person,date:x.date,source:x.account,direction:x.direction,cents:x.cents});
 }
 rows.sort((a,b)=>b.date.localeCompare(a.date)||b.id.localeCompare(a.id));
 return {entries:rows,paidCents:rows.filter(r=>r.direction==='Uscita').reduce((n,r)=>n+r.cents,0),recoveredCents:rows.filter(r=>r.direction==='Entrata').reduce((n,r)=>n+r.cents,0)};
}
