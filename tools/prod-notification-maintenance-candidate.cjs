// Offline preparation only. No credentials, Google calls, files written or deployment.
const {execFileSync}=require('node:child_process');
const assert=require('node:assert/strict');
const BASE='9589f37b6990cd649cdd20a173b5f44bf6875485';
const DEV='4c0a8338dddb6221f6abf38185855a2c52f36355';
const source=(ref,path)=>execFileSync('git',['show',ref+':'+path],{encoding:'utf8'});
function once(s,from,to){
 assert.equal(s.split(from).length,2,'expected unique patch anchor');
 return s.replace(from,()=>to);
}
const names=s=>s.replace(/(notif(?:Maintenance|Remote)[A-Za-z]*)Test_/g,'$1Prod_')
 .replaceAll('NOTIF_MAINTENANCE_TEST','NOTIF_MAINTENANCE_PROD')
 .replaceAll('NOTIF_REMOTE_TEST','NOTIF_REMOTE_PROD');
function candidate(){
 const sender=source(BASE,'promotion-candidate/central/NotifichePonteTest.gs');
 const bridge=source(BASE,'promotion-candidate/central/PonteArchivioPrivatoTest.gs');
 let gate=names(source(DEV,'backend/ManutenzioneNotificheTest.gs'));
 gate=once(gate,"key:'NOTIF_MAINTENANCE_STATE_V1'","key:'NOTIF_MAINTENANCE_STATE_PROD_V1'");
 gate=once(gate,'/** DEV/TEST:', '/** Candidato PROD, solo preparazione offline:');
 gate=once(gate,'chiave TEST dedicata','chiave PROD dedicata');
 gate=once(gate," // Compatibilità con il formato DEV precedente, mai ancora pubblicato.\n if(notifMaintenanceFieldsProd_(s,'active,pause,v')&&s.v===1)s={...s,v:2,lastRemote:0};\n","");
 gate=once(gate,'// Guardia TEST esistente: non accedere per errore al foglio operativo.','// Guardia PROD esistente: non accedere a un archivio diverso.');
 let remote=names(source(DEV,'backend/ControlloManutenzioneTest.gs'));
 remote=once(remote,'Canale di servizio TEST','Canale di servizio PROD');
 remote=once(remote,"protocol:'MARIANNA_NOTIF_MAINT_V1',environment:'TEST',action:'maintenanceNotificationsV1'","protocol:'MARIANNA_NOTIF_MAINT_PROD_V1',environment:'PROD',action:'maintenanceNotificationsProdV1'");
 remote=once(remote,"key:'NOTIF_MAINTENANCE_KEY_TEST'","key:'NOTIF_MAINTENANCE_KEY_PROD'");
 remote=once(remote,"if(!/^[a-f0-9]{64}$/.test(key)||key===props.getProperty('BRIDGE_SECRET')||key===props.getProperty('STAFF_CENTRAL_SECRET_TEST'))deny();","if(props.getProperty('ENVIRONMENT')!=='PROD'||!/^[a-f0-9]{64}$/.test(key)||['BRIDGE_SECRET','STAFF_CENTRAL_SECRET_PROD','STAFF_CENTRAL_SECRET_TEST','NOTIF_MAINTENANCE_KEY_TEST','REPORT_MAIL_SIGNING_TEST'].some(n=>key===props.getProperty(n)))deny();");
 remote=once(remote,"// L'archivio TEST","// L'archivio PROD");
 const handlerOld="function inviaNotificheProgrammateTest_(){\n // Trigger installabile del proprietario; non accessibile dal portale web.\n const props=PropertiesService.getScriptProperties(),owner=String(props.getProperty('ADMIN_EMAIL')||'').trim().toLowerCase();\n if(String(Session.getEffectiveUser().getEmail()||'').trim().toLowerCase()!==owner)throw Error('Esecuzione non autorizzata.');\n";
 const handlerNew="function inviaNotificheProgrammateTest_(){\n // Nome operativo invariato; il gate copre anche la registrazione finale.\n const props=PropertiesService.getScriptProperties(),owner=String(props.getProperty('ADMIN_EMAIL')||'').trim().toLowerCase();\n if(props.getProperty('ENVIRONMENT')!=='PROD'||!owner||String(Session.getEffectiveUser().getEmail()||'').trim().toLowerCase()!==owner)throw Error('Esecuzione non autorizzata.');\n return notifMaintenanceRunProd_(props,inviaNotificheCorpoProd_);\n}\nfunction inviaNotificheCorpoProd_(){\n";
 const nextSender=once(sender,handlerOld,handlerNew);
 const anchor="    const req=JSON.parse(String(e&&e.postData&&e.postData.contents||''));\n";
 const route="    if(req&&req.action==='maintenanceNotificationsProdV1')return rispostaPonte_(notifRemoteCommandProd_(req));\n";
 const nextBridge=once(bridge,anchor,anchor+route);
 assert.equal(once(nextSender,handlerNew,handlerOld),sender);
 assert.equal(once(nextBridge,anchor+route,anchor),bridge);
 return {gate,remote,sender:nextSender,bridge:nextBridge,original:{sender,bridge},handlerOld,handlerNew,route,anchor};
}
module.exports={candidate,BASE,DEV};
