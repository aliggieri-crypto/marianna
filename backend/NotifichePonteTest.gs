/** Invii email TEST. Installare solo in Marianna – ponte archivio TEST.
 * Configurazione e trigger esclusivamente dall'editor del proprietario.
 * I salvataggi non dipendono mai dalla consegna delle email.
 */
function notifAdminRecipientsTest_(){
 const props=PropertiesService.getScriptProperties();
 const owner=String(props.getProperty('ADMIN_EMAIL')||'').trim().toLowerCase();
 const others=String(props.getProperty('ADMIN_EXTRA_EMAILS')||'').split(',').map(s=>s.trim().toLowerCase()).filter(Boolean);
 const all=[...new Set([owner,...others])];
 if(all.length!==2||all.some(x=>!adminEmailValidaMulti_(x)||!adminEmailConsentitaMulti_(props,x)))throw Error('Devono essere configurati esattamente i due amministratori autorizzati.');
 return all;
}
function notifOwnerEditorTest_(){
 const owner=String(PropertiesService.getScriptProperties().getProperty('ADMIN_EMAIL')||'').trim().toLowerCase(),active=String(Session.getActiveUser().getEmail()||'').trim().toLowerCase(),effective=String(Session.getEffectiveUser().getEmail()||'').trim().toLowerCase();
 if(!owner||active!==owner||effective!==owner)throw Error('Eseguire dall’editor del proprietario.');
 return archivioPonte_();
}
function configuraNotificheTest(){
 const book=notifOwnerEditorTest_();notifAdminRecipientsTest_();
 const lock=LockService.getScriptLock();if(!lock.tryLock(15000))throw Error('Archivio occupato.');
 try{
  Object.keys(NOTIF_TEST.headers).forEach(name=>{
   let sh=book.getSheetByName(name),headers=NOTIF_TEST.headers[name];
   if(!sh){sh=book.insertSheet(name);sh.getRange(1,1,1,headers.length).setValues([headers]).setFontWeight('bold').setBackground('#e4ede6');sh.setFrozenRows(1);}
   else notifRowsTest_(book,name,headers.length);
  });
  const conf=book.getSheetByName(NOTIF_TEST.config);
  if(!notifRowsTest_(book,NOTIF_TEST.config,2).some(r=>r[0]==='attive_dal'))conf.appendRow(['attive_dal',new Date()]);
  // Autorizzazione MailApp esplicita, senza invio di prova.
  MailApp.getRemainingDailyQuota();
  const triggers=ScriptApp.getProjectTriggers().filter(t=>t.getHandlerFunction()==='inviaNotificheProgrammateTest');
  if(!triggers.length)ScriptApp.newTrigger('inviaNotificheProgrammateTest').timeBased().everyMinutes(1).create();
  else triggers.slice(1).forEach(t=>ScriptApp.deleteTrigger(t));
  console.log('Notifiche TEST configurate. Nessun invio storico.');
  return {test:true,ok:true};
 }finally{lock.releaseLock();}
}
function notifDefaultPrefsTest_(){return {mode:'immediate',actors:NOTIF_TEST.actors.slice(),categories:NOTIF_TEST.categories.slice()};}
function notifValidatePrefsTest_(p){
 if(!p||Object.keys(p).sort().join(',')!=='actors,categories,mode'||!['immediate','daily','off'].includes(p.mode)||!Array.isArray(p.actors)||!Array.isArray(p.categories)||p.actors.some(x=>!NOTIF_TEST.actors.includes(x))||p.categories.some(x=>!NOTIF_TEST.categories.includes(x)))throw Error('Preferenze non valide.');
 return {mode:p.mode,actors:[...new Set(p.actors)],categories:[...new Set(p.categories)]};
}
function notifPrefsTest_(book,who,letture){
 const key=notifRecipientTest_('admin',who),rows=(letture||notifRowsTest_(book,NOTIF_TEST.prefs,3)).filter(r=>r[0]===key);
 return rows.length?notifValidatePrefsTest_(JSON.parse(String(rows[rows.length-1][1]))):notifDefaultPrefsTest_();
}
function notifSavePrefsTest_(book,who,p){
 const prefs=notifValidatePrefsTest_(p),lock=LockService.getScriptLock();if(!lock.tryLock(15000))throw Error('Archivio occupato.');
 try{book.getSheetByName(NOTIF_TEST.prefs).appendRow([notifRecipientTest_('admin',who),JSON.stringify(prefs),new Date()]);return prefs;}finally{lock.releaseLock();}
}
function notifAdminActionTest_(p,who){
 if(!notifAdminRecipientsTest_().includes(who))throw Error('Accesso non autorizzato.');
 const book=archivioPonte_();
 if(!p||typeof p.action!=='string')throw Error('Richiesta non valida.');
 if(p.action==='list'&&Object.keys(p).length===1)return Object.assign(notifListCoreTest_(book,'admin',who),{prefs:notifPrefsTest_(book,who)});
 if(p.action==='mark'&&Object.keys(p).sort().join(',')==='action,all,id')return Object.assign(notifMarkCoreTest_(book,'admin',who,p.id,p.all),{prefs:notifPrefsTest_(book,who)});
 if(p.action==='prefs'&&Object.keys(p).sort().join(',')==='action,prefs')return {test:true,prefs:notifSavePrefsTest_(book,who,p.prefs)};
 throw Error('Azione non valida.');
}
function notifMariannaActionTest_(p,who){
 if(!who||who!==String(PropertiesService.getScriptProperties().getProperty('PORTAL_USER_EMAIL')||'').trim().toLowerCase())throw Error('Accesso non autorizzato.');
 const book=archivioPonte_();
 if(p&&p.action==='list'&&Object.keys(p).length===1)return notifListCoreTest_(book,'marianna',who);
 if(p&&p.action==='mark'&&Object.keys(p).sort().join(',')==='action,all,id')return notifMarkCoreTest_(book,'marianna',who,p.id,p.all);
 throw Error('Azione non valida.');
}
function notifMailAllowedTest_(e,prefs,who){return e.actor!==who&&prefs.mode!=='off'&&prefs.actors.includes(e.actorRole)&&prefs.categories.includes(e.category);}
function inviaNotificheProgrammateTest(){
 // Contratto del trigger TEST invariato. La promozione PROD conserverà il proprio handler privato.
 const props=PropertiesService.getScriptProperties(),owner=String(props.getProperty('ADMIN_EMAIL')||'').trim().toLowerCase();
 if(!owner||String(Session.getEffectiveUser().getEmail()||'').trim().toLowerCase()!==owner)throw Error('Esecuzione non autorizzata.');
 return notifMaintenanceRunTest_(props,inviaNotificheCorpoTest_);
}
function inviaNotificheCorpoTest_(){
 const book=archivioPonte_(),recipients=notifAdminRecipientsTest_(),lock=LockService.getScriptLock();
 if(!lock.tryLock(1000))return;
 let batches=[];
 try{
  const log=book.getSheetByName(NOTIF_TEST.mail),rows=notifRowsTest_(book,NOTIF_TEST.mail,4),handled=new Set(rows.map(r=>String(r[0])+'|'+String(r[1]))),events=notifEventsTest_(book).slice().reverse();
  const now=new Date(),day=Utilities.formatDate(now,'Europe/Rome','yyyy-MM-dd'),hour=Number(Utilities.formatDate(now,'Europe/Rome','HH'));
  let quota=MailApp.getRemainingDailyQuota(),maxMessages=25;
  const prefsRows=notifRowsTest_(book,NOTIF_TEST.prefs,3),pending=[];
  const firstRow=log.getLastRow()+1;
  function claim(who,es){
   if(!es.length||quota<=0||maxMessages<=0)return;
   const start=firstRow+pending.length;
   es.forEach(e=>pending.push([who,e.key,'IN_CORSO',now]));
   batches.push({who,events:es,rows:es.map((_,i)=>start+i)});quota--;maxMessages--;
  }
  recipients.forEach(who=>{
   const prefs=notifPrefsTest_(book,who,prefsRows),unseen=events.filter(e=>e.actor!==who&&!handled.has(who+'|'+e.key));
   const skip=unseen.filter(e=>!notifMailAllowedTest_(e,prefs,who));
   skip.forEach(e=>pending.push([who,e.key,'ESCLUSA',now]));
   const selected=unseen.filter(e=>notifMailAllowedTest_(e,prefs,who));
   if(prefs.mode==='daily'){
    if(hour>=19&&!rows.some(r=>r[0]===who&&r[2]!=='ESCLUSA'&&notifTimeTest_(r[3])&&Utilities.formatDate(new Date(notifTimeTest_(r[3])),'Europe/Rome','yyyy-MM-dd')===day))claim(who,selected.slice(0,200));
   }else if(prefs.mode==='immediate')selected.forEach(e=>claim(who,[e]));
  });
  // Riserva tutti gli invii sotto lo stesso lock, prima di ogni email.
  // Se scrittura o flush falliscono, nessuna email viene inviata da questa esecuzione.
  if(pending.length){
   const last=firstRow+pending.length-1,capacity=log.getMaxRows();
   if(last>capacity)log.insertRowsAfter(capacity,last-capacity);
   log.getRange(firstRow,1,pending.length,4).setValues(pending);
   SpreadsheetApp.flush();
  }
 }finally{lock.releaseLock();}
 // Un evento è riservato prima dell'invio. Un errore ambiguo non genera ritentativi automatici.
 batches.forEach(b=>{
  let state='INVIATA';
  try{
   const first=b.events[0],subject=b.events.length===1?'[Marianna TEST] '+first.title:'[Marianna TEST] Riepilogo notifiche ('+b.events.length+')';
   const body=b.events.map(e=>Utilities.formatDate(new Date(e.time),'Europe/Rome','dd/MM/yyyy HH:mm')+'\n'+e.actorName+' · '+e.title+'\n'+e.description).join('\n\n')+'\n\nNotifica automatica del gestionale di prova. Nessuna operazione bancaria eseguita.';
   MailApp.sendEmail({to:b.who,subject,body,name:'Gestionale Marianna TEST'});
  }catch(e){state='DA_VERIFICARE';console.error('Invio notifica non confermato. Controllare Registro invii notifiche.');}
  try{
   const log=book.getSheetByName(NOTIF_TEST.mail),at=new Date();
   log.getRange(b.rows[0],3,b.rows.length,2).setValues(b.rows.map(()=>[state,at]));
  }catch(e){console.error('Esito notifica non registrato: controllare il registro.');}
 });
}

