/**
 * Report prestazioni - archivio TEST. Generazione privata, in memoria.
 * Installare solo in Marianna - ponte archivio TEST.
 * Nessun file pubblico, nessuna scrittura sul foglio, nessun invio automatico.
 */
function datiReportPrestazioniPonteTest_(p){
  const period=controlloDatePonte_(p);
  const person=String(p.person||'').trim().toLowerCase();
  const filter=String(p.filter||'all');
  if(!['sara','sonia'].includes(person)||
    !['all','approved','pending','paid','unpaid','rejected'].includes(filter))
    throw new Error('Selezione report non valida.');
  const days=(Date.parse(period.to)-Date.parse(period.from))/86400000;
  if(days>366)throw new Error('Seleziona al massimo un anno.');
  const book=archivioPonte_();
  function read(name,headers){
    const sh=book.getSheetByName(name);
    if(!sh)throw new Error('Scheda report assente: '+name);
    const head=sh.getRange(1,1,1,headers.length).getDisplayValues()[0];
    if(headers.some(function(x,i){return x!==null&&x!==head[i];}))
      throw new Error('Struttura report non conforme: '+name);
    const n=sh.getLastRow();
    return n>1?sh.getRange(2,1,n-1,headers.length).getValues():[];
  }
  const people=read('Persone',['ID persona','Nome',null,'Tariffa oraria (€)'])
    .filter(function(r){return String(r[0]).trim().toLowerCase()===person;});
  if(people.length!==1)throw new Error('Assistente non riconosciuta.');
  const name=String(people[0][1]||'').trim();
  if(!name)throw new Error('Nome assistente non configurato.');
  function money(v,emptyZero){
    if(v===''||v===null||v===undefined)return emptyZero?0:null;
    try{return denaroPonte_(v);}catch(e){return null;}
  }
  const rate=money(people[0][3],false);
  const rows=read('Prestazioni',[
    'ID prestazione','Data inserimento','Data servizio','ID persona','Persona',
    'Ora inizio','Ora fine','Ore','Attività','Mezzo','Costo biglietti (€)',
    'Forfait (€)','Compenso ore (€)','Totale (€)','Stato verifica',
    'Segnalazione duplicato','Fonte registrazione','ID utente approvatore',
    'Data approvazione','Note','ID saldo','Stato pagamento'
  ]);
  const paid=read('Pagamenti',[
    'ID pagamento','Data pagamento','Persona','Periodo dal','Periodo al',
    'Ore saldate','Totale liquidato (€)','Confermato da','Data conferma','Note','Fonte pagamento'
  ]);
  const confirmed=new Set(paid.filter(function(r){
    return String(r[9]).trim()==='CONFERMATO_TEST';
  }).map(function(r){return String(r[0]).trim();}));
  const details=read('Dettaglio saldi',['ID pagamento','ID prestazione','Compenso saldato (€)','Data associazione']);
  const detailById=Object.create(null);
  details.forEach(function(r){
    const id=String(r[1]||'').trim();
    if(!id)return;
    if(!detailById[id])detailById[id]=[];
    detailById[id].push(r);
  });
  const result=[],seen=new Set();
  rows.forEach(function(r){
    if(String(r[3]||'').trim().toLowerCase()!==person)return;
    const day=dataPonte_(r[2]),id=String(r[0]||'').trim();
    if(!id||day<period.from||day>period.to)return;
    if(seen.has(id))throw new Error('Prestazioni duplicate: verificare l’archivio.');
    seen.add(id);
    const state=String(r[14]||'In attesa').trim();
    const payment=String(r[21]||'').trim(),payId=String(r[20]||'').trim();
    const ds=detailById[id]||[];
    const isPaid=payment==='Saldato'&&payId&&confirmed.has(payId)&&
      ds.length===1&&String(ds[0][0]).trim()===payId&&money(ds[0][2],false)!==null;
    const anomalous=!isPaid&&(!!payId||ds.length>0||!!payment&&payment!=='Non saldato');
    if(filter==='approved'&&state!=='Approvato'||filter==='pending'&&!['In attesa','Da verificare'].includes(state)||
      filter==='paid'&&!isPaid||filter==='unpaid'&&(isPaid||anomalous)||
      filter==='rejected'&&state!=='Rifiutato')return;
    const clock=function(v){return v instanceof Date?Utilities.formatDate(v,'Europe/Rome','HH:mm'):String(v||'').trim();};
    const start=clock(r[5]),end=clock(r[6]);
    function mins(s){const m=/^([01]\d|2[0-3]):([0-5]\d)$/.exec(s);return m?+m[1]*60+ +m[2]:null;}
    const a=mins(start),b=mins(end),minutes=a!==null&&b!==null&&b>a?b-a:null;
    const ticket=money(r[10],true),extra=money(r[11],true);
    let work=null,refunds=ticket,total=null,workCents=null,forfaitCents=null;
    if(isPaid){
      total=money(ds[0][2],false);
      // Conserva il totale storico; il compenso include il forfait già contabilizzato.
      work=total!==null&&ticket!==null&&total>=ticket?total-ticket:null;
      const historicalWork=money(r[12],false);
      if(historicalWork!==null&&extra!==null&&ticket!==null&&historicalWork+extra+ticket===total){workCents=historicalWork;forfaitCents=extra;}
    }else{
      try{const a=calcolaCompensoPrestazionePonteTest_(r,minutes,rate);
        work=a.workCents+a.forfaitCents;refunds=a.refundCents;total=a.totalCents;workCents=a.workCents;forfaitCents=a.forfaitCents;
      }catch(e){work=null;total=null;}
    }
    result.push({date:day,start:start,end:end,minutes:minutes,
      activity:(String(r[8]||'')+(String(r[9]||'')?' · '+String(r[9]):'')).slice(0,250),state:state,
      payment:isPaid?'Saldato':anomalous?'Da verificare':'Non saldato',
      work:work,refunds:refunds,total:total,paid:!!isPaid,workCents:workCents,forfaitCents:forfaitCents,
      accompaniment:String(r[8]||'').trim()==='Accompagnamento'});
  });
  result.sort(function(a,b){return a.date.localeCompare(b.date)||a.start.localeCompare(b.start);});
  if(result.length>500)throw new Error('Troppe prestazioni: riduci il periodo.');
  const totals={minutes:0,paid:0,approvedDue:0,unquantified:0};
  result.forEach(function(r){
    if(r.minutes!==null)totals.minutes+=r.minutes;
    if(r.paid)totals.paid+=r.total;
    else if(r.state==='Approvato'&&r.payment==='Non saldato'&&r.total!==null)totals.approvedDue+=r.total;
    else if(r.state==='Approvato')totals.unquantified++;
  });
  return {person:person,name:name,from:period.from,to:period.to,filter:filter,rows:result,totals:totals};
}
function blobReportPrestazioniPonteTest_(report){
  const esc=function(v){return String(v==null?'':v).replace(/[&<>"']/g,function(x){
    return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x];});};
  const date=function(s){return String(s).split('-').reverse().join('/');};
  const euro=function(c){return c===null?'n.d.':(c/100).toFixed(2).replace('.',',')+' €';};
  const hours=function(m){return m===null?'n.d.':Math.floor(m/60)+' h '+String(m%60).padStart(2,'0')+' min';};
  const labels={all:'Tutte',approved:'Approvate',pending:'In attesa o da verificare',paid:'Saldate',unpaid:'Non saldate',rejected:'Rifiutate'};
  const rows=report.rows.map(function(r){
    return '<tr>'+[date(r.date),r.start+' - '+r.end,hours(r.minutes),r.activity,r.state,r.payment,euro(r.work),euro(r.refunds),euro(r.total)].map(function(v){return '<td>'+esc(v)+'</td>';}).join('')+'</tr>';
  }).join('');
  const html='<!doctype html><html lang="it"><head><meta charset="UTF-8"><style>'+
    '@page{size:A4 landscape;margin:12mm}body{font-family:Arial,sans-serif;font-size:10px;color:#24352d}'+
    'h1{font-size:23px;margin:8px 0;color:#315d45}h2{font-size:15px;margin:8px 0}'+
    'p{margin:6px 0;line-height:1.4}table{width:100%;border-collapse:collapse;table-layout:fixed;margin:14px 0}'+
    'thead{display:table-header-group}tr{page-break-inside:avoid}th,td{border:1px solid #d5dfd8;padding:5px;text-align:left;overflow-wrap:break-word;vertical-align:top}'+
    'th{background:#e8f1ea;font-weight:bold}.test{color:#8e1f2f;font-weight:bold}.note{font-size:9px;color:#505a55}</style></head><body>'+
    '<p class="test">AMBIENTE DI PROVA - DATI FITTIZI</p><h1>Riepilogo delle prestazioni</h1><h2>'+esc(report.name)+'</h2>'+
    '<p>Periodo: '+esc(date(report.from))+' - '+esc(date(report.to))+' | Selezione: '+esc(labels[report.filter])+'</p>'+
    '<table><thead><tr><th style="width:10%">Data</th><th style="width:13%">Orari</th><th style="width:10%">Durata</th><th style="width:17%">Attività</th><th style="width:12%">Verifica</th><th style="width:11%">Pagamento</th><th style="width:9%">Compenso</th><th style="width:9%">Rimborsi</th><th style="width:9%">Totale</th></tr></thead><tbody>'+
    (rows||'<tr><td colspan="9">Nessuna prestazione nel periodo selezionato.</td></tr>')+'</tbody></table>'+
    '<h2>Totali della selezione</h2><p>Prestazioni: '+report.rows.length+' | Ore rilevate: '+esc(hours(report.totals.minutes))+'</p>'+
    '<p>Compensi e rimborsi già saldati: <b>'+esc(euro(report.totals.paid))+'</b> | Approvati ancora da saldare (stima): <b>'+esc(euro(report.totals.approvedDue))+'</b></p>'+
    (report.totals.unquantified?'<p>Prestazioni approvate con importo o pagamento da verificare: '+report.totals.unquantified+'</p>':'')+
    '<p class="note">I servizi non saldati sono stime alla tariffa oraria attuale; gli accompagnamenti comprendono il forfait registrato e il rimborso, non le ore; le prestazioni non approvate non rientrano nei totali da saldare. n.d. = dato non disponibile. Il documento non è una ricevuta di pagamento.</p>'+
    '</body></html>';
  const filename='Prestazioni_'+(report.person==='sara'?'Sara':'Sonia')+'_'+report.from+'_'+report.to+'_TEST.pdf';
  return HtmlService.createHtmlOutput(html).getAs('application/pdf').setName(filename);
}

