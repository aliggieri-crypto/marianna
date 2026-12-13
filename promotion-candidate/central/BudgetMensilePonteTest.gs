/**
 * Budget mensile di Marianna – SOLO archivio TEST.
 * Modulo di sola lettura da installare nel ponte archivio proprietario.
 *
 * Non legge né restituisce saldi Poste, contanti, trasferimenti o patrimonio.
 * Il risultato può essere usato dal portale personale SENZA rivelare risparmi.
 * Le uscite sono spese registrate + compensi effettivamente pagati.
 * Il budget personale usa le pensioni mensili configurate automaticamente.
 * Le pensioni previste non sono considerate ricevute; i dati contabili restano separati.
 */
/** DEV: lettura multischeda con valori effettivi e metadati data.
 * Non legge il patrimonio. Nessuna cache persistente, nessuna scrittura.
 */
function budgetLetturaMultiplaTest_(book){
  const specs={'Pensioni':7,'Entrate ricevute':7,'Spese':9,'Pagamenti':11};
  const ranges=Object.keys(specs).map(name=>"'"+name+"'!A1:"+String.fromCharCode(64+specs[name]));
  const result=Sheets.Spreadsheets.get(book.getId(),{
    ranges:ranges,
    fields:'properties(timeZone),sheets(properties(title),data(startRow,startColumn,rowData(values(effectiveValue,formattedValue,effectiveFormat(numberFormat(type))))))'
  });
  // Un fuso diverso richiede il vecchio percorso con oggetti Date di Apps Script.
  if(!result.properties||result.properties.timeZone!=='Europe/Rome')return null;
  const byName=new Map();
  (result.sheets||[]).forEach(sh=>{
    const name=sh.properties&&sh.properties.title;
    if(!Object.prototype.hasOwnProperty.call(specs,name)||byName.has(name))throw Error('Risposta lettura budget non conforme.');
    const grids=sh.data||[];
    if(grids.length!==1||(grids[0].startRow||0)!==0||(grids[0].startColumn||0)!==0)throw Error('Intervallo budget non conforme.');
    const raw=grids[0].rowData||[];
    const cells=(r,i)=>(r&&r.values&&r.values[i])||{};
    const header=Array.from({length:specs[name]},(_,i)=>String(cells(raw[0],i).formattedValue||''));
    const rows=raw.slice(1).map(r=>Array.from({length:specs[name]},(_,i)=>{
      const cell=cells(r,i),v=cell.effectiveValue||{};
      if(Object.prototype.hasOwnProperty.call(v,'numberValue')){
        const type=cell.effectiveFormat&&cell.effectiveFormat.numberFormat&&cell.effectiveFormat.numberFormat.type;
        if(['DATE','DATE_TIME','TIME'].includes(type)){
          const day=new Date(Date.UTC(1899,11,30)+Math.floor(v.numberValue)*86400000);
          if(!Number.isFinite(day.getTime()))throw Error('Valore data non valido.');
          return day.toISOString().slice(0,10);
        }
        return v.numberValue;
      }
      if(Object.prototype.hasOwnProperty.call(v,'stringValue'))return v.stringValue;
      if(Object.prototype.hasOwnProperty.call(v,'boolValue'))return v.boolValue;
      if(v.errorValue)return String(cell.formattedValue||'#ERROR!');
      return '';
    })).filter(r=>String(r[0]||'').trim()!=='');
    byName.set(name,{header,rows});
  });
  if(byName.size!==Object.keys(specs).length)throw Error('Schede budget mancanti nella risposta.');
  return byName;
}

/** Solo fase, durata, esito e classe tecnica; mai payload, importi, ID o identità. */
function budgetMisuraTest_(phase,fn){
  const start=Date.now();let status='ok';
  try{return fn();}catch(e){status=/DEADLINE_EXCEEDED/i.test(String(e&&e.message||e))?'deadline':'errore';throw e;}
  finally{console.log(JSON.stringify({diagnostica:'budget-dev',fase:phase,ms:Date.now()-start,esito:status}));}
}

