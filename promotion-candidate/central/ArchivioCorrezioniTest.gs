/**
 * Correzioni economiche: adattatore archivio operativo. Solo ponte privato autenticato.
 * Richiede servizio avanzato Sheets e configurazione esplicita, disabilitato di default.
 * Nessun deployment o attivazione automatica.
 */
function correzioniHeadersTest_(){
  return ['ID richiesta','Tipo','ID movimento','Operazione','Data e ora ISO','Amministratore','Motivo','Prima JSON','Dopo JSON','Impronta richiesta'];
}
function correzioniSheetTest_(book,name,headers){
  const sh=book.getSheetByName(name);
  if(!sh||sh.getLastColumn()!==headers.length||sh.getRange(1,1,1,headers.length).getDisplayValues()[0].some((v,i)=>v!==headers[i]))
    throw Error('Schema correzioni non conforme.');
  return sh;
}
function correzioniJournalTest_(book,required){
  const sh=book.getSheetByName('Storico correzioni');
  if(!sh&&!required)return [];
  const checked=correzioniSheetTest_(book,'Storico correzioni',correzioniHeadersTest_());
  const n=checked.getLastRow();
  if(n>30001)throw Error('Registro correzioni troppo grande.');
  return n>1?checked.getRange(2,1,n-1,10).getValues().filter(r=>String(r[0]).trim()):[];
}
function correzioneBloccaIdTest_(book,kind,id){
  // Sempre attivo anche se si disabilita la funzione, dopo un eventuale annullamento.
  if(correzioniJournalTest_(book,false).some(r=>r[1]===kind&&String(r[2])===String(id)&&r[3]==='ANNULLA'))
    throw Error('Identificativo di movimento annullato: non riutilizzabile.');
}
function correzioniContestoTest_(identity){
  const props=PropertiesService.getScriptProperties();
  if(!adminEmailConsentitaMulti_(props,identity)||props.getProperty('CORRECTIONS_ENABLED_PROD')!=='true'||
     props.getProperty('ENVIRONMENT')!=='PROD')throw Error('Correzioni operative non abilitate.');
  // archivioPonte_ verifica anche ambiente, ID operativo e separazione da DEV.
  const book=archivioPonte_();
  const expected=String(props.getProperty('PROD_ARCHIVE_ID')||'');
  if(!expected||book.getId()!==expected||book.getName()!=='Marianna – archivio operativo')
    throw Error('Archivio operativo non autorizzato.');
  return book;
}
function correzioneDigestTest_(data){
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,JSON.stringify(data),Utilities.Charset.UTF_8)
    .map(x=>('0'+(x&255).toString(16)).slice(-2)).join('');
}
function correzioneRigaTest_(book,kind,id){
  const rules=regoleCorrezioniEconomicheTest_();
  if(!Object.prototype.hasOwnProperty.call(rules,kind)||typeof id!=='string'||!id.trim()||id.length>180)throw Error('Movimento non valido.');
  const rule=rules[kind],sh=correzioniSheetTest_(book,rule.sheet,rule.headers);
  const n=sh.getLastRow();
  if(n>30001)throw Error('Archivio troppo grande.');
  const rows=n>1?sh.getRange(2,1,n-1,rule.headers.length).getValues():[];
  const hits=[];rows.forEach((r,i)=>{if(String(r[0])===id)hits.push(i);});
  if(hits.length!==1)throw Error('Movimento assente o duplicato.');
  const index=hits[0],range=sh.getRange(index+2,1,1,rule.headers.length);
  if(range.getFormulas()[0].some(Boolean))throw Error('Riga con formule: correzione bloccata.');
  const values=rows[index].map((v,i)=>v instanceof Date?(i===(kind==='spesa'?2:1)?dataPonte_(v):v.toISOString()):v);
  values[0]=String(values[0]);
  const dateIndex=kind==='spesa'?2:1;
  values[dateIndex]=dataPonte_(values[dateIndex]);
  // Un periodo storico convertito in data da Sheets resta leggibile e invariato se non corretto.
  if(kind==='entrata'&&rows[index][4] instanceof Date)values[4]=range.getDisplayValues()[0][4];
  return {sh,index:index+1,values,rows,revision:correzioneDigestTest_(rows[index])};
}
function correzioniLeggiTest_(identity,kind,id){
  const book=correzioniContestoTest_(identity);
  const lock=LockService.getScriptLock();if(!lock.tryLock(15000))throw Error('Archivio occupato.');
  try{
    const j=correzioniJournalTest_(book,true).filter(r=>r[1]===kind&&String(r[2])===id);
    const history=j.map(r=>({requestId:String(r[0]),operation:String(r[3]),at:String(r[4]),actor:String(r[5]),reason:String(r[6]),before:JSON.parse(r[7]),after:JSON.parse(r[8])}));
    if(j.some(r=>r[3]==='ANNULLA'))return {test:true,kind,id,cancelled:true,history};
    const row=correzioneRigaTest_(book,kind,id);
    return {test:true,kind,id,revision:row.revision,values:row.values,history,
      categories:kind==='spesa'?elencoCategorieSpesePonteTest_().categories:[]};
  }finally{lock.releaseLock();}
}
function correzioniStoricoTest_(identity,from,to){
  const book=correzioniContestoTest_(identity);controlloDatePonte_({from,to});
  if((Date.parse(to)-Date.parse(from))/86400000>366)throw Error('Periodo troppo lungo.');
  const rows=correzioniJournalTest_(book,true).filter(r=>{
    const d=Utilities.formatDate(new Date(String(r[4])),'Europe/Rome','yyyy-MM-dd');
    return d>=from&&d<=to;
  });
  if(rows.length>1000)throw Error('Riduci il periodo.');
  return {test:true,entries:rows.reverse().map(r=>({kind:String(r[1]),id:String(r[2]),operation:String(r[3]),at:String(r[4]),actor:String(r[5]),reason:String(r[6]),before:JSON.parse(r[7]),after:JSON.parse(r[8])}))};
}
function correzioneCellTest_(v){
  if(typeof v==='number'&&Number.isFinite(v))return {userEnteredValue:{numberValue:v}};
  return {userEnteredValue:{stringValue:String(v==null?'':v)}};
}
function correzioneAppendTest_(sh,rows){
  return {appendCells:{sheetId:sh.getSheetId(),rows:rows.map(r=>({values:r.map(correzioneCellTest_)})),fields:'userEnteredValue'}};
}
function correzioneBatchTest_(row,plan,journal,marks,audit,entry){
  const requests=[];
  if(plan.after===null){
    // Rimuove i soli valori della riga, senza spostare righe o formati.
    requests.push({updateCells:{range:{sheetId:row.sh.getSheetId(),startRowIndex:row.index,endRowIndex:row.index+1,startColumnIndex:0,endColumnIndex:row.values.length},rows:[{values:row.values.map(()=>({}))}],fields:'userEnteredValue'}});
  }else{
    // Non riscrivere i campi immutati: preserva tipi, formati e valori originali.
    plan.editable.filter(i=>JSON.stringify(plan.before[i])!==JSON.stringify(plan.after[i])).forEach(i=>{
      requests.push({updateCells:{start:{sheetId:row.sh.getSheetId(),rowIndex:row.index,columnIndex:i},rows:[{values:[correzioneCellTest_(plan.after[i])]}],fields:'userEnteredValue'}});
    });
  }
  requests.push(correzioneAppendTest_(journal,[entry]));
  requests.push(correzioneAppendTest_(marks,chiaviVerificaCorrezioneTest_(plan).map(k=>[k,'correzione:'+entry[0],'NO',entry[4],entry[5]])));
  requests.push(correzioneAppendTest_(audit,[[entry[4],'CORREZIONE_ECONOMICA_TEST',entry[5],'amministratore',plan.id,plan.kind+' · '+plan.operation]]));
  return requests;
}
function correzioniSalvaTest_(identity,kind,id,revision,requestId,operation,json,reason){
  const book=correzioniContestoTest_(identity);
  if(!/^corr-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId)||
     !/^[0-9a-f]{64}$/.test(revision)||!['MODIFICA','ANNULLA'].includes(operation)||typeof json!=='string'||json.length>1500)throw Error('Richiesta non valida.');
  const edit=JSON.parse(json),digest=correzioneDigestTest_([identity,kind,id,revision,requestId,operation,edit,reason]);
  const lock=LockService.getScriptLock();if(!lock.tryLock(20000))throw Error('Archivio occupato.');
  try{
    const journal=correzioniSheetTest_(book,'Storico correzioni',correzioniHeadersTest_());
    const all=correzioniJournalTest_(book,true),same=all.filter(r=>r[0]===requestId);
    if(same.length){
      if(same.length!==1||same[0][9]!==digest)throw Error('Richiesta già utilizzata.');
      return {test:true,id,operation,duplicate:true};
    }
    correzioneBloccaIdTest_(book,kind,id);
    const row=correzioneRigaTest_(book,kind,id);
    if(row.revision!==revision)throw Error('Movimento cambiato: ricarica.');
    const plan=preparaCorrezioneEconomicaTest_(kind,row.values,edit,{today:Utilities.formatDate(new Date(),'Europe/Rome','yyyy-MM-dd'),reason,cancel:operation==='ANNULLA',categories:kind==='spesa'&&operation==='MODIFICA'?elencoCategorieSpesePonteTest_().categories.map(c=>c.name):[]});
    if(plan.after&&['trasferimento','esterno'].includes(kind)){
      const idx=plan.editable;
      const normalize=(r,i)=>i===1?dataPonte_(r[i]):String(r[i]??'').trim().toLowerCase();
      if(row.rows.some(r=>String(r[0]).trim()&&String(r[0])!==id&&idx.every(i=>normalize(r,i)===normalize(plan.after,i))))throw Error('Movimento identico già registrato.');
      if(kind==='esterno'&&plan.after[6]==='Rimborso spesa anticipata'&&row.rows.some(r=>String(r[0]).trim()&&String(r[0])!==id&&r[6]===plan.after[6]&&[4,7,8].every(i=>normalize(r,i)===normalize(plan.after,i))))throw Error('Rimborso simile già presente.');
    }
    const marks=correzioniSheetTest_(book,'Verifiche movimenti',['Chiave movimento','Impronta movimento','Verificato','Data verifica','Verificato da']);
    const audit=book.getSheetByName('Audit');
    if(!audit||audit.getLastColumn()!==6||audit.getRange(1,1,1,5).getDisplayValues()[0].filter((v,i)=>i!==3).join('|')!=='Data e ora|Operazione|Identità verificata|ID oggetto')throw Error('Schema Audit non valido.');
    const entry=[requestId,kind,id,operation,new Date().toISOString(),identity,plan.reason,JSON.stringify(plan.before),JSON.stringify(plan.after),digest];
    if(typeof Sheets==='undefined'||!Sheets.Spreadsheets)throw Error('Servizio Sheets avanzato non configurato.');
    SpreadsheetApp.flush();
    Sheets.Spreadsheets.batchUpdate({requests:correzioneBatchTest_(row,plan,journal,marks,audit,entry)},book.getId());
    return {test:true,id,operation,duplicate:false};
  }finally{lock.releaseLock();}
}

/** Una correzione della data, dell'importo o della fonte non prova l'ordine bancario. */
function correzioniStampIncertoTest_(book){
  const events={spesa:'REGISTRA_SPESA_TEST',entrata:'REGISTRA_ENTRATA_TEST',trasferimento:'TRASFERIMENTO_LIQUIDITA_TEST',esterno:'MOVIMENTO_ESTERNO_TEST'};
  const keys=new Set();
  correzioniJournalTest_(book,false).forEach(r=>{
    if(r[3]!=='MODIFICA'||!Object.prototype.hasOwnProperty.call(events,r[1]))return;
    const before=JSON.parse(r[7]),after=JSON.parse(r[8]);
    const indices={spesa:[2,5,8],entrata:[1,3,7],trasferimento:[1,2,3,4],esterno:[1,2,3,7]}[r[1]];
    if(!Array.isArray(before)||!Array.isArray(after)||indices.some(i=>before[i]!==after[i]))keys.add(events[r[1]]+'|'+String(r[2]));
  });
  return keys;
}