/** Testo derivato dalla stessa selezione del PDF, senza note o dati di altre assistenti. */
function testoReportPrestazioniPonteTest_(report){
 const euro=c=>Number.isSafeInteger(c)&&c>=0?(c/100).toFixed(2).replace('.',',')+' €':'n.d.';
 const date=s=>String(s).split('-').reverse().join('/');
 const hours=m=>m===null?'n.d.':Math.floor(m/60)+' h '+(m%60)+' min';
 const labels={all:'Tutte',approved:'Approvate',pending:'In attesa o da verificare',paid:'Saldate',unpaid:'Non saldate',rejected:'Rifiutate'};
 const lines=['AMBIENTE DI PROVA – DATI FITTIZI','Ciao '+report.name+',','Riepilogo prestazioni dal '+date(report.from)+' al '+date(report.to)+'.','Selezione: '+labels[report.filter],''];
 const sum={work:0,forfait:0,refund:0,unknown:0,paid:0,due:0,service:0,accomp:0,unquantified:0,pending:0};
 report.rows.forEach(r=>{
  const valid=Number.isSafeInteger(r.workCents)&&Number.isSafeInteger(r.forfaitCents)&&Number.isSafeInteger(r.refunds)&&r.workCents+r.forfaitCents+r.refunds===r.total;
  const eligible=r.paid||r.state==='Approvato'&&r.payment==='Non saldato'&&r.total!==null;
  if(eligible){
   if(r.minutes!==null)sum[r.accompaniment?'accomp':'service']+=r.minutes;
   if(valid){sum.work+=r.workCents;sum.forfait+=r.forfaitCents;sum.refund+=r.refunds;}else sum.unknown+=r.total;
   if(r.paid)sum.paid+=r.total;else sum.due+=r.total;
  }else if(r.state==='Approvato')sum.unquantified++;
  else if(['In attesa','Da verificare'].includes(r.state))sum.pending++;
  const detail=valid?(r.accompaniment?'Forfait '+euro(r.forfaitCents)+(r.workCents?' + compenso storico '+euro(r.workCents):''):'Compenso ore '+euro(r.workCents))+(r.accompaniment||r.refunds?' + rimborso '+euro(r.refunds):''):'Dettaglio economico da verificare';
  lines.push(date(r.date)+' '+r.start+'–'+r.end+' | '+r.activity+' | '+(r.accompaniment?'Durata informativa ':'Durata ')+hours(r.minutes)+' | '+detail+' | Totale '+euro(r.total)+' | '+r.state+', '+r.payment+(r.paid?'':r.state==='Approvato'&&r.payment==='Non saldato'?' (stima)':' (non liquidabile al momento)'));
 });
 if(!report.rows.length)lines.push('Nessuna prestazione nel periodo selezionato.');
 lines.push('','Riepilogo economico (solo saldate e approvate da saldare)','Ore retribuite: '+hours(sum.service),'Durata informativa accompagnamenti: '+hours(sum.accomp),'Compensi orari: '+euro(sum.work),'Forfait: '+euro(sum.forfait),'Rimborsi: '+euro(sum.refund));
 if(sum.unknown)lines.push('Importi senza dettaglio riconciliato: '+euro(sum.unknown));
 lines.push('Totale: '+euro(sum.paid+sum.due),'Già saldato: '+euro(sum.paid),'Da saldare (stima): '+euro(sum.due));
 if(sum.unquantified)lines.push('Prestazioni approvate da verificare: '+sum.unquantified);
 if(sum.pending)lines.push('Prestazioni in attesa o da verificare escluse dal totale: '+sum.pending);
 lines.push('','Grazie!','Report di prova, non è una ricevuta di pagamento.');
 return {subject:'Riepilogo prestazioni TEST – '+report.name+' – '+date(report.from)+' - '+date(report.to),body:lines.join('\n')};
}

