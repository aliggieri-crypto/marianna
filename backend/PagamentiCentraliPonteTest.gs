/**
 * Marianna — coordinamento unico dei pagamenti TEST.
 * Questo file si installa ESCLUSIVAMENTE nel progetto:
 *   Marianna – ponte archivio TEST.
 * Tutte le decisioni e i pagamenti devono transitare da questo progetto,
 * anche dal pannello amministratore, prima di abilitare i pagamenti.
 *
 * Impostazione di sicurezza: PAYMENTS_ENABLED_TEST deve essere "true".
 * Fino ad allora confermaPagamentoCentraleTest_ rifiuta tutto.
 *
 * NB: non utilizzare su archivi reali e non aggiungere al modulo pubblico.
 */
const CONTABILE_PONTE_TEST = Object.freeze({
  source: ['Postepay','Contanti'],
  payHeader: [
    'ID pagamento','Data pagamento','Persona','Periodo dal','Periodo al',
    'Ore saldate','Totale liquidato (€)','Confermato da','Data conferma','Note',
    'Fonte pagamento'
  ],
  detailHeader: ['ID pagamento','ID prestazione','Compenso saldato (€)','Data associazione'],
  maxCents: 100000000
});

/** Eseguire manualmente dall'editor sul progetto proprietario di TEST.
 * Prepara soltanto la colonna K nel foglio Pagamenti. Idempotente.
 */
function configuraPagamentiCentraliPonteTest_(){
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(15000))throw new Error('Configurazione occupata.');
  try{
    const book=archivioPonte_();
    const sheet=book.getSheetByName('Pagamenti');
    if(!sheet)throw new Error('Manca Pagamenti.');
    const current=sheet.getRange(1,1,1,11).getDisplayValues()[0];
    CONTABILE_PONTE_TEST.payHeader.forEach(function(expected,index){
      const value=String(current[index]||'').trim();
      if(index===10&&value==='')return;
      if(value!==expected)throw new Error('Intestazione inattesa in Pagamenti colonna '+(index+1));
    });
    if(!current[10]){
      sheet.getRange(1,11).setValue('Fonte pagamento');
      sheet.getRange(1,11).setFontWeight('bold');
    }
    const detail=book.getSheetByName('Dettaglio saldi');
    const audit=book.getSheetByName('Audit');
    if(!detail||!audit)throw new Error('Mancano i fogli di controllo.');
    const heads=detail.getRange(1,1,1,4).getDisplayValues()[0];
    CONTABILE_PONTE_TEST.detailHeader.forEach(function(h,i){
      if(heads[i]!==h)throw new Error('Struttura Dettaglio saldi inattesa.');
    });
    console.log('Colonna fonte pagamento verificata nell’archivio operativo.');
  }finally{lock.releaseLock();}
}

/**
 * Chiamata solo da doPost firmato, con identità già validata.
 * Richiesta:
 * {requestId,person,from,to,ids,expectedCents,source}
 */
