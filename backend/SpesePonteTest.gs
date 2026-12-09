/**
 * Marianna — registrazione spese nel SOLO archivio TEST.
 * Installare esclusivamente in “Marianna – ponte archivio TEST”.
 * Dipende da archivioPonte_(), dataPonte_(), controlloDatePonte_()
 * di Codice.gs. Le registrazioni sono DISABILITATE per impostazione
 * predefinita: richiedono EXPENSES_ENABLED_TEST=true.
 * Nessun saldo rilevato viene modificato automaticamente.
 */
function elencoCategorieSpesePonteTest_(){
  const book=archivioPonte_();
  const sheet=book.getSheetByName('Categorie spese');
  if(!sheet)throw new Error('Categorie spese non disponibili.');
  const header=sheet.getRange(1,1,1,5).getDisplayValues()[0];
  if(header[0]!=='ID categoria'||header[1]!=='Nome categoria')
    throw new Error('Schema categorie non riconosciuto.');
  const rows=sheet.getLastRow()>1?
    sheet.getRange(2,1,sheet.getLastRow()-1,5).getValues():[];
  const items=rows.filter(function(r){
    return String(r[2]||'').trim().toLowerCase()==='sì';
  }).map(function(r){
    return {id:String(r[0]||'').trim(),name:String(r[1]||'').trim(),
      order:Number(r[3]||9999)};
  }).filter(function(r){return r.id&&r.name;});
  if(new Set(items.map(function(x){return x.id;})).size!==items.length)
    throw new Error('Categorie duplicate: occorre una verifica.');
  items.sort(function(a,b){return a.order-b.order||a.name.localeCompare(b.name);});
  return {categories:items,test:true,canRegister:
    PropertiesService.getScriptProperties().getProperty('EXPENSES_ENABLED_TEST')==='true'};
}
function registraSpesaPonteTest_(p,email,role){
  if(PropertiesService.getScriptProperties().getProperty('EXPENSES_ENABLED_TEST')!=='true')
    throw new Error('Registrazione spese non abilitata.');
  const expected=['amountCents','categoryId','date','description','notes','requestId','source'];
  if(!p||typeof p!=='object'||Array.isArray(p)||
     Object.keys(p).sort().join(',')!==expected.join(','))
    throw new Error('Parametri spesa non validi.');
  const id=String(p.requestId||'').trim();
  const categoryId=String(p.categoryId||'').trim();
  const date=String(p.date||'');
  const description=String(p.description||'').trim();
  const notes=String(p.notes||'').trim();
  const source=String(p.source||'');
  const cents=p.amountCents;
  if(!/^mexp-[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(id)||
     !categoryId||categoryId.length>100||
     description.length<1||description.length>180||notes.length>400||
     !['Postepay','Contanti'].includes(source)||
     !Number.isSafeInteger(cents)||cents<=0||cents>100000000)
    throw new Error('Dati spesa non validi.');
  controlloDatePonte_({from:date,to:date});
  // Evita registrazioni accidentalmente nel futuro.
  const today=Utilities.formatDate(new Date(),'Europe/Rome','yyyy-MM-dd');
  if(date>today)throw new Error('Data della spesa futura non consentita.');
  if(/[\u0000-\u001f]/.test(description+notes))
    throw new Error('Testo spesa non valido.');
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(20000))throw new Error('Archivio occupato.');
  try{
    const book=archivioPonte_();
    correzioneBloccaIdTest_(book,'spesa',id);
    const sheet=book.getSheetByName('Spese');
    const audit=book.getSheetByName('Audit');
    if(!sheet||!audit)throw new Error('Schede spesa mancanti.');
    const header=sheet.getRange(1,1,1,9).getDisplayValues()[0];
    const expectedHeaders={0:'ID spesa',2:'Data spesa',3:'Categoria',
      4:'Descrizione',5:'Importo (€)',8:'Fonte pagamento'};
    Object.keys(expectedHeaders).forEach(function(col){
      if(header[Number(col)]!==expectedHeaders[col])
        throw new Error('Schema Spese cambiato.');
    });
    const ha=audit.getRange(1,1,1,6).getDisplayValues()[0];
    if(ha[0]!=='Data e ora'||ha[1]!=='Operazione'||
       ha[2]!=='Identità verificata'||ha[4]!=='ID oggetto')
      throw new Error('Schema Audit cambiato.');
    const names=elencoCategorieSpesePonteTest_().categories
      .filter(function(x){return x.id===categoryId;});
    if(names.length!==1)throw new Error('Categoria non attiva.');
    const category=names[0].name;
    const existing=sheet.getLastRow()>1?
      sheet.getRange(2,1,sheet.getLastRow()-1,9).getValues():[];
    const same=existing.filter(function(r){return String(r[0])===id;});
    if(same.length>0){
      if(same.length!==1)throw new Error('Identificativo duplicato.');
      const r=same[0];
      const recorded=Number(r[5]);
      if(dataPonte_(r[2])!==date||String(r[3])!==category||
         String(r[4])!==description||Math.round(recorded*100)!==cents||
         String(r[6]||'').toLowerCase()!==String(email).toLowerCase()||
         String(r[7]||'')!==notes||String(r[8])!==source)
        throw new Error('Identificativo già utilizzato per una spesa diversa.');
      return {id:id,duplicate:true,totalCents:cents,source:source,test:true};
    }
    const now=new Date();
    sheet.appendRow([id,now,date,category,description,cents/100,email,notes,source]);
    SpreadsheetApp.flush();
    audit.appendRow([now,'REGISTRA_SPESA_TEST',email,role,id,
      category+' · '+description+' · '+(cents/100).toFixed(2)+' euro · '+source]);
    return {id:id,duplicate:false,totalCents:cents,source:source,test:true};
  }finally{lock.releaseLock();}
}
