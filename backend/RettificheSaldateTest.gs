/**
 * DEV: reconciliation and settlement planning, pure functions only.
 * No bank operations, no Sheets writes, no public endpoint.
 * Persist a settlement and its accounting movement atomically only after
 * all accounting readers have been adapted and the archive migration verified.
 */
function rettificaSommaTest_(values){
 let sum=0;for(const n of values){if(!Number.isSafeInteger(n)||!Number.isSafeInteger(sum+n))throw Error('Importo non valido.');sum+=n;}return sum;
}
function rettificaImportoTest_(v){
 if(v===''||v===null||v===undefined)throw Error('Importo storico mancante.');
 const n=denaroPonte_(v);if(!Number.isSafeInteger(n)||n<0)throw Error('Importo storico non valido.');return n;
}
function rettificaMinutiTest_(row){
 const clock=v=>{const m=/^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(v));return m?Number(m[1])*60+Number(m[2]):NaN;};
 const n=clock(row[6])-clock(row[5]);if(!Number.isSafeInteger(n)||n<=0)throw Error('Orari storici non validi.');return n;
}
function rettificaTariffaStoricaTest_(row){
 const work=rettificaImportoTest_(row[12]),minutes=rettificaMinutiTest_(row);
 if(row[8]==='Accompagnamento')return null; // No hourly rate can be inferred from a forfait.
 if(work<=0||work>100000000)throw Error('Tariffa storica non disponibile.');
 // A rounded historical payment may match several integer-cent rates.
 const approximate=work*60/minutes;
 const candidates=[];
 for(let n=Math.max(1,Math.floor(approximate-30/minutes)-1);n<=Math.ceil(approximate+30/minutes)+1;n++){
  if(Number.isSafeInteger(n)&&Math.round(minutes*n/60)===work)candidates.push(n);
 }
 if(candidates.length!==1)throw Error('Tariffa storica non univoca.');
 return candidates[0];
}
/** Require a unique confirmed payment, matching detail and complete original settlement. */
function riconciliaRettificaSaldataTest_(row,payments,details,shifts){
 if(!Array.isArray(row)||row.length!==22||row[14]!=='Approvato'||row[21]!=='Saldato'||!row[20]||
    ![payments,details,shifts].every(Array.isArray))throw Error('Prestazione saldata non riconciliata.');
 const id=String(row[0]),payId=String(row[20]),person=String(row[3]).trim().toLowerCase();
 if(!['sara','sonia'].includes(person))throw Error('Persona non valida.');
 const pay=payments.filter(r=>String(r[0])===payId);
 if(pay.length!==1||String(pay[0][9])!=='CONFERMATO_TEST'||String(pay[0][2]).trim().toLowerCase()!==person)throw Error('Pagamento storico non confermato.');
 const refs=details.filter(r=>String(r[0])===payId),own=details.filter(r=>String(r[1])===id);
 if(!refs.length||own.length!==1||String(own[0][0])!==payId||new Set(refs.map(r=>String(r[1]))).size!==refs.length)throw Error('Dettaglio saldo non univoco.');
 const linked=shifts.filter(r=>String(r[20])===payId);
 if(linked.length!==refs.length||new Set(linked.map(r=>String(r[0]))).size!==linked.length)throw Error('Prestazioni del saldo non riconciliate.');
 const amounts=refs.map(d=>{
  const matches=shifts.filter(r=>String(r[0])===String(d[1]));
  if(matches.length!==1)throw Error('Prestazione del saldo non univoca.');
  const r=matches[0],amount=rettificaImportoTest_(d[2]);
  if(String(r[20])!==payId||r[21]!=='Saldato'||r[14]!=='Approvato'||String(r[3]).trim().toLowerCase()!==person||amount<=0||rettificaImportoTest_(r[13])!==amount||
     rettificaSommaTest_([rettificaImportoTest_(r[12]),rettificaImportoTest_(r[10]),rettificaImportoTest_(r[11])])!==amount)throw Error('Importi storici non riconciliati.');
  return amount;
 });
 if(rettificaSommaTest_(amounts)!==rettificaImportoTest_(pay[0][6]))throw Error('Totale pagamento non riconciliato.');
 const paidCents=rettificaImportoTest_(own[0][2]);
 if(paidCents!==rettificaImportoTest_(row[13])||!linked.some(r=>JSON.stringify(r)===JSON.stringify(row)))throw Error('Prestazione storica cambiata.');
 return {confirmedPaymentId:payId,paidCents,historicalRateCents:rettificaTariffaStoricaTest_(row),hasPaymentDetail:true};
}
/** Reconstruct obligations exclusively from committed journal entries. */
function statoRettificheSaldateTest_(plans){
 if(!Array.isArray(plans))throw Error('Registro non valido.');
 const records=new Map(),requests=new Set(),references=new Set();
 for(const p of plans){
  const e=p&&p.event;
  if(!e||!e.requestId||requests.has(e.requestId))throw Error('Evento rettifica duplicato.');
  requests.add(e.requestId);
  if(p.adjustment){
   const a=p.adjustment,d=a.deltaCents;
   if(e.action!=='CORREGGI'||e.operation!=='RETTIFICA'||e.role!=='amministratore'||a.id!==e.requestId||a.shiftId!==e.shiftId||a.person!==e.person||!a.paymentId||records.has(a.id)||!Number.isSafeInteger(d)||
     a.status!==(d===0?'NESSUNA_DIFFERENZA':'PENDENTE')||a.direction!==(d>0?'DA_CORRISPONDERE':d<0?'DA_RECUPERARE':'NESSUNA_DIFFERENZA'))throw Error('Rettifica incoerente.');
   records.set(a.id,Object.assign({},a));
  }
  if(p.settlement){
   const x=p.settlement,a=records.get(x.adjustmentId);
   if(e.action!=='REGOLA'||e.role!=='amministratore'||!a||a.status!=='PENDENTE'||x.id!==e.requestId||x.shiftId!==a.shiftId||x.person!==a.person||x.paymentId!==a.paymentId||e.shiftId!==a.shiftId||e.person!==a.person||
      x.cents!==Math.abs(a.deltaCents)||x.direction!==(a.deltaCents>0?'Uscita':'Entrata')||!['Poste','Postepay','Contanti'].includes(x.account)||typeof x.reference!=='string'||!x.reference.trim()||references.has(x.reference))throw Error('Regolamento incoerente o duplicato.');
   references.add(x.reference);records.set(a.id,Object.assign({},a,{status:'REGOLATA',settlement:Object.assign({},x)}));
  }
 }
 return {records:Array.from(records.values()),references:Array.from(references),requestIds:Array.from(requests)};
}
function pianoRegolamentoRettificaTest_(plans,cmd,actor,now,today){
 if(!actor||actor.role!=='amministratore'||typeof actor.id!=='string'||!actor.id.trim())throw Error('Accesso non autorizzato.');
 const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
 if(!cmd||Object.keys(cmd).sort().join(',')!=='account,adjustmentId,confirmed,date,reference,requestId,revision'||!uuid.test(cmd.requestId)||!uuid.test(cmd.adjustmentId)||cmd.confirmed!==true||
    typeof cmd.reference!=='string'||!cmd.reference.trim()||cmd.reference.trim().length>160||/[\u0000-\u001f]/.test(cmd.reference)||!['Poste','Postepay','Contanti'].includes(cmd.account)||
    typeof cmd.date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(cmd.date)||typeof today!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(today)||cmd.date>today||typeof now!=='string'||!Number.isFinite(Date.parse(now)))throw Error('Regolamento non valido.');
 controlloDatePonte_({from:cmd.date,to:cmd.date});
 const state=statoRettificheSaldateTest_(plans),a=state.records.find(x=>x.id===cmd.adjustmentId);
 if(!a)throw Error('Rettifica non disponibile.');
 const reference=cmd.reference.trim().toLowerCase(),fingerprint=correzioneDigestTest_([actor.id,cmd.adjustmentId,cmd.date,cmd.account,reference,cmd.revision]);
 const previous=plans.find(p=>p.event.requestId===cmd.requestId);
 if(previous){
  if(previous.event.action!=='REGOLA'||previous.event.fingerprint!==fingerprint)throw Error('Identificativo richiesta già utilizzato.');
  return {duplicate:true,eventId:cmd.requestId};
 }
 if(a.status!=='PENDENTE')throw Error('Rettifica già regolata o senza differenza.');
 if(cmd.revision!==correzioneDigestTest_(a))throw Error('Rettifica cambiata: aggiornare.');
 if(cmd.date<a.createdAt.slice(0,10)||state.references.includes(reference))throw Error('Data o riferimento del regolamento non valido.');
 const x={id:cmd.requestId,adjustmentId:a.id,shiftId:a.shiftId,person:a.person,paymentId:a.paymentId,date:cmd.date,account:cmd.account,reference,cents:Math.abs(a.deltaCents),direction:a.deltaCents>0?'Uscita':'Entrata'};
 const event={requestId:cmd.requestId,shiftId:a.shiftId,person:a.person,actor:actor.id,role:'amministratore',at:now,action:'REGOLA',fingerprint,revision:cmd.revision};
 return {duplicate:false,event,shift:null,report:null,adjustment:null,settlement:x,notifications:[],canSave:false};
}
/** Separate pending and actually settled amounts, with no retroactive modification. */
function riepilogoRettificheSaldateTest_(plans,from,to){
 controlloDatePonte_({from,to});
 const {records}=statoRettificheSaldateTest_(plans);
 const pending=records.filter(a=>a.status==='PENDENTE'),settled=records.filter(a=>a.status==='REGOLATA'&&a.settlement.date>=from&&a.settlement.date<=to);
 return {pendingPayCents:rettificaSommaTest_(pending.filter(a=>a.deltaCents>0).map(a=>a.deltaCents)),pendingRecoverCents:rettificaSommaTest_(pending.filter(a=>a.deltaCents<0).map(a=>-a.deltaCents)),
  paidAdjustmentCents:rettificaSommaTest_(settled.filter(a=>a.settlement.direction==='Uscita').map(a=>a.settlement.cents)),recoveredAdjustmentCents:rettificaSommaTest_(settled.filter(a=>a.settlement.direction==='Entrata').map(a=>a.settlement.cents)),settlements:settled.map(a=>a.settlement)};
}