function budgetMensilePonteTest_(input) {
  return budgetMisuraTest_('totale',()=>budgetMensileMotoreTest_(input));
}
function budgetMensileMotoreTest_(input) {
  const d=controlloDatePonte_(input);
  const fromMonth=d.from.slice(0,7),toMonth=d.to.slice(0,7);
  const count=(Number(toMonth.slice(0,4))-Number(fromMonth.slice(0,4)))*12+
    Number(toMonth.slice(5,7))-Number(fromMonth.slice(5,7))+1;
  if(count<1||count>36)throw new Error('Seleziona al massimo 36 mesi.');
  const book=budgetMisuraTest_('apertura_archivio',()=>archivioPonte_());
  const useBatch=PropertiesService.getScriptProperties().getProperty('BUDGET_BATCH_TEST')!=='false';
  const batch=useBatch?budgetMisuraTest_('lettura_multischeda',()=>budgetLetturaMultiplaTest_(book)):null;
  function read(name,headers){
    if(batch){
      const entry=batch.get(name);
      if(!entry||headers.some((expected,i)=>expected!==null&&entry.header[i]!==expected))
        throw new Error('Struttura budget non conforme: '+name);
      return entry.rows;
    }
    return budgetMisuraTest_('lettura_legacy',()=>readLegacy(name,headers));
  }
  function readLegacy(name,headers){
    const sh=book.getSheetByName(name);
    if(!sh)throw new Error('Scheda non disponibile: '+name);
    const head=sh.getRange(1,1,1,headers.length).getDisplayValues()[0];
    headers.forEach(function(expected,i){
      if(expected!==null&&head[i]!==expected)
        throw new Error('Struttura non conforme: '+name);
    });
    const last=sh.getLastRow();
    return last>1?sh.getRange(2,1,last-1,headers.length).getValues()
      .filter(function(r){return String(r[0]||'').trim()!=='';}):[];
  }
  // Usa lo stesso archivio Pensioni della pagina amministratore:
  // importi e variazioni rimangono previsioni, mai accrediti impliciti.
  const pensions=read('Pensioni',
    ['ID pensione','Tipologia','Importo mensile previsto (€)',
     'Decorrenza dal','Decorrenza al','Stato','Note']);
  const segments=pensions.map(function(r){
    const from=dataPonte_(r[3]),to=r[4]?dataPonte_(r[4]):'';
    const name=String(r[1]||'').trim();
    if(!/^\d{4}-\d{2}-01$/.test(from)||!name||to&&to<from)
      throw new Error('Dati pensione configurata non validi.');
    return {name:name,key:name.toLocaleLowerCase('it-IT'),
      from:from.slice(0,7),to:to?to.slice(0,7):'',
      cents:denaroPonte_(r[2])};
  });
  const income=read('Entrate ricevute',
    ['ID entrata','Data accredito','Tipologia','Importo ricevuto (€)',
     'Periodo di riferimento','Arretrati (€)','Note']);
  const expenses=read('Spese',
    ['ID spesa','Data registrazione','Data spesa','Categoria','Descrizione',
     'Importo (€)','Registrato da','Note','Fonte pagamento']);
  const payments=read('Pagamenti',
    ['ID pagamento','Data pagamento','Persona','Periodo dal','Periodo al',
     'Ore saldate','Totale liquidato (€)','Confermato da','Data conferma','Note','Fonte pagamento']);
  const external=budgetMisuraTest_('movimenti_esterni',()=>leggiMovimentiEsterniTest_(book,true));
  const reimbursements=external.filter(r=>r.reimbursement),adjustments=external.filter(r=>r.rettifica);
  return budgetMisuraTest_('calcolo',()=>{

  const today=Utilities.formatDate(new Date(),'Europe/Rome','yyyy-MM-dd');
  const months=[];
  let cursor=fromMonth;
  for(let i=0;i<count;i++){
    const start=cursor+'-01';
    const y=Number(cursor.slice(0,4)),m=Number(cursor.slice(5,7));
    const next=m===12?(y+1)+'-01':y+'-'+String(m+1).padStart(2,'0');
    const nextDate=next+'-01';
    const end=new Date(Date.UTC(Number(next.slice(0,4)),Number(next.slice(5,7))-1,0))
      .toISOString().slice(0,10);
    // Mese corrente: non includere spese future. Mese futuro: nessun budget.
    const cutoff=end<today?end:today;
    let pensionCents=0,expenseCents=0,paidCents=0,adjustmentPaidCents=0,adjustmentRecoveredCents=0;
    let pensionEntries=0;
    const plannedByName=Object.create(null);
    segments.forEach(function(s){
      if(s.from>cursor||s.to&&s.to<cursor)return;
      if(plannedByName[s.key]!==undefined)
        throw new Error('Periodi pensione sovrapposti: '+s.name);
      plannedByName[s.key]=s.cents;
    });
    const plannedCents=Object.keys(plannedByName).reduce(function(sum,key){
      return sum+plannedByName[key];
    },0);
    const incomeMismatch=[];
    if(start<=today){
      income.forEach(function(r){
        const date=dataPonte_(r[1]);
        if(date<start||date>cutoff)return;
        // Confronta gli accrediti alla tipologia di pensione già impostata.
        // Se la causale è diversa, richiede una verifica nell'admin.
        const type=String(r[2]||'').toLocaleLowerCase('it-IT').trim();
        const matches=Object.prototype.hasOwnProperty.call(plannedByName,type);
        if(!matches){
          if(/pension|assegno di invalidit/.test(type))
            incomeMismatch.push(String(r[2]||'Pensione non riconosciuta'));
          return;
        }
        const total=denaroPonte_(r[3]),arrears=denaroPonte_(r[5]);
        if(arrears>total)throw new Error('Arretrati superiori alla pensione ricevuta.');
        pensionCents+=total-arrears;
        pensionEntries++;
      });
      expenses.forEach(function(r){
        const date=dataPonte_(r[2]);
        if(date>=start&&date<=cutoff)expenseCents+=denaroPonte_(r[5]);
      });
      reimbursements.forEach(r=>{if(r.date>=start&&r.date<=cutoff)expenseCents+=r.cents;});
      adjustments.forEach(r=>{if(r.date>=start&&r.date<=cutoff){if(r.direction==='Uscita'){paidCents+=r.cents;adjustmentPaidCents+=r.cents;}else adjustmentRecoveredCents+=r.cents;}});
      payments.forEach(function(r){
        const date=dataPonte_(r[1]);
        if(date>=start&&date<=cutoff&&String(r[9]||'').trim()==='CONFERMATO_TEST')
          paidCents+=denaroPonte_(r[6]);
      });
    }
    const outCents=expenseCents+paidCents;
    const verified=pensionEntries>0&&pensionCents>0;
    const budget=calcolaBudgetPrevistoPonteTest_(plannedCents,outCents,start>today);
    months.push({
      month:cursor,from:start,to:end,asOf:cutoff>=start?cutoff:null,
      nextPensionDate:nextDate,
      pensionPlannedCents:plannedCents,
      budgetBasis:'planned',budgetBaseCents:budget.baseCents,
      budgetRemainingCents:budget.remainingCents,budgetOverCents:budget.overCents,
      budgetStatus:budget.status,
      pensionReceivedCents:pensionCents,pensionRegistered:verified,
      pensionEntries:pensionEntries,pensionIncomeToReview:incomeMismatch,
      pensionNeedsConfirmation:plannedCents>0&&!verified,
      expenseCents:expenseCents,paidCents:paidCents,
      ...(adjustmentPaidCents||adjustmentRecoveredCents?{adjustmentPaidCents,adjustmentRecoveredCents}:{}),
      outgoingCents:outCents,
      // Il disavanzo rispetto alla pensione NON dimostra un prelievo da Poste.
      deficitCents:verified?Math.max(0,outCents-pensionCents):null,
      remainingCents:verified?Math.max(0,pensionCents-outCents):null,
      overBudgetCents:verified?Math.max(0,outCents-pensionCents):null,
      status:start>today?'future':verified?(outCents>pensionCents?'over':'within'):
        'pension_not_recorded'
    });
    cursor=next;
  }
  return {
    test:true,from:d.from,to:d.to,asOf:today,months:months,
    // Nessun dato sul conto o sulla liquidità è presente nella risposta.
    note:'Le pensioni previste e i loro aumenti sono letti dalla configurazione '+
      'già esistente nell’admin, ma non equivalgono a incassi. Il budget personale '+
      'usa automaticamente le pensioni previste, le spese e i compensi pagati. '+
      'Gli accrediti effettivi e i relativi arretrati sono tenuti separati. '+
      'Non include compensi ancora da saldare o spese non registrate. '+
      'Un disavanzo non equivale a un prelievo effettivo dal conto.'
  };
  });
}