/** Ripristino protetto del trigger TEST dopo una sospensione.
 * Eseguire esclusivamente nell'editor del proprietario.
 * Nessun invio, nessuna modifica a fogli o preferenze in questa funzione.
 * Se vi sono arretrati inviabili o stati incerti, non creare il trigger.
 */
function ripristinaNotificheTest(){
 const book=notifOwnerEditorTest_(),recipients=notifAdminRecipientsTest_();
 const lock=LockService.getScriptLock();if(!lock.tryLock(15000))throw Error('Archivio occupato.');
 try{
  const logRows=notifRowsTest_(book,NOTIF_TEST.mail,4),prefsRows=notifRowsTest_(book,NOTIF_TEST.prefs,3);
  const handled=new Set(logRows.map(r=>String(r[0])+'|'+String(r[1])));
  const uncertain=logRows.filter(r=>!['INVIATA','ESCLUSA'].includes(String(r[2]))).length;
  const events=notifEventsTest_(book);
  let pending=0,excluded=0;
  recipients.forEach(who=>{
   const prefs=notifPrefsTest_(book,who,prefsRows);
   events.filter(e=>e.actor!==who&&!handled.has(who+'|'+e.key)).forEach(e=>{
    if(notifMailAllowedTest_(e,prefs,who))pending++;
    else excluded++;
   });
  });
  const triggers=ScriptApp.getProjectTriggers().filter(t=>t.getHandlerFunction()==='inviaNotificheProgrammateTest');
  const result={test:true,eventi:events.length,inviiRegistrati:logRows.length,arretratiInviabili:pending,esclusioniDaRegistrare:excluded,statiIncerti:uncertain,triggerPrima:triggers.length,triggerDopo:triggers.length,riattivato:false};
  const finish=status=>{result.esito=status;console.log(JSON.stringify(result));return result;};
  if(triggers.length!==0)return finish('TRIGGER_GIA_PRESENTE_VERIFICARE');
  if(uncertain||pending)return finish('BLOCCATO_ARRETRATI_O_STATI_INCERTI');
  if(MailApp.getRemainingDailyQuota()<=0)return finish('BLOCCATO_QUOTA');
  ScriptApp.newTrigger('inviaNotificheProgrammateTest').timeBased().everyMinutes(1).create();
  result.triggerDopo=ScriptApp.getProjectTriggers().filter(t=>t.getHandlerFunction()==='inviaNotificheProgrammateTest').length;
  result.riattivato=result.triggerDopo===1;
  return finish(result.riattivato?'RIATTIVATO':'VERIFICA_TRIGGER_NECESSARIA');
 }finally{lock.releaseLock();}
}