/** Do not silently offset a pending claim with a later correction.
 * Previously settled corrections remain part of the corrected economic basis.
 */
function contestoRettifichePrecedentiTest_(plans,shiftId,paymentId,paidCents){
 const records=statoRettificheSaldateTest_(plans).records.filter(a=>a.shiftId===shiftId);
 if(records.some(a=>a.paymentId!==paymentId))throw Error('Rettifiche precedenti non riconciliate.');
 if(records.some(a=>a.status==='PENDENTE'))throw Error('Regola prima la rettifica precedente.');
 const previousAdjustmentCents=rettificaSommaTest_(records.map(a=>a.deltaCents));
 if(!Number.isSafeInteger(paidCents+previousAdjustmentCents)||paidCents+previousAdjustmentCents<0)throw Error('Totale rettificato non valido.');
 return {previousAdjustmentCents,previousIds:records.map(a=>a.id),effectiveBefore:records.length?records[records.length-1].corrected:null};
}

/** One cash movement per settled obligation, derived from the committed journal.
 * No pending adjustment enters cash flows. Never duplicate in Pagamenti or Movimenti esterni.
 */
function movimentiRettificheSaldateTest_(plans){
 const records=statoRettificheSaldateTest_(plans).records,events=new Map(plans.map(p=>[p.event.requestId,p.event]));
 return records.filter(a=>a.status==='REGOLATA').map(a=>{
  const x=a.settlement,e=events.get(x.id);
  if(!['sara','sonia'].includes(x.person)||!e||!e.at||!Number.isFinite(Date.parse(e.at))||
     typeof x.date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(x.date)||x.date>e.at.slice(0,10)||x.date<a.createdAt.slice(0,10))throw Error('Regolamento non riconciliato.');
  controlloDatePonte_({from:x.date,to:x.date});
  return {id:x.id,date:x.date,account:x.account,direction:x.direction,cents:x.cents,person:x.person==='sara'?'Sara':'Sonia',
    channel:'Rettifica',reason:x.direction==='Uscita'?'Differenza corrisposta':'Differenza recuperata',note:'',
    who:e.actor,at:e.at,reimbursement:false,rettifica:true,auditEvent:'REGOLA_RETTIFICA_PRESTAZIONE_TEST'};
 });
}


