/** DEV/TEST: gate persistente delle notifiche, senza eliminare il trigger.
 * Transizioni interne; controller remoto separato, firmato e disabilitato
 * finché non viene configurata esplicitamente la sua chiave TEST dedicata.
 * Nessun timeout riattiva automaticamente gli invii.
 */
const NOTIF_MAINTENANCE_TEST=Object.freeze({
 key:'NOTIF_MAINTENANCE_STATE_V1',maxPauseMs:30*60*1000,staleRunMs:6*60*1000
});
function notifMaintenanceRequireTest_(condition,message){if(!condition)throw Error(message);}
function notifMaintenanceFieldsTest_(obj,keys){
 return !!obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).sort().join(',')===keys;
}
function notifMaintenanceIdTest_(id){return typeof id==='string'&&/^[a-f0-9]{32}$/.test(id);}
function notifMaintenanceTimeTest_(n){return Number.isSafeInteger(n)&&n>0;}
function notifMaintenanceReadTest_(props){
 const raw=props.getProperty(NOTIF_MAINTENANCE_TEST.key);
 if(raw===null)return {v:2,pause:null,active:null,lastRemote:0};
 let s;try{s=JSON.parse(raw);}catch(e){throw Error('Stato manutenzione non valido.');}
 // Compatibilità con il formato DEV precedente, mai ancora pubblicato.
 if(notifMaintenanceFieldsTest_(s,'active,pause,v')&&s.v===1)s={...s,v:2,lastRemote:0};
 const pause=s&&s.pause,active=s&&s.active;
 notifMaintenanceRequireTest_(notifMaintenanceFieldsTest_(s,'active,lastRemote,pause,v')&&s.v===2&&Number.isSafeInteger(s.lastRemote)&&s.lastRemote>=0&&
   (pause===null||(notifMaintenanceFieldsTest_(pause,'expires,id,since')&&notifMaintenanceIdTest_(pause.id)&&
    notifMaintenanceTimeTest_(pause.since)&&notifMaintenanceTimeTest_(pause.expires)&&
    pause.expires>pause.since&&pause.expires-pause.since<=NOTIF_MAINTENANCE_TEST.maxPauseMs))&&
   (active===null||(notifMaintenanceFieldsTest_(active,'id,since')&&notifMaintenanceIdTest_(active.id)&&
    notifMaintenanceTimeTest_(active.since))),'Stato manutenzione non valido.');
 return s;
}
function notifMaintenanceSaveTest_(props,s){
 // Non cancellare la proprietà per "riprendere": salvataggio unico e verifica immediata.
 const raw=JSON.stringify(s);
 props.setProperty(NOTIF_MAINTENANCE_TEST.key,raw);
 notifMaintenanceRequireTest_(props.getProperty(NOTIF_MAINTENANCE_TEST.key)===raw,'Stato manutenzione non confermato.');
}
function notifMaintenanceStatusTest_(s,now){
 return {state:s.pause?(s.active?'DRAINING':'PAUSED'):(s.active?'RUNNING_ACTIVE':'RUNNING_IDLE'),
  request:s.pause?s.pause.id:null,expires:s.pause?s.pause.expires:null,
  expired:!!(s.pause&&now>=s.pause.expires),
  active:s.active?{id:s.active.id,since:s.active.since,stale:now-s.active.since>=NOTIF_MAINTENANCE_TEST.staleRunMs}:null,
  quiescent:!!(s.pause&&!s.active)};
}
function notifMaintenanceLockTest_(wait,callback,onBusy){
 const lock=LockService.getScriptLock();
 if(!lock.tryLock(wait)){
  if(onBusy)return onBusy();
  throw Error('Manutenzione: lock occupato.');
 }
 try{return callback();}finally{lock.releaseLock();}
}
function notifMaintenanceApplyTest_(s,command,now){
 notifMaintenanceRequireTest_(command&&typeof command==='object'&&typeof command.action==='string','Comando manutenzione non valido.');
 if(command.action==='status'){
  notifMaintenanceRequireTest_(notifMaintenanceFieldsTest_(command,'action'),'Comando manutenzione non valido.');
  return false;
 }
 if(command.action==='pause'){
  notifMaintenanceRequireTest_(notifMaintenanceFieldsTest_(command,'action,expires,id')&&
   notifMaintenanceIdTest_(command.id)&&notifMaintenanceTimeTest_(command.expires),'Comando manutenzione non valido.');
  if(s.pause){
   notifMaintenanceRequireTest_(s.pause.id===command.id&&s.pause.expires===command.expires,'Manutenzione già attiva con altra richiesta.');
   return false;
  }
  notifMaintenanceRequireTest_(command.expires>now&&command.expires-now<=NOTIF_MAINTENANCE_TEST.maxPauseMs,'Scadenza manutenzione non valida.');
  s.pause={id:command.id,since:now,expires:command.expires};return true;
 }
 if(command.action==='resume'){
  notifMaintenanceRequireTest_(notifMaintenanceFieldsTest_(command,'action,id')&&notifMaintenanceIdTest_(command.id),'Comando manutenzione non valido.');
  notifMaintenanceRequireTest_(s.pause&&s.pause.id===command.id,'Richiesta manutenzione non corrispondente.');
  notifMaintenanceRequireTest_(!s.active,'Esecuzione notifiche ancora attiva o incerta.');
  s.pause=null;return true;
 }
 throw Error('Comando manutenzione non consentito.');
}
function notifMaintenanceTransitionTest_(props,command){
 return notifMaintenanceLockTest_(15000,()=>{
  const now=Date.now(),s=notifMaintenanceReadTest_(props);
  if(notifMaintenanceApplyTest_(s,command,now))notifMaintenanceSaveTest_(props,s);
  return notifMaintenanceStatusTest_(s,now);
 });
}
function notifMaintenanceBeginTest_(props){
 return notifMaintenanceLockTest_(1000,()=>{
  const now=Date.now(),s=notifMaintenanceReadTest_(props);
  if(s.pause||s.active)return null;
  const id=String(Utilities.getUuid()).replace(/-/g,'').toLowerCase();
  notifMaintenanceRequireTest_(notifMaintenanceIdTest_(id),'Identificativo esecuzione non valido.');
  s.active={id,since:now};notifMaintenanceSaveTest_(props,s);
  return id;
 },()=>null);
}
function notifMaintenanceFinishTest_(props,id){
 return notifMaintenanceLockTest_(15000,()=>{
  const s=notifMaintenanceReadTest_(props);
  notifMaintenanceRequireTest_(s.active&&s.active.id===id,'Esecuzione notifiche non corrispondente.');
  s.active=null;notifMaintenanceSaveTest_(props,s);
 });
}
function notifMaintenanceRunTest_(props,work){
 const id=notifMaintenanceBeginTest_(props);
 if(!id)return {skipped:true};
 // La marcatura attiva dura fino all'ultimo invio E all'ultimo tentativo di
 // registrazione dell'esito. Il lock non viene mantenuto durante MailApp.
 // Una terminazione forzata può lasciare il marker: si blocca fino a
 // riconciliazione dell'esecuzione e del registro, senza scadenza automatica.
 try{return work();}finally{notifMaintenanceFinishTest_(props,id);}
}
function notifMaintenanceOwnerCommandTest_(command){
 const props=PropertiesService.getScriptProperties(),owner=String(props.getProperty('ADMIN_EMAIL')||'').trim().toLowerCase(),
  active=String(Session.getActiveUser().getEmail()||'').trim().toLowerCase(),
  effective=String(Session.getEffectiveUser().getEmail()||'').trim().toLowerCase();
 notifMaintenanceRequireTest_(owner&&active===owner&&effective===owner,'Eseguire dall’editor del proprietario.');
 // Guardia TEST esistente: non accedere per errore al foglio operativo.
 archivioPonte_();
 return notifMaintenanceTransitionTest_(props,command);
}
