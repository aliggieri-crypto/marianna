/** Portale amministrativo TEST: operazioni dell'archivio eseguite dal ponte privato. */
function getPrestazioniTest(){return chiamaArchivioAdminMultiTest_('getPrestazioniTest',[]);}
function verificaAdminTest(){return chiamaArchivioAdminMultiTest_('verificaAdminTest',[]);}

function doGet(e) {
  const who=checkAdmin_();
  if(e&&e.parameter&&e.parameter.diagnostica==='comunicazione'){
    checkAdminOwner_();
    return HtmlService.createHtmlOutput("<!DOCTYPE html><html lang=\"it\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"><title>Diagnostica comunicazione TEST</title><style>body{font:16px/1.5 system-ui,sans-serif;color:#17233b;background:#f5f7fa;margin:0;padding:24px}main{max-width:760px;margin:auto;background:white;border:1px solid #d5dce7;border-radius:12px;padding:24px}h1{font-size:24px;margin-top:0}button{font:inherit;padding:10px 16px;background:#1f4d86;color:white;border:0;border-radius:6px;cursor:pointer}button:disabled{opacity:.55;cursor:default}textarea{width:100%;box-sizing:border-box;font:13px/1.5 monospace;min-height:290px;padding:12px;border:1px solid #aebaca;border-radius:6px}label{display:block;font-weight:600;margin:16px 0 6px}p{margin:12px 0}</style></head><body><main><h1>Diagnostica comunicazione TEST</h1><p>Tre prove in sola lettura: risposta locale, archivio e budget mensile. Le notifiche non vengono avviate. Nessun dato economico viene mostrato.</p><button id=\"start\" type=\"button\">Avvia collaudo</button><p id=\"status\" role=\"status\" aria-live=\"polite\">Pronto.</p><label for=\"out\">Risultati tecnici da copiare</label><textarea id=\"out\" readonly></textarea></main><script>\n(function(){\nconst start=document.getElementById('start'),status=document.getElementById('status'),out=document.getElementById('out');\nconst modes=['locale','archivio','budget'];\nconst labels={locale:'Risposta locale',archivio:'Verifica archivio',budget:'Budget mensile'};\nfunction append(value){out.value+=(out.value?'\\n':'')+JSON.stringify(value);}\nfunction run(mode){\n return new Promise(resolve=>{\n  const started=performance.now();let settled=false;\n  status.textContent=labels[mode]+' in corso…';\n  const timer=setTimeout(()=>{if(!settled)status.textContent=labels[mode]+': dopo 20 secondi la richiesta è ancora in corso. Nessun nuovo tentativo automatico.';},20000);\n  function finish(data){if(settled)return;settled=true;clearTimeout(timer);append(Object.assign({browserMs:Math.round(performance.now()-started)},data));resolve(data.ok===true);}\n  function failed(e){const msg=String(e&&e.message||e);finish({modo:mode,ok:false,errore:/DEADLINE_EXCEEDED/i.test(msg)?'deadline':'risposta_non_disponibile'});}\n  try{google.script.run.withSuccessHandler(r=>{if(!r||r.modo!==mode||typeof r.ok!=='boolean'){finish({modo:mode,ok:false,errore:'risposta_non_valida'});return;}finish(r);}).withFailureHandler(failed).diagnosticaComunicazioneAdminTest(mode);}catch(e){failed(e);}\n });\n}\nstart.addEventListener('click',async()=>{\n start.disabled=true;out.value='';\n try{for(const mode of modes){if(!await run(mode)){status.textContent='Prova terminata con errore. Copia i risultati. Non è stato eseguito alcun nuovo tentativo.';return;}}\n status.textContent='Collaudo terminato. Copia i risultati.';}\n finally{start.disabled=false;}\n});\n})();\n</script></body></html>").setTitle('Diagnostica comunicazione TEST').addMetaTag('viewport','width=device-width, initial-scale=1');
  }
  const output=HtmlService.createHtmlOutputFromFile('Admin').addMetaTag('viewport', 'width=device-width, initial-scale=1');
  try{output.setTitle(titoloSchedaAdminTest_(who));}catch(e){try{output.setTitle('Gestionale Marianna - Amministratore - DEV');}catch(ignored){}}
  try{output.setFaviconUrl('https://raw.githubusercontent.com/aliggieri-crypto/marianna/b3d9466766917f97b25ddb91753b1b7f614b9f10/assets/favicon-dev.png');}catch(e){console.warn('Favicon DEV non disponibile.');}
  return output;
}
function aggiornaStatoTest(id,status) {
  checkAdmin_();
  return chiamaPonteAdminTest_('adminAggiornaStatoTest',{
    id:String(id||''),status:String(status||'')
  });
}
function adminEmailValidaMulti_(email){return typeof email==='string'&&email.length<=254&&/^[A-Za-z0-9.!#$%&'*+/=?^_~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(email);}
function adminEmailConsentitaMulti_(props,email){
 const owner=String(props.getProperty('ADMIN_EMAIL')||'').trim().toLowerCase();
 const additional=String(props.getProperty('ADMIN_EXTRA_EMAILS')||'').split(',').map(s=>s.trim().toLowerCase()).filter(Boolean);
 if(!adminEmailValidaMulti_(owner)||additional.length>20||additional.some(s=>!adminEmailValidaMulti_(s)))throw Error('Configurazione amministratori non valida.');
 return adminEmailValidaMulti_(email)&&(email===owner||additional.includes(email));
}

function checkAdmin_(){const props=PropertiesService.getScriptProperties();const active=String(Session.getActiveUser().getEmail()||'').trim().toLowerCase(),effective=String(Session.getEffectiveUser().getEmail()||'').trim().toLowerCase();if(!active||active!==effective||!adminEmailConsentitaMulti_(props,active))throw Error('Accesso non autorizzato. Accedi con il tuo account Google autorizzato.');return active;}
function checkAdminOwner_(){const who=checkAdmin_();if(who!==String(PropertiesService.getScriptProperties().getProperty('ADMIN_EMAIL')||'').trim().toLowerCase())throw Error('Operazione riservata al proprietario.');return who;}
function identitaAdminTest(){
 const who=checkAdmin_(),result={test:true,user:who,name:'',photo:''};
 const raw=PropertiesService.getScriptProperties().getProperty('ADMIN_PROFILES_TEST')||'{}';
 try{
  const profiles=JSON.parse(raw);
  if(!profiles||typeof profiles!=='object'||Array.isArray(profiles)||!Object.prototype.hasOwnProperty.call(profiles,who))return result;
  const p=profiles[who];if(!p||typeof p!=='object')return result;
  if(typeof p.name==='string'&&p.name.trim()&&p.name.length<=100)result.name=p.name.trim();
  if(typeof p.photo==='string'&&p.photo.length<=8500&&/^\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(p.photo))result.photo=p.photo;
 }catch(e){/* Profilo facoltativo: non bloccare l'accesso. */}
 return result;
}

function titoloSchedaAdminTest_(who){
 const profile=identitaAdminTest();
 const name=profile.user===who&&profile.name?profile.name.trim().split(/\s+/)[0]:'Amministratore';
 return 'Gestionale Marianna - '+name+' - DEV';
}
