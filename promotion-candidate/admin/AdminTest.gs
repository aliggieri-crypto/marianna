/** Portale amministrativo TEST: operazioni dell'archivio eseguite dal ponte privato. */
function getPrestazioniTest(){return chiamaArchivioAdminMultiTest_('getPrestazioniTest',[]);}
function verificaAdminTest(){return chiamaArchivioAdminMultiTest_('verificaAdminTest',[]);}

function doGet() {
  const who=checkAdmin_();
  const output=HtmlService.createHtmlOutputFromFile('Admin').addMetaTag('viewport','width=device-width, initial-scale=1');
  try{output.setTitle(titoloSchedaAdminTest_(who));}catch(e){try{output.setTitle('Gestionale Marianna - Amministratore');}catch(ignored){}}
  try{output.setFaviconUrl('https://raw.githubusercontent.com/aliggieri-crypto/marianna/4a5a69b6531ce7a6ea6b129546c0225ebf4dee62/assets/favicon-prod.png');}catch(e){console.warn('Favicon non disponibile.');}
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

function checkAdmin_(){const props=PropertiesService.getScriptProperties();if(props.getProperty('ENVIRONMENT')!=='PROD')throw Error('Ambiente operativo non configurato.');const active=String(Session.getActiveUser().getEmail()||'').trim().toLowerCase(),effective=String(Session.getEffectiveUser().getEmail()||'').trim().toLowerCase();if(!active)throw Error('Accesso non autorizzato [A1]: Google non comunica l’identità dell’utente attivo.');if(active!==effective)throw Error('Accesso non autorizzato [A2]: identità attiva e identità di esecuzione non coincidono.');if(!adminEmailConsentitaMulti_(props,active))throw Error('Accesso non autorizzato [A3]: account riconosciuto ma non presente tra gli amministratori autorizzati.');return active;}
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
 return 'Gestionale Marianna - '+name;
}
