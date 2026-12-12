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
    return String(r[9]).trim()==='CONFERMATO_TEST'&&String(r[2]).trim().toLowerCase()===person;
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
    if(state==='Annullato'){
      if(payId||ds.length||!['','Non saldato'].includes(payment))throw Error('Prestazione annullata con saldo da riconciliare.');
      return; // Rimane nel registro storico, non nei report operativi.
    }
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
  const rettifiche=dettagliRettificheReportTest_(notifRegistroPrestazioniTest_(book),person,period.from,period.to,filter);
  return {person:person,name:name,from:period.from,to:period.to,filter:filter,rows:result,totals:totals,...(rettifiche.length?{rettifiche}:{})};
}

function riepilogoEconomicoReportPonteTest_(report){
 const blank=()=>({count:0,work:0,forfait:0,refund:0,unknown:0,total:0,service:0,accomp:0,missingDuration:0});
 const paid=blank(),due=blank();let pending=0,rejected=0,unquantified=0;
 report.rows.forEach(r=>{
  const group=r.paid?paid:r.state==='Approvato'&&r.payment==='Non saldato'&&Number.isSafeInteger(r.total)?due:null;
  if(!group){if(r.state==='Approvato')unquantified++;else if(r.state==='Rifiutato')rejected++;else if(['In attesa','Da verificare'].includes(r.state))pending++;return;}
  group.count++;group.total+=r.total;
  if(Number.isSafeInteger(r.minutes)&&r.minutes>=0)group[r.accompaniment?'accomp':'service']+=r.minutes;else group.missingDuration++;
  if([r.workCents,r.forfaitCents,r.refunds].every(v=>Number.isSafeInteger(v)&&v>=0)&&r.workCents+r.forfaitCents+r.refunds===r.total){
   group.work+=r.workCents;group.forfait+=r.forfaitCents;group.refund+=r.refunds;
  }else group.unknown+=r.total;
 });
 return {paid,due,pending,rejected,unquantified};
}
function htmlReportPrestazioniPonteTest_(report){
 const esc=v=>String(v==null?'':v).replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
 const date=s=>String(s||'').split('-').reverse().join('/');
 const euro=c=>Number.isSafeInteger(c)&&c>=0?(c/100).toFixed(2).replace('.',',')+' €':'n.d.';
 const hours=m=>Number.isSafeInteger(m)&&m>=0?Math.floor(m/60)+' h '+String(m%60).padStart(2,'0')+' min':'n.d.';
 const labels={all:'Tutte',approved:'Approvate',pending:'In attesa o da verificare',paid:'Saldate',unpaid:'Non saldate',rejected:'Rifiutate'};
 const sum=riepilogoEconomicoReportPonteTest_(report),p=sum.paid,d=sum.due;
 const td=v=>'<td>'+esc(v)+'</td>';
 const rows=report.rows.map(r=>{
  const valid=[r.workCents,r.forfaitCents,r.refunds].every(v=>Number.isSafeInteger(v)&&v>=0)&&r.workCents+r.forfaitCents+r.refunds===r.total;
  const status=r.paid?'Saldato':r.payment;
  return '<tr>'+[date(r.date),r.start+' – '+r.end,r.activity,hours(r.minutes)+(r.accompaniment?' (inf.)':' (ore)'),r.state,status,valid?euro(r.workCents):'n.d.',valid?euro(r.forfaitCents):'n.d.',valid?euro(r.refunds):'n.d.',euro(r.total)].map(td).join('')+'</tr>';
 }).join('');
 const totals=[
 ['Prestazioni',p.count,d.count,p.count+d.count],
 ['Ore retribuite (servizi a ore)',hours(p.service),hours(d.service),hours(p.service+d.service)],
 ['Durata informativa accompagnamenti',hours(p.accomp),hours(d.accomp),hours(p.accomp+d.accomp)],
 ['Compensi orari',euro(p.work),euro(d.work),euro(p.work+d.work)],
 ['Forfait accompagnamenti',euro(p.forfait),euro(d.forfait),euro(p.forfait+d.forfait)],
 ['Rimborsi trasporto',euro(p.refund),euro(d.refund),euro(p.refund+d.refund)]
 ];
 if(p.unknown||d.unknown)totals.push(['Importi senza dettaglio riconciliato',euro(p.unknown),euro(d.unknown),euro(p.unknown+d.unknown)]);
 totals.push(['Totale',euro(p.total),euro(d.total),euro(p.total+d.total)]);
 return '<!doctype html><html lang="it"><head><meta charset="UTF-8"><style>'+
 '@page{size:A4 landscape;margin:12mm}body{font-family:Arial,sans-serif;font-size:10px;color:#322a2b}h1{font-size:23px;margin:6px 0;color:#54121e}h2{font-size:14px;color:#54121e;margin:12px 0 5px}p{margin:5px 0;line-height:1.4}table{width:100%;border-collapse:collapse;table-layout:fixed;margin:8px 0 12px}thead{display:table-header-group}tr{page-break-inside:avoid}th,td{border:1px solid #e3d6cf;padding:5px;text-align:left;overflow-wrap:break-word;vertical-align:top}th{background:#fceacc;color:#54121e}.test{color:#8e1f2f;font-weight:bold}.note{font-size:9px;color:#675358}.totals tr:last-child td{font-weight:bold;background:#fff1c8}.totals{page-break-inside:avoid}</style></head><body>'+
 '<p class="test">AMBIENTE DI PROVA – DATI FITTIZI</p><h1>Riepilogo delle prestazioni</h1><h2>'+esc(report.name)+'</h2>'+
 '<p>Periodo: '+esc(date(report.from))+' – '+esc(date(report.to))+' | Selezione: '+esc(labels[report.filter])+' | Prestazioni: '+report.rows.length+'</p>'+
 '<h2>Riepilogo economico</h2><table class="totals"><thead><tr><th style="width:40%">Voce</th><th>Saldato</th><th>Approvato da saldare (stima)</th><th>Totale</th></tr></thead><tbody>'+
 totals.map(r=>'<tr>'+r.map(td).join('')+'</tr>').join('')+'</tbody></table>'+
 '<p>In attesa o da verificare: '+sum.pending+' | Rifiutate: '+sum.rejected+' | Approvate con importo o pagamento da verificare: '+sum.unquantified+'</p>'+
 ((p.missingDuration+d.missingDuration)?'<p>Durate non disponibili per '+(p.missingDuration+d.missingDuration)+' prestazioni incluse nei totali economici.</p>':'')+
 '<h2>Dettaglio prestazioni</h2><table><thead><tr><th style="width:9%">Data</th><th style="width:12%">Orari</th><th style="width:17%">Attività</th><th style="width:11%">Durata</th><th style="width:11%">Verifica</th><th style="width:11%">Pagamento</th><th style="width:9%">Compenso ore</th><th style="width:8%">Forfait</th><th style="width:6%">Rimborsi</th><th style="width:6%">Totale</th></tr></thead><tbody>'+
 (rows||'<tr><td colspan="10">Nessuna prestazione nel periodo selezionato.</td></tr>')+'</tbody></table>'+
 ((report.rettifiche||[]).length?'<h2>Rettifiche delle prestazioni saldate</h2><p>Il dettaglio seguente è separato dai totali storici sopra riportati. Il monte ore utilizza i dati corretti.</p>'+report.rettifiche.map(a=>'<p>'+esc(date(a.originalDate)+' '+a.originalStart+'–'+a.originalEnd+' · '+a.originalActivity)+' → '+esc(date(a.date)+' '+a.start+'–'+a.end+' · '+a.activity)+' | Storico '+esc(euro(a.historicalCents))+' | Corretto '+esc(euro(a.correctedCents))+' | Differenza regolata '+esc((a.settledDeltaCents/100).toFixed(2)+' €')+' | Pendente '+esc((a.pendingDeltaCents/100).toFixed(2)+' €')+'</p>').join(''):'')+
 monteOreReportHtml_(report)+
 '<p class="note">Inf. = durata informativa, non retribuita a ore. n.d. = dato non disponibile o dettaglio non riconciliato. Le prestazioni in attesa, rifiutate o con anomalie non rientrano nei totali economici; gli importi delle prestazioni non saldate sono indicativi. Il documento non è una ricevuta di pagamento.</p></body></html>';
}
function blobReportPrestazioniPonteTest_(report){
 const filename='Prestazioni_'+(report.person==='sara'?'Sara':'Sonia')+'_'+report.from+'_'+report.to+'_TEST.pdf';
 return HtmlService.createHtmlOutput(htmlReportPrestazioniPonteTest_(report)).getAs('application/pdf').setName(filename);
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
 if((report.rettifiche||[]).length){lines.push('','Rettifiche (separate dai totali storici; monte ore sui dati corretti)');for(const a of report.rettifiche)lines.push(date(a.originalDate)+' '+a.originalStart+'–'+a.originalEnd+' · '+a.originalActivity+' → '+date(a.date)+' '+a.start+'–'+a.end+' · '+a.activity+' | Storico '+euro(a.historicalCents)+' | Corretto '+euro(a.correctedCents)+' | Regolato '+(a.settledDeltaCents/100).toFixed(2)+' € | Pendente '+(a.pendingDeltaCents/100).toFixed(2)+' €');}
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


/** Monte ore TEST: monitoraggio indipendente da compensi, approvazioni e pagamenti. */
function monteDataValida_(s){
 if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s)||s<'2020-01-01'||s>'2100-12-31')return false;
 const d=new Date(s+'T00:00:00Z');return !isNaN(d)&&d.toISOString().slice(0,10)===s;
}
function monteGiorno_(s,n){return new Date(Date.parse(s+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);}
function monteLunedi_(s){return monteGiorno_(s,-((new Date(s+'T00:00:00Z').getUTCDay()+6)%7));}
function monteStoria_(book,person){
 const sh=book.getSheetByName('Monte ore assistenti');if(!sh)return [];
 const header=['ID persona','Decorrenza','Minuti settimanali','Data registrazione','Registrato da'];
 if(header.some((v,i)=>sh.getRange(1,1,1,5).getDisplayValues()[0][i]!==v))throw Error('Schema monte ore non valido.');
 const rows=sh.getLastRow()>1?sh.getRange(2,1,sh.getLastRow()-1,5).getValues():[];
 const seen=new Set(),out=[];
 rows.forEach(r=>{
  if(String(r[0]).trim().toLowerCase()!==person)return;
  const from=dataPonte_(r[1]),minutes=Number(r[2]);
  if(!monteDataValida_(from)||r[2]===''||!Number.isSafeInteger(minutes)||minutes<0||minutes>10080||seen.has(from))throw Error('Storico monte ore non valido.');
  seen.add(from);out.push({from,minutes});
 });
 return out.sort((a,b)=>a.from.localeCompare(b.from));
}
function monteCalcola_(person,from,to,today,history,rows){
 if(!monteDataValida_(from)||!monteDataValida_(to)||from>to||(Date.parse(to)-Date.parse(from))/86400000>366)throw Error('Periodo non valido (massimo 367 giorni).');
 const weeks=[],map=new Map();let numerator=0,rounded=0;
 for(let day=from;day<=to;day=monteGiorno_(day,1)){
  const monday=monteLunedi_(day);
  if(!map.has(monday)){const w={week:monday,from:day,to:day,expected:0,actual:0,approved:0,pending:0,accomp:0,pendingAccomp:0,unknownDays:0,invalid:0};map.set(monday,w);weeks.push(w);}
  const w=map.get(monday);w.to=day;
  const rate=history.filter(h=>h.from<=day).pop();
  if(!rate){w.unknownDays++;continue;}
  numerator+=rate.minutes;const n=Math.round(numerator/7);w.expected+=n-rounded;rounded=n;
 }
 const seen=new Set();
 rows.forEach(r=>{
  if(r.person!==person||r.date<from||r.date>to||r.date>today||!['Approvato','In attesa','Da verificare'].includes(r.state))return;
  const w=map.get(monteLunedi_(r.date));if(!w)return;
  if(!r.id||seen.has(r.id)||!Number.isSafeInteger(r.minutes)||r.minutes<=0||!['Pulizie','Assistenza','Altro','Accompagnamento'].includes(r.activity)){w.invalid++;return;}
  seen.add(r.id);
  if(r.activity==='Accompagnamento')w[r.state==='Approvato'?'accomp':'pendingAccomp']+=r.minutes;
  else {w.actual+=r.minutes;w[r.state==='Approvato'?'approved':'pending']+=r.minutes;}
 });
 const total={expected:0,startedExpected:0,actual:0,approved:0,pending:0,accomp:0,pendingAccomp:0,unknownDays:0,invalid:0,missing:0,currentRemaining:0,futureExpected:0,extra:0};
 weeks.forEach(w=>{
  // A week is not overdue until its calendar Sunday has passed.
  w.phase=w.from>today?'future':monteGiorno_(w.week,6)<today?'closed':'current';
  w.complete=!w.unknownDays&&!w.invalid;
  const remaining=Math.max(0,w.expected-w.actual);
  w.missing=w.complete&&w.phase==='closed'?remaining:null;
  w.currentRemaining=w.complete&&w.phase==='current'?remaining:null;
  w.futureExpected=w.complete&&w.phase==='future'?w.expected:null;
  w.extra=w.complete&&w.phase!=='future'?Math.max(0,w.actual-w.expected):null;
  ['expected','actual','approved','pending','accomp','pendingAccomp','unknownDays','invalid'].forEach(k=>total[k]+=w[k]);
  if(w.phase!=='future')total.startedExpected+=w.expected;
  if(w.complete){total.missing+=w.missing||0;total.currentRemaining+=w.currentRemaining||0;total.futureExpected+=w.futureExpected||0;total.extra+=w.extra||0;}
  if(w.unknownDays)w.expected=null;
 });
 total.complete=!total.unknownDays&&!total.invalid;
 if(total.unknownDays)total.expected=null;
 total.net=total.complete?total.actual-total.startedExpected:null;
 if(!total.complete){total.startedExpected=null;total.missing=null;total.currentRemaining=null;total.futureExpected=null;total.extra=null;}
 const current=history.filter(h=>h.from<=today).pop()||null;
 return {person,name:person==='sara'?'Sara':'Sonia',from,to,today,current,history:history.slice().reverse(),weeks,total};
}
function leggiMonteOrePonteTest_(p){
 if(!p||Object.keys(p).sort().join(',')!=='from,person,to'||!['all','sara','sonia'].includes(p.person)||!monteDataValida_(p.from)||!monteDataValida_(p.to)||p.from>p.to||(Date.parse(p.to)-Date.parse(p.from))/86400000>366)throw Error('Filtri monte ore non validi.');
 const book=archivioPonte_(),sh=book.getSheetByName('Prestazioni');
 if(!sh)throw Error('Archivio prestazioni assente.');
 const h=sh.getRange(1,1,1,15).getDisplayValues()[0];
 if([[0,'ID prestazione'],[2,'Data servizio'],[3,'ID persona'],[5,'Ora inizio'],[6,'Ora fine'],[8,'Attività'],[14,'Stato verifica']].some(x=>h[x[0]]!==x[1]))throw Error('Schema prestazioni non valido.');
 const today=Utilities.formatDate(new Date(),'Europe/Rome','yyyy-MM-dd');
 const time=v=>v instanceof Date?Utilities.formatDate(v,'Europe/Rome','HH:mm'):String(v||'').trim();
 const mins=v=>{const m=/^([01]\d|2[0-3]):([0-5]\d)(?::00)?$/.exec(v);return m?+m[1]*60+ +m[2]:null;};
 const people=p.person==='all'?['sara','sonia']:[p.person];
 const original=sh.getLastRow()>1?sh.getRange(2,1,sh.getLastRow()-1,22).getValues():[];
 const raw=righeEffettiveRettificheTest_(original,notifRegistroPrestazioniTest_(book));
 const rows=raw.filter(r=>people.includes(String(r[3]).trim().toLowerCase())).map(r=>{
  const a=mins(time(r[5])),b=mins(time(r[6]));return {id:String(r[0]||''),person:String(r[3]).trim().toLowerCase(),date:dataPonte_(r[2]),activity:String(r[8]).trim(),state:String(r[14]||'In attesa').trim(),minutes:a!==null&&b!==null&&b>a?b-a:null};
 });
 return {test:true,monteVersion:3,from:p.from,to:p.to,today,people:people.map(person=>monteCalcola_(person,p.from,p.to,today,monteStoria_(book,person),rows))};
}
function monteOreReportHtml_(report){
 try{
  const x=leggiMonteOrePonteTest_({person:report.person,from:report.from,to:report.to}).people[0],t=x.total;
  const h=m=>Number.isSafeInteger(m)?Math.floor(Math.abs(m)/60)+' h '+String(Math.abs(m)%60).padStart(2,'0')+' min':'n.d.';
  const signed=m=>m===null?'n.d.':(m<0?'−':m>0?'+':'')+h(m);
  const date=d=>d.split('-').reverse().join('/');
  const state={closed:'Conclusa',current:'In corso',future:'Futura'};
  const page=report.rows.length>=8||x.weeks.length>=4?'page-break-before:always;':'';
  return '<div style="'+page+'"><div style="page-break-inside:avoid"><h2>Monte ore – tutte le prestazioni del periodo</h2><p>Periodo completo: '+h(t.expected)+' previste | Lavorate registrate: '+h(t.actual)+' | Di cui approvate: '+h(t.approved)+' | Di cui non ancora approvate: '+h(t.pending)+'</p>'+
   '<p>Ore mancanti nelle settimane concluse: '+h(t.missing)+' | Ore ancora da effettuare nella settimana in corso: '+h(t.currentRemaining)+' | Ore programmate nelle settimane future: '+h(t.futureExpected)+'</p>'+
   '<p>Ore eccedenti nelle settimane iniziate: '+h(t.extra)+' | Differenza rispetto al monte ore delle settimane iniziate: '+signed(t.net)+'</p>'+
   '<p>Accompagnamenti registrati, fuori monte ore: '+h(t.accomp+t.pendingAccomp)+' (di cui non ancora approvati: '+h(t.pendingAccomp)+')</p></div>'+
   '<table><thead><tr><th>Settimana (intervallo selezionato)</th><th>Stato</th><th>Previste</th><th>Lavorate registrate</th><th>Di cui approvate</th><th>Di cui non ancora approvate</th><th>Mancanti (concluse)</th><th>Da effettuare / programmate</th><th>Eccedenti</th></tr></thead><tbody>'+x.weeks.map(w=>'<tr>'+[date(w.from)+' – '+date(w.to),state[w.phase],h(w.expected),h(w.actual),h(w.approved),h(w.pending),w.phase==='closed'?h(w.missing):'—',w.phase==='future'?h(w.futureExpected):w.phase==='current'?h(w.currentRemaining):'—',w.phase==='future'?'—':h(w.extra)].map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')+'</tbody></table>'+
   '<p class="note">Situazione al '+date(x.today)+'. Una settimana da lunedì a domenica è conclusa solo dal lunedì successivo. Le ore future non sono mancanze; le ore ancora da effettuare nella settimana in corso non sono deficit definitivi. Obiettivi proporzionati ai giorni selezionati; minuti arrotondati cumulativamente. Le ore non ancora approvate sono incluse a titolo informativo; prestazioni rifiutate, annullate e accompagnamenti esclusi. Nessun blocco, riporto o effetto sui compensi. Il monte ore è indipendente dal filtro delle prestazioni nel report.'+(t.unknownDays?' Giorni senza configurazione: '+t.unknownDays+'.':'')+(t.invalid?' Prestazioni da verificare: '+t.invalid+'.':'')+'</p></div>';
 }catch(e){return '<h2>Monte ore</h2><p>Riepilogo monte ore non disponibile.</p>';}
}

function impostaMonteOrePonteTest_(p,email){
 if(!p||Object.keys(p).sort().join(',')!=='from,minutes,person'||!['sara','sonia'].includes(p.person)||!monteDataValida_(p.from)||!Number.isSafeInteger(p.minutes)||p.minutes<0||p.minutes>10080)throw Error('Configurazione monte ore non valida.');
 const lock=LockService.getScriptLock();lock.waitLock(15000);
 try{
  const book=archivioPonte_(),today=Utilities.formatDate(new Date(),'Europe/Rome','yyyy-MM-dd'),history=monteStoria_(book,p.person);
  const same=history.find(x=>x.from===p.from);
  if(same){if(same.minutes===p.minutes)return {test:true,person:p.person,from:p.from,minutes:p.minutes,already:true};throw Error('Decorrenza già registrata: non sovrascrivere lo storico.');}
  if(history.length&&p.from<today)throw Error('Le nuove variazioni non possono essere retroattive.');
  let sh=book.getSheetByName('Monte ore assistenti');
  if(!sh){sh=book.insertSheet('Monte ore assistenti');sh.getRange(1,1,1,5).setValues([['ID persona','Decorrenza','Minuti settimanali','Data registrazione','Registrato da']]);sh.setFrozenRows(1);sh.getRange('B:B').setNumberFormat('@');}
  sh.appendRow([p.person,p.from,p.minutes,new Date(),email]);SpreadsheetApp.flush();
  return {test:true,person:p.person,from:p.from,minutes:p.minutes};
 }finally{lock.releaseLock();}
}
