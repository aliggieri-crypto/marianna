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
function notifEventsTest_(book){
 const start=notifStartTest_(book),events=[],seen=new Set(),registered=new Set();
 const shifts=new Map(notifRowsTest_(book,'Prestazioni',22).filter(r=>r[0]).map(r=>[String(r[0]),r]));
 const payments=new Map(notifRowsTest_(book,'Pagamenti',11).filter(r=>r[0]&&String(r[9])==='CONFERMATO_TEST').map(r=>[String(r[0]),r]));
 const transfers=new Map(notifRowsTest_(book,'Trasferimenti liquidità',7,false).map(r=>[String(r[0]),r]));
 const external=new Map(notifRowsTest_(book,'Movimenti esterni',11,false).map(r=>[String(r[0]),r]));
 const expenses=new Map(notifRowsTest_(book,'Spese',9).map(r=>[String(r[0]),r]));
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
 return events.sort((a,b)=>b.time-a.time||a.key.localeCompare(b.key));
}
function notifVisibleTest_(e,role,identity){
 if(role==='admin')return e.actor!==identity;
 if(role==='marianna')return e.actorRole!=='marianna'&&!!e.mariannaDetail;
 if(role==='staff')return e.target===identity&&!!e.staffDetail&&e.actorRole!==identity;
 return false;
}
function notifRecipientTest_(role,id){return role+':'+String(id).trim().toLowerCase();}
function notifViewTest_(e,role,read){
 return {id:e.key,at:new Date(e.time).toISOString(),title:e.title,detail:role==='admin'?e.actorName+' · '+e.description:role==='marianna'?e.mariannaDetail:e.staffDetail,read,
 section:role==='admin'?e.section:role==='marianna'?['prestazioni','approvazioni','pagamenti'].includes(e.category)&&['prestazioni','pagamenti'].includes(e.section)?'review':e.section==='spese'?'budget':'home':e.section==='pagamenti'?'payments':e.section==='monte'?'monte':'shifts'};
}
function notifListCoreTest_(book,role,identity){
 const key=notifRecipientTest_(role,identity);
 const read=new Set(notifRowsTest_(book,NOTIF_TEST.reads,3).filter(r=>r[0]===key).map(r=>String(r[1])));
 const all=notifEventsTest_(book).filter(e=>notifVisibleTest_(e,role,identity));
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
  if(rows.length){const sh=book.getSheetByName(NOTIF_TEST.reads);sh.getRange(sh.getLastRow()+1,1,rows.length,3).setValues(rows);}
  return notifListCoreTest_(book,role,identity);
 }finally{lock.releaseLock();}
}