/** Validate the cumulative chain independently of ordinary cash readers.
 * Each correction starts from the latest corrected row; prior money must
 * already be settled (zero difference needs no settlement). */
function verificaCatenaRettificheTest_(plans,row){
 const id=String(row[0]),relevant=plans.filter(p=>p.event.shiftId===id),prior=[];
 let effective=row,sum=0;
 for(const p of relevant){
  if(p.adjustment){
   const a=p.adjustment,e=p.event;
   if(a.paymentId!==String(row[20])||JSON.stringify(e.before)!==JSON.stringify(row)||
      JSON.stringify(e.effectiveBefore||e.before)!==JSON.stringify(effective)||
      JSON.stringify(a.previousIds||[])!==JSON.stringify(prior)||
      !Array.isArray(a.corrected)||a.corrected.length!==22||[0,1,3,4,12,13,14,15,16,17,18,20,21].some(i=>JSON.stringify(a.corrected[i])!==JSON.stringify(row[i]))||
      !a.calculation||!Number.isSafeInteger(a.calculation.totalCents)||a.calculation.totalCents!==rettificaImportoTest_(row[13])+sum+a.deltaCents)throw Error('Catena rettifiche incoerente.');
   if(prior.length&&statoRettificheSaldateTest_(relevant.slice(0,relevant.indexOf(p))).records.some(r=>r.status==='PENDENTE'))throw Error('Rettifica precedente non regolata.');
   prior.push(a.id);sum=rettificaSommaTest_([sum,a.deltaCents]);effective=a.corrected;
  }
 }
 return effective;
}