/** Calcolo puro del budget mensile previsto; nessun movimento contabile. */
function calcolaBudgetPrevistoPonteTest_(plannedCents,outCents,future) {
  if(future||plannedCents<=0)return {baseCents:null,remainingCents:null,overCents:null,
    status:future?'future':'pension_not_configured'};
  return {baseCents:plannedCents,remainingCents:Math.max(0,plannedCents-outCents),
    overCents:Math.max(0,outCents-plannedCents),
    status:outCents>plannedCents?'over':outCents===plannedCents?'exhausted':
      (plannedCents-outCents)<=plannedCents*0.2?'low':'within'};
}

/** Diagnostica temporanea: sola lettura, nessun importo o segreto nel log. */
function diagnosticaBudgetTest_() {
  try {
    const result = budgetMensilePonteTest_({from:'2026-12-01',to:'2026-12-31'});
    if (!result || result.test !== true || !Array.isArray(result.months) || result.months.length !== 1) {
      throw new Error('Risposta del motore budget non conforme.');
    }
    const cases=[[10000,2000,false,8000,0,'within'],[10000,8500,false,1500,0,'low'],
      [10000,10000,false,0,0,'exhausted'],[10000,12000,false,0,2000,'over'],
      [0,100,false,null,null,'pension_not_configured'],[10000,0,true,null,null,'future']];
    cases.forEach(function(a){
      const b=calcolaBudgetPrevistoPonteTest_(a[0],a[1],a[2]);
      if(b.remainingCents!==a[3]||b.overCents!==a[4]||b.status!==a[5])
        throw new Error('Test sintetico budget non superato.');
    });
    const month=result.months[0];
    if(month.budgetBasis!=='planned'||(month.budgetBaseCents!==null &&
      month.budgetRemainingCents!==Math.max(0,month.pensionPlannedCents-month.outgoingCents)))
      throw new Error('Budget automatico non coerente con le pensioni configurate.');
    console.log('TEST OK: budget automatico e casi limite verificati. Nessun dato modificato.');
  } catch (e) {
    console.error('ERRORE BUDGET: ' + String(e.message || e));
  }
}