function generaReportPrestazioniPonteTest_(p){
  const report=datiReportPrestazioniPonteTest_(p),blob=blobReportPrestazioniPonteTest_(report);
  const bytes=blob.getBytes();
  if(bytes.length<5||String.fromCharCode.apply(null,bytes.slice(0,5))!=='%PDF-')
    throw new Error('Conversione PDF non riuscita.');
  if(bytes.length>8000000)throw new Error('PDF troppo grande: riduci il periodo.');
  return {test:true,person:report.person,filename:blob.getName(),count:report.rows.length,
    mimeType:'application/pdf',base64:Utilities.base64Encode(bytes),message:testoReportPrestazioniPonteTest_(report)};
}
/** Verifica generazione separata per entrambe le assistenti, senza salvare o spedire documenti. */
function diagnosticaReportPrestazioniTest(){
  const today=Utilities.formatDate(new Date(),'Europe/Rome','yyyy-MM-dd');
  const from=today.slice(0,7)+'-01';
  ['sara','sonia'].forEach(function(person){
    const result=generaReportPrestazioniPonteTest_({person:person,from:from,to:today,filter:'all'});
    if(result.person!==person||!result.base64||!result.filename.endsWith('.pdf'))
      throw new Error('Report non valido.');
  });
  console.log('TEST OK: PDF separati di Sara e Sonia generati. Nessun dato modificato o inviato.');
}
