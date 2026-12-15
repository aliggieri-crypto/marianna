'use strict';
// UI helpers: explicit input, no client authority. Domain validates again.
const TurniPortalTools=(()=>{
 const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
 const fail=()=>{throw Error('Controlla date, orari e campi obbligatori.');};
 const localFmt=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 function local(ms){const p=Object.fromEntries(localFmt.formatToParts(new Date(ms)).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day+'T'+p.hour+':'+p.minute;}
 function date(s){const m=/^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s.trim());if(!m)fail();const d=m[3]+'-'+m[2]+'-'+m[1],t=Date.parse(d+'T00:00:00Z');if(!Number.isFinite(t)||new Date(t).toISOString().slice(0,10)!==d)fail();return d;}
 const it=s=>s.split('-').reverse().join('/');
 function instant(d,t,offset=''){
  const value=date(d)+'T'+t.trim();
  if(!/T(?:[01]\d|2[0-3]):[0-5]\d$/.test(value))fail();
  const valid=['+01:00','+02:00'].filter(o=>{const ms=Date.parse(value+o);return Number.isFinite(ms)&&local(ms)===value;});
  if(offset){if(!valid.includes(offset))fail();return value+offset;}
  if(valid.length!==1)throw Error('Ora inesistente o ambigua: scegli un orario valido e indica il fuso se necessario.');
  return value+valid[0];
 }
 function offsetAt(ms){const stamp=local(ms);return ['+01:00','+02:00'].find(o=>Date.parse(stamp+o)===Math.floor(ms/60000)*60000)||'';}
 function slot(s){const a=local(s.start),b=local(s.end);return [it(a.slice(0,10)),a.slice(11),offsetAt(s.start),it(b.slice(0,10)),b.slice(11),offsetAt(s.end)].join(' ');}
 function slots(value){
  return value.trim().split(/\n+/).filter(Boolean).map(line=>{
   const p=line.trim().split(/\s+/);if(![4,6].includes(p.length))fail();
   return p.length===4?{start:instant(p[0],p[1]),end:instant(p[2],p[3])}:{start:instant(p[0],p[1],p[2]),end:instant(p[3],p[4],p[5])};
  });
 }
 function form(title,submit,label='Conferma'){
  const box=el('details');box.className='tu-form';box.append(el('summary',title));
  const f=el('form');const fields=el('div');fields.className='tu-fields';const status=el('p');status.setAttribute('role','status');
  const controls={};
  function field(key,title,value='',options=null){
   const l=el('label',title);let input;
   if(options){input=el('select');for(const [v,t] of options){const o=el('option',t);o.value=v;input.append(o);}}
   else{input=el(key==='slots'?'textarea':'input');if(key==='slots')input.rows=4;else input.type='text';}
   input.value=value;input.name=key;l.append(input);fields.append(l);controls[key]=input;return input;
  }
  const b=el('button',label);b.type='submit';f.append(fields,b,status);box.append(f);
  f.addEventListener('submit',e=>{e.preventDefault();status.textContent='';try{submit(Object.fromEntries(Object.entries(controls).map(([k,v])=>[k,v.value])));}catch(e){status.textContent=e.message||'Controlla i dati.';}});
  return {box,field};
 }
 function timeFields(f,start,end){
  const a=local(start),b=local(end);
  f.field('startDay','Data inizio (gg/mm/aaaa)',it(a.slice(0,10)));f.field('startTime','Ora inizio (hh:mm)',a.slice(11));
  f.field('endDay','Data fine (gg/mm/aaaa)',it(b.slice(0,10)));f.field('endTime','Ora fine (hh:mm)',b.slice(11));
  const offsets=[['','Automatico se univoco'],['+01:00','Ora solare (+01:00)'],['+02:00','Ora legale (+02:00)']];
  f.field('startOffset','Fuso inizio','',offsets);f.field('endOffset','Fuso fine','',offsets);
 }
 function interval(v){const start=instant(v.startDay,v.startTime,v.startOffset),end=instant(v.endDay,v.endTime,v.endOffset);if(Date.parse(start)>=Date.parse(end))fail();return {start,end};}
 function people(ctx){return ctx.people.map(p=>[p.id,p.name]);}
 function reason(s){if(!s.trim()||s.trim().length>500)fail();return s.trim();}
 function planning(ctx,manager,submit){
  const box=el('div');box.className='tu-planning';
  const f=form(manager?'Aggiungi turno o ricorrenza':'Proponi un turno',v=>{
   const c={type:'createShift',entityId:crypto.randomUUID(),personId:manager?v.person:ctx.personId,mode:manager?v.mode:'proposed',...interval(v)};
   if(manager&&v.count!=='1'){
    const count=Number(v.count),skip=v.skip.trim()?v.skip.split(',').map(x=>Number(x.trim())-1):[];
    if(!Number.isInteger(count)||count<2||count>52||skip.some(n=>!Number.isInteger(n)||n<0||n>=count)||new Set(skip).size!==skip.length)fail();
    const choices=v.choices.trim()?v.choices.split(',').map(line=>{const [w,a,b,...extra]=line.trim().split(/\s+/);if(extra.length||!/^\d+$/.test(w)||!['-','+01:00','+02:00'].includes(a)||!['-','+01:00','+02:00'].includes(b))fail();const x={index:Number(w)-1};if(a!=='-')x.startOffset=a;if(b!=='-')x.endOffset=b;return x;}):[];
    Object.assign(c,{type:'createWeeklySeries',count,skip,choices});
   }submit(c);
  });
  if(manager){f.field('person','Collaboratrice',ctx.people[0]?.id||'',people(ctx));f.field('mode','Assegnazione','proposed',[['proposed','Da confermare'],['agreed','Già concordato verbalmente']]);}
  timeFields(f,ctx.serverNow,ctx.serverNow+3600000);
  if(manager){f.field('count','Numero settimane (1–52)','1');f.field('skip','Settimane da saltare (es. 2, 4)','');f.field('choices','Fusi eccezionali (settimana, fuso inizio e fine; es. 3 +01:00 -)','');}
  box.append(f.box);
  if(manager){
   const a=form('Richiedi disponibilità',v=>submit({type:'openAvailability',entityId:crypto.randomUUID(),from:date(v.from),to:date(v.to),recipients:v.person==='all'?ctx.people.map(p=>p.id):[v.person],deadline:null}));
   a.field('person','Destinataria','all',[['all','Tutte'],...people(ctx)]);a.field('from','Dal (gg/mm/aaaa)',it(local(ctx.serverNow).slice(0,10)));a.field('to','Al (gg/mm/aaaa)',it(local(ctx.serverNow+6*86400000).slice(0,10)));box.append(a.box);
  }
  return box;
 }
 function availability(r,manager,submit){
  if(r.status!=='open')return null;
  if(manager){const f=form('Chiudi richiesta',v=>submit({type:'closeAvailability',entityId:r.id,expectedRevision:r.revision,cancel:v.action==='cancel'}));f.field('action','Esito','close',[['close','Chiudi raccolta'],['cancel','Annulla richiesta']]);return f.box;}
  const a=r.response,f=form('Comunica o aggiorna disponibilità',v=>submit({type:'answerAvailability',entityId:r.id,expectedRevision:a.revision,status:v.status,slots:v.status==='available'?slots(v.slots):[]}));
  f.field('status','Disponibilità',a.status==='unavailable'?'unavailable':'available',[['available','Disponibile nelle fasce indicate'],['unavailable','Non disponibile']]);
  f.field('slots','Una fascia per riga: data ora data ora (fusi facoltativi per entrambi gli orari)',(a.slots||[]).map(slot).join('\n'));
  return f.box;
 }
 function changes(s,ctx,manager,submit){
  const out=el('div'),base={entityId:s.id,expectedRevision:s.revision};
  const correction=s.attendance.correction;
  if(s.status==='confirmed'&&ctx.serverNow>=s.end&&['notClocked','clockedIn','draftRequired'].includes(s.attendance.status)&&(!correction||correction.status==='rejected')&&!manager&&(s.attendance.clockInAt==null||s.attendance.clockOutAt==null)){
   const f=form('Comunica timbratura mancante',v=>submit({...base,type:'requestAttendanceCorrection',...interval(v),reason:reason(v.reason)}),'Invia richiesta');
   const offsets=[['','Automatico se univoco'],['+01:00','Ora solare (+01:00)'],['+02:00','Ora legale (+02:00)']];
   for(const [key,ms,label] of [['start',s.attendance.clockInAt,'inizio'],['end',s.attendance.clockOutAt,'fine']]){
    const value=ms==null?'':local(ms);
    const d=f.field(key+'Day','Data '+label+' effettiva (gg/mm/aaaa)',value?it(value.slice(0,10)):'');
    const t=f.field(key+'Time','Ora '+label+' effettiva (hh:mm)',value?value.slice(11):'');
    const z=f.field(key+'Offset','Fuso '+label,ms==null?'':offsetAt(ms),offsets);
    if(ms!=null){d.readOnly=true;t.readOnly=true;z.disabled=true;}
   }
   f.field('reason','Motivo della mancata timbratura');out.append(f.box);
  }
  if(manager&&s.status==='confirmed'&&correction?.status==='approved'&&s.attendance.status==='draftRequired'&&!s.reservationState){
   const f=form('Revoca correzione approvata',v=>submit({...base,type:'decideAttendanceCorrection',accept:false,reason:reason(v.reason)}),'Revoca approvazione');f.field('reason','Motivo della revoca');out.append(f.box);
  }
  if(manager&&s.status==='confirmed'&&correction?.status==='pending'){
   const f=form('Decidi sulla richiesta di correzione',v=>submit({...base,type:'decideAttendanceCorrection',accept:v.decision==='approve',...(v.decision==='reject'?{reason:reason(v.reason)}:{})}),'Conferma decisione');
   f.field('decision','Esito','approve',[['approve','Approva orari dichiarati'],['reject','Rifiuta richiesta']]);f.field('reason','Motivo del rifiuto (se rifiutata)');out.append(f.box);
  }
  if(manager&&['confirmed','proposed'].includes(s.status)&&s.attendance.status==='notClocked'&&!correction){
   const cancel=form('Annulla o ritira turno',v=>submit({...base,type:'cancelShift',reason:reason(v.reason)}));cancel.field('reason','Motivazione');out.append(cancel.box);
   if(s.status==='confirmed'){
    const f=form('Modifica o sostituisci',v=>submit({...base,type:v.mode==='agreed'?'replaceAgreedShift':'proposeShiftChange',replacementId:crypto.randomUUID(),personId:v.person,...interval(v),reason:reason(v.reason)}));
    f.field('person','Collaboratrice',s.personId,people(ctx));f.field('mode','Conferma','proposed',[['proposed','Richiedi nuova conferma'],['agreed','Già concordato']]);timeFields(f,s.start,s.end);f.field('reason','Motivazione');out.append(f.box);
   }
  }
  if(!manager&&s.status==='confirmed'&&s.attendance.status==='notClocked'){
   const f=form('Segnala impedimento o cambio orario',v=>{const alt=v.slots.trim()?slots(v.slots):[];if(alt.length>1)fail();submit({...base,type:'reportImpediment',reason:reason(v.reason),alternative:alt[0]||null});});
   f.field('reason','Motivazione');f.field('slots','Alternativa facoltativa: data ora data ora (fusi facoltativi)');out.append(f.box);
  }
  if(manager&&s.status==='confirmed'&&ctx.serverNow>=s.end&&s.attendance.status!=='registered'&&(!correction||correction.status==='rejected')){
   const reopen=s.attendance.status==='notPerformed',f=form(reopen?'Riapri verifica':'Registra turno non svolto',v=>submit({...base,type:reopen?'reopenReview':'resolveNoService',reason:reason(v.reason)}));f.field('reason','Motivazione');out.append(f.box);
  }
  return out;
 }
 // Planning-only indicator, never a statement about actual presence.
 function gaps(shifts,start,end,minimum){
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start>=end||!Number.isInteger(minimum)||minimum<1||minimum>100)fail();
  const active=shifts.filter(s=>s.status==='confirmed'&&!s.impediment&&s.attendance.status!=='notPerformed'&&s.start<end&&s.end>start);
  const edges=[...new Set([start,end,...active.flatMap(s=>[Math.max(start,s.start),Math.min(end,s.end)])])].sort((a,b)=>a-b);
  const out=[];
  for(let i=0;i<edges.length-1;i++){
   const a=edges[i],b=edges[i+1],count=new Set(active.filter(s=>s.start<b&&s.end>a).map(s=>s.personId)).size;
   if(count<minimum){const prev=out.at(-1);if(prev&&prev.end===a&&prev.count===count)prev.end=b;else out.push({start:a,end:b,count});}
  }
  return out;
 }
 function coverage(ctx,shifts){
  const result=el('div'),f=form('Verifica copertura programmata',v=>{
   const range=interval(v),minimum=Number(v.minimum),items=gaps(shifts,Date.parse(range.start),Date.parse(range.end),minimum);
   result.replaceChildren(el('p',items.length?'Fasce con copertura inferiore al minimo indicato:':'Copertura programmata sufficiente per questa fascia.'));
   for(const g of items)result.append(el('p',slot(g)+' · '+g.count+' su '+minimum));
  },'Verifica fascia');
  timeFields(f,ctx.serverNow,ctx.serverNow+3600000);f.field('minimum','Numero minimo di collaboratrici','1');
  f.box.append(el('p','Verifica solo la fascia richiesta, non le presenze effettive. Non salva un fabbisogno permanente.'),result);
  return f.box;
 }
 return Object.freeze({planning,availability,changes,coverage,gaps,instant,date,slot,slots,form,interval,it});
})();
if(typeof module!=='undefined'&&module.exports)module.exports=TurniPortalTools;
