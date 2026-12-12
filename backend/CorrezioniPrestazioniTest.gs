/**
 * Motore puro delle correzioni prestazioni DEV.
 * Non esegue scritture, non autorizza chiamate, non è un endpoint.
 * Il futuro adattatore deve rileggere dati e revisione sotto lock, verificare
 * identità e pagamenti e registrare il piano atomicamente. Nessun deploy.
 */
function pianoCorrezionePrestazioneTest_(row,edit,ctx){
  if(!Array.isArray(row)||row.length!==22||!ctx||ctx.role!=='amministratore')
    throw Error('Correzione non autorizzata.');
  const reason=typeof ctx.reason==='string'?ctx.reason.trim():'';
  if(!reason||reason.length>500||!['MODIFICA','ANNULLA','RETTIFICA'].includes(ctx.operation))
    throw Error('Motivo o operazione non validi.');
  const id=String(row[0]||''),person=String(row[3]||'').trim().toLowerCase();
  if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id)||!['sara','sonia'].includes(person))
    throw Error('Prestazione non valida.');
  const state=String(row[14]||'In attesa'),payment=String(row[21]||''),payId=String(row[20]||'').trim();
  if(!['In attesa','Da verificare','Approvato','Rifiutato','Verificato'].includes(state))
    throw Error('Stato prestazione non riconosciuto.');
  const paid=payment==='Saldato';
  if(paid?(!payId||ctx.confirmedPaymentId!==payId||!Number.isSafeInteger(ctx.paidCents)||ctx.paidCents<=0||row[13]===''||row[13]==null||denaroPonte_(row[13])!==ctx.paidCents):
     (payId||ctx.confirmedPaymentId||ctx.hasPaymentDetail!==false||!['','Non saldato'].includes(payment)))
    throw Error('Stato contabile da riconciliare.');
  if(paid!==(ctx.operation==='RETTIFICA'))throw Error('Operazione incompatibile con il pagamento.');
  const before=row.slice(),effectiveBefore=paid&&ctx.effectiveBefore?ctx.effectiveBefore.slice():before.slice(),after=effectiveBefore.slice();
  if(effectiveBefore.length!==22||[0,1,3,4,12,13,14,15,16,17,18,20,21].some(i=>JSON.stringify(effectiveBefore[i])!==JSON.stringify(before[i])))throw Error('Base storica rettifica incoerente.');
  const clock=x=>x instanceof Date?Utilities.formatDate(x,'Europe/Rome','HH:mm'):String(x||'').trim();
  const reasonText=reason;
  if(ctx.operation==='ANNULLA'){
    if(edit&&Object.keys(edit).length)throw Error('Annullamento con dati inattesi.');
    // Non cancellare la riga. L'adattatore dovrà escludere lo stato Annullato
    // da TUTTI i lettori pertinenti prima di abilitare questa operazione.
    after[14]='Annullato';after[17]='';after[18]='';after[12]='';after[13]='';
    return {id,person,operation:ctx.operation,reason:reasonText,before,after,editable:[12,13,14,17,18],requiresNewAdminDecision:false};
  }
  if(!edit||Object.keys(edit).sort().join(',')!=='activity,date,end,mezzo,notes,start,ticketCents,withForfait')
    throw Error('Campi modifica non validi.');
  const v=validaRegistrazionePrestazioneAdminPonteTest_(Object.assign({},edit,{id,person}));
  if(!Array.isArray(ctx.otherRows))throw Error('Controllo sovrapposizioni mancante.');
  if(ctx.otherRows.some(r=>{
    if(!Array.isArray(r)||r.length!==22)throw Error('Schema prestazioni non valido.');
    if(String(r[0])===id||String(r[14])==='Annullato'||String(r[3]).trim().toLowerCase()!==person||dataPonte_(r[2])!==v.date)return false;
    const a=clock(r[5]),b=clock(r[6]),valid=/^([01]\d|2[0-3]):[0-5]\d$/;
    return !valid.test(a)||!valid.test(b)||a>=b||v.start<b&&v.end>a;
  }))throw Error('Prestazione sovrapposta o orari da verificare.');
  let forfait=0;
  if(v.activity==='Accompagnamento'){
    // Conserva il forfait storico se l'attività non cambia.
    forfait=String(effectiveBefore[8])==='Accompagnamento'?denaroPonte_(effectiveBefore[11]):ctx.forfaitCents;
    if(!Number.isSafeInteger(forfait)||forfait<=0)throw Error('Forfait da verificare.');
  }
  after[2]=v.date;after[5]=v.start;after[6]=v.end;after[7]=Math.round(v.minutes/60*100)/100;
  after[8]=v.activity;after[9]=v.mezzo;after[10]=v.ticketCents/100;after[11]=forfait/100;after[19]=v.notes;
  // Per rettifiche orarie già saldate richiedere tariffa storica verificata,
  // non sostituirla automaticamente con la tariffa corrente.
  const rate=paid?ctx.historicalRateCents:ctx.rateCents;
  const calc=calcolaCompensoPrestazionePonteTest_(after,v.minutes,rate);
  const fields=[2,5,6,7,8,9,10,11,19];
  const comparable=(r,i)=>i===2?dataPonte_(r[i]):i===5||i===6?clock(r[i]):i===7?Number(r[i]):i===10||i===11?denaroPonte_(r[i]):String(r[i]||'');
  if(fields.every(i=>comparable(effectiveBefore,i)===comparable(after,i)))throw Error('Nessuna variazione.');
  if(paid){
    if(!Number.isSafeInteger(ctx.previousAdjustmentCents)||!Number.isSafeInteger(ctx.paidCents+ctx.previousAdjustmentCents)||ctx.paidCents+ctx.previousAdjustmentCents<0)
      throw Error('Rettifiche precedenti da verificare.');
    const delta=calc.totalCents-ctx.paidCents-ctx.previousAdjustmentCents;
    return {id,person,operation:ctx.operation,reason:reasonText,before,effectiveBefore,after:null,editable:[],corrected:after,calculation:calc,paymentId:payId,deltaCents:delta,direction:delta>0?'DA_CORRISPONDERE':delta<0?'DA_RECUPERARE':'NESSUNA_DIFFERENZA',requiresNewAdminDecision:false};
  }
  after[12]='';after[13]='';after[17]='';after[18]='';
  after[14]=state==='Da verificare'?'Da verificare':'In attesa';
  return {id,person,operation:ctx.operation,reason:reasonText,before,after,editable:fields.concat([12,13,14,17,18]),calculation:calc,requiresNewAdminDecision:['Approvato','Verificato'].includes(state)};
}
