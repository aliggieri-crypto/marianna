/** Canale di servizio TEST dedicato. Nessun accesso alle operazioni del portale.
 * Disabilitato senza chiave distinta configurata esplicitamente dal proprietario.
 * La firma della risposta lega il risultato alla singola richiesta.
 */
const NOTIF_REMOTE_TEST=Object.freeze({protocol:'MARIANNA_NOTIF_MAINT_V1',environment:'TEST',action:'maintenanceNotificationsV1',
 key:'NOTIF_MAINTENANCE_KEY_TEST',maxAge:60000});
function notifRemoteMacTest_(text,key){
 return Utilities.computeHmacSha256Signature(text,key).map(x=>('0'+(x&255).toString(16)).slice(-2)).join('');
}
function notifRemoteEqualTest_(a,b){
 if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;
 let difference=0;for(let i=0;i<a.length;i++)difference|=a.charCodeAt(i)^b.charCodeAt(i);
 return difference===0;
}
function notifRemoteCommandTest_(r){
 const props=PropertiesService.getScriptProperties(),c=NOTIF_REMOTE_TEST,key=String(props.getProperty(c.key)||'');
 const deny=()=>{throw Error('Controllo manutenzione non autorizzato.');};
 if(!/^[a-f0-9]{64}$/.test(key)||key===props.getProperty('BRIDGE_SECRET')||key===props.getProperty('STAFF_CENTRAL_SECRET_TEST'))deny();
 if(!notifMaintenanceFieldsTest_(r,'action,command,environment,nonce,protocol,signature,timestamp')||
  r.action!==c.action||r.protocol!==c.protocol||r.environment!==c.environment||
  !notifMaintenanceIdTest_(r.nonce)||!notifMaintenanceTimeTest_(r.timestamp)||Math.abs(Date.now()-r.timestamp)>c.maxAge||
  !/^[a-f0-9]{64}$/.test(r.signature))deny();
 const cmd=r.command;
 if(!cmd||!['status','pause','resume'].includes(cmd.action))deny();
 const fields={status:'action',pause:'action,expires,id',resume:'action,id'};
 if(!notifMaintenanceFieldsTest_(cmd,fields[cmd.action])||
  (cmd.action!=='status'&&!notifMaintenanceIdTest_(cmd.id))||
  (cmd.action==='pause'&&!notifMaintenanceTimeTest_(cmd.expires)))deny();
 const signed=[c.protocol,c.environment,r.timestamp,r.nonce,cmd.action,cmd.id||'',cmd.expires||''].join('\n');
 if(!notifRemoteEqualTest_(r.signature,notifRemoteMacTest_(signed,key)))deny();
 // L'archivio TEST è controllato soltanto dopo autenticazione.
 archivioPonte_();
 const state=notifMaintenanceLockTest_(15000,()=>{
  const now=Date.now(),s=notifMaintenanceReadTest_(props);
  if(Math.abs(now-r.timestamp)>c.maxAge)deny();
  if(cmd.action!=='status'&&r.timestamp<=s.lastRemote)deny();
  notifMaintenanceApplyTest_(s,cmd,now);
  // Marker anti-replay e transizione nello stesso salvataggio atomico.
  if(cmd.action!=='status'){s.lastRemote=r.timestamp;notifMaintenanceSaveTest_(props,s);}
  return notifMaintenanceStatusTest_(s,now);
 });
 const payload=JSON.stringify(state);
 return {ok:true,protocol:c.protocol,environment:c.environment,nonce:r.nonce,payload,
  signature:notifRemoteMacTest_([c.protocol,c.environment,r.nonce,r.timestamp,payload].join('\n'),key)};
}