function confermaPagamentoCentralePonteTest_(p,email,role){
  const properties=PropertiesService.getScriptProperties();
  if(properties.getProperty('PAYMENTS_ENABLED_TEST')!=='true')
    throw new Error('Pagamenti non abilitati.');
  const keys=['expectedCents','from','ids','paymentDate','person','requestId','source','to'];
  if(!p||Object.keys(p).sort().join(',')!==keys.join(','))
    throw new Error('Parametri non validi.');
  const person=String(p.person||'').trim().toLowerCase();
  const requestId=String(p.requestId||'').trim();
  const source=String(p.source||'');
  if(!['sara','sonia'].includes(person) ||
    !/^mpay-[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(requestId)||
    CONTABILE_PONTE_TEST.source.indexOf(source)<0)
    throw new Error('Pagamento non valido.');
  const period=controlloDatePonte_(p);
  const paymentDate=String(p.paymentDate||'');
  controlloDatePonte_({from:paymentDate,to:paymentDate});
  if(paymentDate<'2020-01-01'||paymentDate>Utilities.formatDate(new Date(),'Europe/Rome','yyyy-MM-dd'))throw Error('Data pagamento non valida.');
  const cents=Number(p.expectedCents);
  if(!Number.isSafeInteger(cents)||cents<=0||cents>CONTABILE_PONTE_TEST.maxCents)
    throw new Error('Importo non valido.');
  if(!Array.isArray(p.ids)||p.ids.length<1||p.ids.length>300 ||
    p.ids.some(function(x){return !/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(String(x));})||
    new Set(p.ids).size!==p.ids.length)
    throw new Error('Elenco turni non valido.');

  const lock=LockService.getScriptLock();
  if(!lock.tryLock(25000))throw new Error('Pagamento occupato.');
  try{
    const book=archivioPonte_();
    const pays=book.getSheetByName('Pagamenti');
    const detail=book.getSheetByName('Dettaglio saldi');
    const prest=book.getSheetByName('Prestazioni');
    const audit=book.getSheetByName('Audit');
    if(!pays||!detail||!prest||!audit)throw new Error('Archivio incompleto.');
    const payHeader=pays.getRange(1,1,1,11).getDisplayValues()[0];
    CONTABILE_PONTE_TEST.payHeader.forEach(function(h,i){
      if(payHeader[i]!==h)throw new Error('Configurare prima la fonte di pagamento.');
    });
    const detailsHeader=detail.getRange(1,1,1,4).getDisplayValues()[0];
    CONTABILE_PONTE_TEST.detailHeader.forEach(function(h,i){
      if(detailsHeader[i]!==h)throw new Error('Schema dettagli saldo cambiato.');
    });
    const head=prest.getRange(1,1,1,22).getDisplayValues()[0];
    if(head[0]!=='ID prestazione'||head[12]!=='Compenso ore (€)'||
       head[13]!=='Totale (€)'||head[14]!=='Stato verifica'||
       head[20]!=='ID saldo'||head[21]!=='Stato pagamento')
      throw new Error('Schema prestazioni cambiato.');

    const payRows=pays.getLastRow()>1?
      pays.getRange(2,1,pays.getLastRow()-1,11).getValues():[];
    const same=payRows.filter(function(row){return String(row[0])===requestId;});
    if(same.length){
      if(same.length!==1)throw new Error('ID pagamento duplicato.');
      const row=same[0];
      if(String(row[9])!=='CONFERMATO_TEST'||
        String(row[7]).toLowerCase()!==String(email).toLowerCase()||
        String(row[10])!==source||dataPonte_(row[1])!==paymentDate||denaroPonte_(row[6])!==cents||
        dataPonte_(row[3])!==period.from||dataPonte_(row[4])!==period.to||
        String(row[2]).trim().toLowerCase()!==person)
        throw new Error('Pagamento da verificare manualmente.');
      const alreadyDetails=detail.getLastRow()>1?
        detail.getRange(2,1,detail.getLastRow()-1,4).getValues()
          .filter(function(d){return String(d[0])===requestId;})
          .map(function(d){return String(d[1]);}):[];
      if(alreadyDetails.length!==p.ids.length ||
        alreadyDetails.some(function(key){return p.ids.indexOf(key)<0;}))
        throw new Error('Dettagli del pagamento non corrispondenti.');
      return {paymentId:requestId,duplicate:true,totalCents:cents,
        count:p.ids.length,source:source,paymentDate:paymentDate,test:true};
    }
    if(payRows.some(function(row){return String(row[9]||'').indexOf('IN_CORSO_TEST')===0;}))
      throw new Error('Un pagamento incompleto richiede riconciliazione.');
    const preview=anteprimaPagamentoPonteTest_({
      person:person,from:period.from,to:period.to
    });
    if(preview.excluded.some(function(x){
      return x.reason==='Stato pagamento da verificare'||x.reason.indexOf('Compenso da verificare:')===0;}))
      throw new Error('Stato contabile anomalo: richiede verifica.');
    // Marianna può registrare un singolo pagamento o più attività della stessa persona.
    // L'amministratore conserva il precedente vincolo di saldo dell'intera anteprima.
    // La selezione è ricavata esclusivamente dai dati ricalcolati sotto lock.
    if(role==='marianna'){
      const today=Utilities.formatDate(new Date(),'Europe/Rome','yyyy-MM-dd');
      if(period.to>today||preview.canConfirm!==true||preview.excluded.some(x=>
        !String(x.reason).startsWith('Non approvato')&&x.reason!=='Già saldato'))
        throw Error('Pagamento da verificare prima di procedere.');
      const selected=new Set(p.ids);
      const items=preview.items.filter(item=>selected.has(item.id));
      if(items.length!==p.ids.length||items.reduce((sum,item)=>sum+item.cents,0)!==cents)
        throw Error('Dati modificati: aggiornare l’anteprima.');
      preview.items=items;preview.totalCents=cents;
      preview.minutes=items.reduce((sum,item)=>sum+item.minutes,0);
    }else if(preview.items.length!==p.ids.length||
       preview.items.some(function(item){return p.ids.indexOf(item.id)<0;})||
       preview.totalCents!==cents)
      throw new Error('Dati modificati: aggiornare l’anteprima.');

    // Verifica ulteriore dopo il ricalcolo, ancora sotto lo stesso lock.
    const allDetails=detail.getLastRow()>1?
      detail.getRange(2,2,detail.getLastRow()-1,1).getValues():[];
    const used=new Set(allDetails.map(function(row){return String(row[0]);}));
    if(preview.items.some(function(item){return used.has(item.id);}))
      throw new Error('Almeno un turno è già stato liquidato.');

    const rows=prest.getLastRow()>1?
      prest.getRange(2,1,prest.getLastRow()-1,22).getValues():[];
    const indexes=new Map();
    rows.forEach(function(row,i){
      const key=String(row[0]||'');
      if(!indexes.has(key))indexes.set(key,[]);
      indexes.get(key).push(i+2);
    });
    preview.items.forEach(function(item){
      const found=indexes.get(item.id)||[];
      if(found.length!==1)throw new Error('Turno mancante o duplicato.');
      const row=rows[found[0]-2];
      if(dataPonte_(row[2])>paymentDate)throw Error('La data del pagamento precede una prestazione selezionata.');
      if(String(row[14])!=='Approvato'||String(row[20]||'').trim()||
        !['','Non saldato'].includes(String(row[21]||'')))
        throw new Error('Stato turno cambiato.');
    });

    const now=new Date();
    pays.appendRow([requestId,paymentDate,preview.name,period.from,period.to,
      Math.round(preview.minutes/60*100)/100,cents/100,email,now,
      'IN_CORSO_TEST',source]);
    SpreadsheetApp.flush();
    const start=detail.getLastRow()+1;
    detail.getRange(start,1,preview.items.length,4).setValues(
      preview.items.map(function(item){
        return [requestId,item.id,item.cents/100,now];
      })
    );
    SpreadsheetApp.flush();
    preview.items.forEach(function(item){
      const row=indexes.get(item.id)[0];
      const payCents=item.cents;
      const raw=rows[row-2];
      const startTime=timeInMinutesCentrale_(raw[5]);
      const endTime=timeInMinutesCentrale_(raw[6]);
      const rate=preview.rateCents;
      if(startTime===null||endTime===null||endTime<=startTime)
        throw new Error('Orario incongruente: riconciliazione necessaria.');
      const workCents=item.workCents;
      if(!Number.isSafeInteger(workCents)||workCents<0)throw new Error('Compenso orario non valido.');
      prest.getRange(row,13,1,2).setValues([[workCents/100,payCents/100]]);
      prest.getRange(row,21,1,2).setValues([[requestId,'Saldato']]);
    });
    SpreadsheetApp.flush();

    const indexed=payRows.length+2;
    if(String(pays.getRange(indexed,1).getValue())!==requestId)
      throw new Error('Posizione pagamento variata: riconciliazione necessaria.');
    audit.appendRow([now,'CONFERMA_PAGAMENTO_TEST',email,role,requestId,
      preview.name+' · '+preview.items.length+' turni · '+
      (cents/100).toFixed(2)+' euro · '+source+' · Pagato il '+paymentDate]);
    // Solo dopo lo storico e tutte le allocazioni il pagamento è definitivo.
    pays.getRange(indexed,10).setValue('CONFERMATO_TEST');
    return {paymentId:requestId,duplicate:false,count:preview.items.length,
      totalCents:cents,source:source,paymentDate:paymentDate,test:true};
  }finally{lock.releaseLock();}
}
function timeInMinutesCentrale_(value){
  const v=value instanceof Date?
    Utilities.formatDate(value,'Europe/Rome','HH:mm'):String(value||'').trim();
  const m=/^([01]\d|2[0-3]):([0-5]\d)$/.exec(v);
  return m?Number(m[1])*60+Number(m[2]):null;
}
