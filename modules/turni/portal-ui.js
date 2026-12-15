'use strict';
// Integrated portal component; no demo state, role selector, credentials or local storage.
// The role is fixed by the host portal and checked against the server response.
const TurniPortalUI=(()=>{
 const text={confirmed:'Confermato',proposed:'Da confermare',cancelled:'Annullato',declined:'Rifiutato',notClocked:'Non timbrato',clockedIn:'Entrata registrata',draftRequired:'Prestazione da completare',registered:'Prestazione registrata',reviewRequired:'Da verificare',notPerformed:'Non svolto'};
 const fmt=new Intl.DateTimeFormat('it-IT',{timeZone:'Europe/Rome',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 const df=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit'});
 const day=ms=>df.format(new Date(ms));
 const date=d=>new Date(d+'T12:00:00Z');
 const add=(d,n)=>new Date(date(d).getTime()+n*86400000).toISOString().slice(0,10);
 const week=d=>add(d,-((date(d).getUTCDay()+6)%7));
 const month=d=>d.slice(0,7)+'-01';
 const nextMonth=(d,n)=>{const a=date(month(d));a.setUTCMonth(a.getUTCMonth()+n);return a.toISOString().slice(0,10);};
 const human=d=>date(d).toLocaleDateString('it-IT',{weekday:'short',day:'numeric',month:'short',timeZone:'UTC'});
 const span=s=>human(day(s.start))+' '+fmt.format(s.start)+' – '+human(day(s.end))+' '+fmt.format(s.end);
 const punchText=ms=>{const utc=Date.parse(day(ms)+'T'+fmt.format(ms)+':00Z'),offset=(utc-Math.floor(ms/60000)*60000)/60000;return human(day(ms))+' '+fmt.format(ms)+(offset===60?' (UTC+01:00)':offset===120?' (UTC+02:00)':'');};
 const associationInterval=p=>{
  const has=Object.hasOwn(p,'startLocal')||Object.hasOwn(p,'endLocal');
  if(!has)return {label:p.start+'–'+p.end,explicit:false};
  const valid=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d\+(?:01|02):00$/.test(x);
  if(!valid(p.startLocal)||!valid(p.endLocal)||p.startLocal.slice(0,10)!==p.date||p.startLocal.slice(11,16)!==p.start||p.endLocal.slice(11,16)!==p.end||!(Date.parse(p.endLocal)>Date.parse(p.startLocal)))throw Error('Intervallo non disponibile.');
  const show=x=>x.slice(0,10).split('-').reverse().join('/')+' '+x.slice(11,16)+' (UTC'+x.slice(-6)+')';
  return {label:show(p.startLocal)+' – '+show(p.endLocal)+' · '+(Date.parse(p.endLocal)-Date.parse(p.startLocal))/60000+' minuti',explicit:true};
 };
 const el=(tag,value,cls)=>{const x=document.createElement(tag);if(value!==undefined)x.textContent=value;if(cls)x.className=cls;return x;};
 function mount(root,role,rpc,ready,openLegacy=null){
  if(!root||!['admin','owner','staff'].includes(role)||typeof rpc!=='function'||typeof ready!=='function')throw Error('Turni UI non configurata');
  const manager=role!=='staff';
  let active=false,epoch=0,busy=false,data=null,context=null,blocked=true,mode='week',anchor=null,filter='',selected=null,pending=null,pendingPerson=null,noticeTarget=null;
  const heading=el('h2',manager?'Turni':'I miei turni'),status=el('p','','tu-status'),toolbar=el('div',undefined,'tu-toolbar'),summary=el('div',undefined,'tu-summary'),cal=el('div'),detail=el('div',undefined,'tu-detail');
  status.setAttribute('role','status');status.setAttribute('aria-live','polite');detail.tabIndex=-1;
  const button=(label,fn)=>{const b=el('button',label);b.type='button';b.addEventListener('click',fn);return b;};
  const refresh=button('Aggiorna turni',()=>load()),retry=button('Verifica e riprova la stessa operazione',()=>{if(pending)send(pending);});
  retry.hidden=true;
  const modes=['week','month','list'].map((m,i)=>{const b=button(['Settimana','Mese','Elenco'][i],()=>{mode=m;selected=null;render();});b.dataset.turniMode=m;return b;});
  const previous=button('‹',()=>move(-1)),following=button('›',()=>move(1)),today=button('Oggi',()=>{if(context){anchor=day(context.serverNow);selected=null;render();}}),period=el('strong');
  previous.setAttribute('aria-label','Periodo precedente');following.setAttribute('aria-label','Periodo successivo');
  const select=el('select');select.setAttribute('aria-label','Filtra collaboratrice');select.addEventListener('change',()=>{filter=select.value;selected=null;render();});
  const requestBox=el('div',undefined,'tu-detail'),planning=el('div'),reports=el('div',undefined,'tu-detail');
  toolbar.append(refresh,retry,...modes,previous,today,following,period,select);
  root.replaceChildren(heading,status,toolbar,summary,planning,cal,detail,requestBox,reports);
  function visible(){return active&&ready()===true&&!root.hidden;}
  function clear(){data=null;context=null;selected=null;filter='';anchor=null;summary.replaceChildren();cal.replaceChildren();cal.className='';detail.replaceChildren();requestBox.replaceChildren();planning.replaceChildren();reports.replaceChildren();select.replaceChildren();period.textContent='';}
  function controls(){for(const b of [...modes,previous,following,today,select])b.disabled=!data||busy;refresh.disabled=busy;retry.hidden=!pending;retry.disabled=busy||!data||blocked;select.hidden=!manager; }
  function enter(){active=true;epoch++;busy=false;clear();load();}
  function leave(){active=false;epoch++;busy=false;noticeTarget=null;clear();status.textContent='';controls();}
  function revoke(){pending=null;pendingPerson=null;leave();}
  function openNotice(target){
   if(!visible()||!target||!['shift','request'].includes(target.kind)||typeof target.id!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$/.test(target.id))return;
   noticeTarget={kind:target.kind,id:target.id};
   if(!busy)load();
  }
  function focusNotice(){
   if(!noticeTarget||!data||!visible())return;
   const target=noticeTarget;noticeTarget=null;
   if(target.kind==='shift'){
    const s=data.shifts.find(x=>x.id===target.id);
    if(!s){status.textContent='Il turno della notifica non è più disponibile.';return;}
    anchor=day(s.start);filter='';selected=s.id;render();detail.focus();detail.scrollIntoView({block:'nearest'});
   }else{
    const r=data.requests.find(x=>x.id===target.id);
    if(!r){status.textContent='La richiesta della notifica non è più disponibile.';return;}
    const box=[...requestBox.children].find(x=>x.dataset.turniRequest===r.id);
    if(box){box.focus();box.scrollIntoView({block:'nearest'});}
   }
  }
  function validResponse(r){
   if(!r||r.test!==true||r.ok!==true||r.role!==role||!r.data||!Array.isArray(r.data.shifts)||!Array.isArray(r.data.requests)||!r.context||!Number.isSafeInteger(r.context.serverNow)||!Array.isArray(r.context.people))return false;
   if(!r.context.people.every(p=>p&&typeof p.id==='string'&&typeof p.name==='string'))return false;
   if(role==='staff'&&(typeof r.context.personId!=='string'||r.context.people.length!==1||r.context.people[0].id!==r.context.personId||r.data.shifts.some(s=>s.personId!==r.context.personId)||r.data.requests.some(q=>q.response?.personId!==r.context.personId)))return false;
   return r.data.shifts.every(s=>typeof s.id==='string'&&Number.isSafeInteger(s.start)&&Number.isSafeInteger(s.end)&&Number.isSafeInteger(s.revision)&&s.attendance);
  }
  async function load(){
   if(!visible()||busy)return;
   const seq=++epoch;busy=true;blocked=true;status.textContent='Caricamento turni…';controls();
   try{
    const r=await rpc('view',{});
    if(seq!==epoch||!visible())return;
    if(!validResponse(r))throw Error('invalid');
    if(!manager&&pending&&pendingPerson!==r.context.personId){pending=null;pendingPerson=null;}
    data=r.data;context=r.context;blocked=r.writeBlocked!==false;anchor=anchor||day(context.serverNow);
    status.textContent=blocked?'Consultazione disponibile. Scritture bloccate.':pending?'Esito precedente da verificare: puoi riprovare la stessa operazione.':'Turni aggiornati.';
    render();
   }catch(e){if(seq===epoch&&visible()){clear();status.textContent='Turni non disponibili. Riprova con Aggiorna turni.';}}
   finally{if(seq===epoch){busy=false;controls();if(visible()&&data){renderDetail();renderRequests();renderTools();focusNotice();}else noticeTarget=null;}}
  }
  function move(n){if(anchor){anchor=mode==='month'?nextMonth(anchor,n):add(anchor,n*7);selected=null;render();}}
  const person=id=>context?.people.find(p=>p.id===id)?.name||id;
  function show(s){selected=s.id;renderDetail();detail.focus();}
  function render(){
   if(!data||!visible())return;
   for(const b of modes)b.setAttribute('aria-pressed',String(b.dataset.turniMode===mode));
   select.replaceChildren();for(const p of [{id:'',name:'Tutte'},...context.people]){const o=el('option',p.name);o.value=p.id;select.append(o);}select.value=filter;
   summary.replaceChildren();cal.replaceChildren();
   const now=context.serverNow,ordered=[...data.shifts].sort((a,b)=>a.start-b.start||a.id.localeCompare(b.id));
   for(const [label,s] of [['In corso (programmato)',ordered.find(s=>s.status==='confirmed'&&s.start<=now&&now<s.end)],['Prossimo turno',ordered.find(s=>s.status==='confirmed'&&s.start>now)]]){
    const c=el('div',undefined,'tu-box');c.append(el('strong',label),el('p',s?person(s.personId)+' · '+span(s):'Nessuno'));if(s)c.append(button('Apri turno',()=>show(s)));summary.append(c);
   }
   const first=mode==='month'?week(month(anchor)):week(anchor),last=mode==='month'?add(week(add(nextMonth(anchor,1),-1)),7):add(first,7);
   period.textContent=mode==='month'?date(anchor).toLocaleDateString('it-IT',{month:'long',year:'numeric',timeZone:'UTC'}):human(first)+' – '+human(add(last,-1));
   const rows=ordered.filter(s=>(!filter||s.personId===filter)&&day(s.start)<last&&day(s.end-1)>=first);
   function event(s){const b=button(person(s.personId)+' · '+fmt.format(s.start)+'–'+fmt.format(s.end)+' · '+(text[s.status]||s.status),()=>show(s));b.className='tu-event';b.dataset.turniShift=s.id;return b;}
   if(mode==='list'){cal.className='tu-list';for(const s of rows){const row=el('div',undefined,'tu-box');row.append(el('strong',span(s)),event(s));cal.append(row);}if(!rows.length)cal.append(el('p','Nessun turno in questo periodo.'));}
   else{cal.className='tu-calendar '+(mode==='month'?'tu-month':'tu-week');for(let d=first;d<last;d=add(d,1)){const cell=el('div',undefined,'tu-box');cell.append(el('strong',human(d)));for(const s of rows.filter(x=>day(x.start)<=d&&day(x.end-1)>=d))cell.append(event(s));cal.append(cell);}}
   renderDetail();renderRequests();renderTools();controls();
  }
  function renderRequests(){
   requestBox.replaceChildren(el('h3','Disponibilità'));
   if(!data.requests.length)requestBox.append(el('p','Nessuna richiesta.'));
   for(const r of data.requests){const box=el('div',undefined,'tu-box');box.dataset.turniRequest=r.id;box.tabIndex=-1;box.append(el('strong',r.from+' – '+r.to+' · '+({open:'Aperta',closed:'Chiusa',cancelled:'Annullata'}[r.status]||r.status)));for(const a of manager?r.responses:[r.response]){box.append(el('p',person(a.personId)+' · '+({pending:'In attesa',available:'Disponibile',unavailable:'Non disponibile'}[a.status]||a.status)));for(const s of a.slots||[])box.append(el('p',span(s)));}const form=TurniPortalTools.availability(r,manager,submitCommand);if(form&&!busy&&!blocked&&!pending)box.append(form);requestBox.append(box);}
  }
  function renderDetail(){
   detail.replaceChildren();const s=data?.shifts.find(x=>x.id===selected);if(!s)return;
   detail.append(el('h3',person(s.personId)),el('p',span(s)),el('p',(text[s.status]||s.status)+' · '+(text[s.attendance.status]||s.attendance.status)));
   if(s.attendance.clockInAt!=null)detail.append(el('p','Entrata effettiva: '+punchText(s.attendance.clockInAt)));
   if(s.attendance.clockOutAt!=null)detail.append(el('p','Uscita effettiva: '+punchText(s.attendance.clockOutAt)));
   if(s.impediment)detail.append(el('p','Impedimento: '+s.impediment.reason));
   const review=s.attendance.reviewReason,explanations={
    missingClockIn:'Entrata non timbrata. L’uscita è conservata; l’orario di entrata non viene inventato.',
    missingClockOut:'Uscita non timbrata. L’entrata è conservata; non viene attribuita automaticamente la fine prevista.',
    overnightReview:'Timbrature oltre mezzanotte. Gli orari originali sono conservati; la prestazione richiede verifica.',
    dstReview:'Cambio ora solare/legale o ora ambigua. Le timbrature originali sono conservate; non si calcola un compenso automatico.',
    timeCorrectionRequired:'Gli orari al minuto richiedono verifica; nessuna durata viene inventata.',
    performanceAnnulled:'La prestazione collegata è stata annullata. Il turno e le timbrature restano nello storico.',
    performanceSaveUncertain:'Registrazione dall’esito incerto. Verifica prima di qualsiasi nuovo invio.',
    performanceNotWritten:'Tentativo non eseguito. Chiedi ai gestori di verificare e sbloccare la registrazione.'
   };
   if(explanations[review]&&(review!=='missingClockOut'||context.serverNow>=s.end))detail.append(el('p',explanations[review],'tu-box'));
   if(review==='missingPerformance'&&context.serverNow>=s.end)detail.append(el('p','Non risultano timbrature o un collegamento. Verificare anche eventuali prestazioni registrate manualmente.','tu-box'));
   const correction=s.attendance.correction;
   if(correction){const label={pending:'In attesa di verifica',approved:'Approvata',rejected:'Rifiutata'}[correction.status]||'Da verificare';detail.append(el('h4','Correzione timbrature · '+label),el('p','Orari dichiarati: '+punchText(correction.start)+' – '+punchText(correction.end)),el('p','Motivazione: '+correction.reason));if(correction.decisionReason)detail.append(el('p','Motivo del rifiuto: '+correction.decisionReason));}
   const canWrite=!busy&&!blocked&&!pending;
   const act=(label,type,extra={})=>{const b=button(label,()=>prepare(s,type,extra));b.disabled=!canWrite;detail.append(b);};
   if(s.status==='proposed'&&(manager?s.proposerRole==='staff':s.proposerRole==='manager')){act('Conferma turno','respondShift',{accept:true});act('Rifiuta turno','respondShift',{accept:false});}
   if(!manager&&s.status==='confirmed'){ 
    if((!correction||correction.status==='rejected')&&s.attendance.status==='notClocked'){act('Timbra entrata','clockIn');act('Timbra uscita senza entrata','clockOut');}
    if((!correction||correction.status==='rejected')&&s.attendance.status==='clockedIn')act('Timbra uscita','clockOut');
    if(correction?.status!=='pending'&&['draftRequired','reviewRequired'].includes(s.attendance.status)){const b=button('Visualizza bozza prestazione',()=>draft(s));b.disabled=busy;detail.append(b);}
   }
   if(s.status==='confirmed'&&['registered','reviewRequired'].includes(s.attendance.status)&&context.performanceEnabled===true){const b=button('Verifica registrazione',()=>reconcilePerformance(s));b.disabled=busy||blocked||!!pending;detail.append(b);}
   if(manager&&s.reservationState){
    detail.append(el('p',s.reservationState==='closable'?'Il precedente tentativo risulta non inviato o rifiutato prima del salvataggio.':'L’esito del precedente invio è incerto. Non avviare un’altra registrazione.'));
    if(s.reservationState==='closable'&&canWrite&&context.performanceEnabled===true){
     const f=TurniPortalTools.form('Sblocca registrazione non eseguita',v=>retireReservation(s,v.reason),'Verifica e sblocca');
     f.field('reason','Motivo dello sblocco','');detail.append(f.box);
    }
   }
   if(manager&&canWrite&&s.status==='confirmed'&&context.performanceEnabled===true&&!s.reservationState&&correction?.status!=='pending'&&!['registered','notPerformed'].includes(s.attendance.status)){
    const box=el('div',undefined,'tu-box tu-association'),label=el('label','Data della prestazione (gg/mm/aaaa)'),input=el('input');
    input.type='text';input.name='associationDate';input.inputMode='numeric';input.placeholder='gg/mm/aaaa';input.maxLength=10;input.value=TurniPortalTools.it(day(s.start));label.append(input);
    const search=button('Cerca prestazioni',()=>{try{listAssociation(s,TurniPortalTools.date(input.value));}catch(e){status.textContent='Inserisci la data nel formato gg/mm/aaaa.';}});
    const direct=el('details'),directLabel=el('label','ID della prestazione già registrata'),idInput=el('input');
    idInput.type='text';idInput.autocomplete='off';idInput.maxLength=36;directLabel.append(idInput);
    direct.append(el('summary','Ricerca per identificativo'),directLabel,button('Verifica prestazione',()=>previewAssociation(s,idInput.value.trim())));
    box.append(el('h4','Associa prestazione esistente'),el('p','Scegli una prestazione già registrata per questa collaboratrice.'),label,search,direct);
    detail.append(box);
   }
   if(canWrite)detail.append(TurniPortalTools.changes(s,context,manager,submitCommand));
   detail.append(button('Chiudi dettagli',()=>{selected=null;detail.replaceChildren();}));
  }
  function submitCommand(command){
   if(!visible()||busy||blocked||pending||!globalThis.crypto?.randomUUID)throw Error('Operazione non disponibile. Aggiorna i turni.');
   if(!window.confirm('Confermi questa operazione?'))return;
   const next={id:crypto.randomUUID(),...command};if(JSON.stringify({command:next}).length>1800)throw Error('Richiesta troppo grande: riduci il numero di fasce.');
   pendingPerson=context.personId;pending=next;send(pending);
  }
  function prepare(s,type,extra){
   if(!visible()||busy||blocked||pending||!globalThis.crypto?.randomUUID)return;
   if(!window.confirm('Confermi questa operazione sul turno di '+person(s.personId)+'?'))return;
   pendingPerson=context.personId;pending={id:crypto.randomUUID(),type,entityId:s.id,expectedRevision:s.revision,...extra};
   send(pending);
  }
  async function send(command){
   if(!visible()||busy||blocked||pending!==command)return;
   let outcome='';const seq=++epoch;busy=true;status.textContent='Verifica operazione…';controls();renderDetail();renderRequests();renderTools();
   try{
    const r=await rpc('command',{command});
    if(seq!==epoch||!visible())return;
    if(!r||r.test!==true||typeof r.ok!=='boolean')throw Error('invalid');
    if(r.ok!==true){if(r.code==='SERVICE_UNAVAILABLE'||r.code==='STORAGE_RECONCILIATION_REQUIRED')throw Error('uncertain');pending=null;outcome='Operazione non eseguita: '+({SHIFT_OVERLAP:'orari sovrapposti',STALE_REVISION:'turno modificato nel frattempo',REQUEST_CLOSED:'richiesta chiusa',AMBIGUOUS_SERIES_TIME:'ora ambigua in una ricorrenza',NONEXISTENT_SERIES_TIME:'ora inesistente in una ricorrenza'}[r.code]||'controlla i dati e i permessi')+'.';}
    else{pending=null;outcome='Operazione confermata.';}
   }catch(e){if(seq===epoch&&visible())status.textContent='Esito non confermato. Nessun nuovo comando automatico.';}
   finally{if(seq===epoch&&visible()){busy=false;blocked=true;controls();await load();if(outcome&&visible()&&data)status.textContent=outcome+' Turni aggiornati.';}}
  }
  function renderTools(){
   planning.replaceChildren();reports.replaceChildren();
   if(!data||busy)return;
   if(!blocked&&!pending)planning.append(TurniPortalTools.planning(context,manager,submitCommand));
   if(manager)planning.append(TurniPortalTools.coverage(context,data.shifts));
   const f=TurniPortalTools.form('Esporta turni e riepiloghi',v=>exportReport(v),'Prepara report');
   const from=mode==='month'?month(anchor):week(anchor),to=mode==='month'?add(nextMonth(anchor,1),-1):add(from,6);
   f.field('from','Dal (gg/mm/aaaa)',TurniPortalTools.it(from));f.field('to','Al (gg/mm/aaaa)',TurniPortalTools.it(to));
   if(manager)f.field('person','Collaboratrice',filter,[['','Tutte'],...context.people.map(p=>[p.id,p.name])]);
   f.field('status','Stato','',[['','Tutti'],['confirmed','Confermato'],['proposed','Da confermare'],['cancelled','Annullato'],['declined','Rifiutato']]);
   f.field('format','Formato','xlsx',[['xlsx','Excel'],['pdf','Anteprima PDF'],...(manager?[['anomalies','Anomalie nel periodo']]:[])]);
   reports.append(f.box);
  }
  async function exportReport(v){
   if(!visible()||busy)return;
   let filters;try{filters={from:TurniPortalTools.date(v.from),to:TurniPortalTools.date(v.to),personId:manager?v.person:context.personId,status:v.status};if(filters.from>filters.to)throw Error('period');}catch(e){status.textContent='Controlla il periodo del report.';return;}
   const seq=++epoch;busy=true;controls();renderDetail();status.textContent='Preparazione report…';
   try{
    const r=await rpc('report',filters);if(seq!==epoch||!visible())return;
    if(r?.test!==true||r.ok!==true||r.role!==role||!Array.isArray(r.data?.sheets))throw Error('report');
    const allowed=new Set(['Periodo','Calendario','Turni','Disponibilità','Riepilogo ore',...(manager?['Anomalie','Storico']:[])]);
    if(r.data.sheets.some(s=>!allowed.has(s.name)||!Array.isArray(s.rows)))throw Error('report');
    if(v.format==='xlsx'){
     const bytes=TurniExport.xlsx(r.data),url=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
     const a=el('a');a.href=url;a.download='turni-'+filters.from+'-'+filters.to+'.xlsx';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
    }else{
     const box=el('div',undefined,'tu-print');box.append(el('h3',v.format==='anomalies'?'Anomalie dei turni':'Marianna · turni'),el('p',r.data.period+' · '+r.data.person),el('p','Dati TEST. Ore approvate e liquidate non ancora collegate.'));
     const sheet=r.data.sheets.find(s=>s.name===(v.format==='anomalies'?'Anomalie':'Turni'));if(!sheet)throw Error('report');
     const table=el('table');for(const [i,row] of sheet.rows.entries()){const tr=el('tr');for(const cell of row)tr.append(el(i?'td':'th',String(cell)));table.append(tr);}box.append(table);
     const print=button('Stampa / salva in PDF',()=>{document.body.classList.add('tu-printing');try{window.print();}finally{document.body.classList.remove('tu-printing');}});box.append(print,button('Chiudi report',()=>{box.remove();}));
     reports.querySelector('.tu-print')?.remove();reports.append(box);
    }
    status.textContent='Report generato.';
   }catch(e){if(seq===epoch&&visible())status.textContent='Report non disponibile.';}
   finally{if(seq===epoch){busy=false;controls();renderDetail();}}
  }
  async function listAssociation(s,date){
   if(!manager||!visible()||busy||blocked||pending||context.performanceEnabled!==true||selected!==s.id)return;
   if(!/^\d{4}-\d{2}-\d{2}$/.test(date)){status.textContent='Scegli una data valida.';return;}
   const seq=++epoch;busy=true;controls();renderDetail();status.textContent='Ricerca prestazioni…';
   try{
    const r=await rpc('associationoptions',{shiftId:s.id,expectedRevision:s.revision,date});
    if(seq!==epoch||!visible()||selected!==s.id)return;
    const d=r?.data;
    if(r?.test!==true||r.ok!==true||r.role!==role||d?.shiftId!==s.id||d.revision!==s.revision||d.personId!==s.personId||d.date!==date||!Array.isArray(d.options)||d.options.length>20||!d.options.every(p=>p&&p.date===date&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(p.performanceId)&&['start','end','activity','state'].every(k=>typeof p[k]==='string')))throw Error('options');
    busy=false;controls();renderDetail();
    const box=detail.querySelector('.tu-association'),list=el('div',undefined,'tu-list');
    box.querySelector('input[name=associationDate]').value=TurniPortalTools.it(date);
    list.append(el('p',d.options.length?'Scegli la prestazione da verificare.':'Nessuna prestazione associabile trovata per questa data.'));
    for(const p of d.options){
     const choice=el('div',undefined,'tu-box');
     const interval=associationInterval(p);
     choice.append(el('p',interval.label+' · '+p.activity+' · '+p.state),button('Verifica '+interval.label,()=>previewAssociation(s,p.performanceId)));
     list.append(choice);
    }
    box.append(list);status.textContent='Ricerca completata. Nessun collegamento automatico.';
   }catch(e){if(seq===epoch&&visible())status.textContent='Ricerca non disponibile. Controlla data e prestazioni.';}
   finally{if(seq===epoch&&busy){busy=false;controls();if(visible())renderDetail();}}
  }
  async function previewAssociation(s,id){
   if(!manager||!visible()||busy||blocked||pending||context.performanceEnabled!==true||selected!==s.id)return;
   if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id)){status.textContent='Inserisci un identificativo prestazione valido.';return;}
   const seq=++epoch;busy=true;controls();renderDetail();status.textContent='Verifica prestazione esistente…';
   try{
    const r=await rpc('associationpreview',{shiftId:s.id,expectedRevision:s.revision,performanceId:id});
    if(seq!==epoch||!visible()||selected!==s.id)return;
    const d=r?.data;
    if(r?.test!==true||r.ok!==true||r.role!==role||d?.shiftId!==s.id||d.revision!==s.revision||d.personId!==s.personId||d.performanceId!==id||!/^[a-f0-9]{64}$/.test(d.fingerprint)||!['date','start','end','activity','state'].every(k=>typeof d[k]==='string'))throw Error('preview');
    busy=false;controls();renderDetail();
    const box=el('div',undefined,'tu-box');
    const interval=associationInterval(d);
    box.append(el('strong','Conferma associazione'),el('p',person(s.personId)+' · '+(interval.explicit?'':TurniPortalTools.it(d.date)+' · ')+interval.label),el('p',d.activity+' · '+d.state),el('p','ID: '+d.performanceId),el('p','Non verrà creata una nuova prestazione né modificata la contabilità.'));
    box.append(button('Conferma associazione',()=>associate(s,d)),button('Annulla anteprima',()=>box.remove()));
    detail.querySelector('.tu-association')?.append(box);status.textContent='Controlla i dati prima di confermare.';
   }catch(e){if(seq===epoch&&visible())status.textContent='Prestazione non associabile o da verificare. Nessuna scrittura.';}
   finally{if(seq===epoch){busy=false;controls();if(visible()&&!detail.textContent.includes('Conferma associazione'))renderDetail();}}
  }
  async function associate(s,d){
   if(!manager||!visible()||busy||blocked||pending||context.performanceEnabled!==true||selected!==s.id||!globalThis.crypto?.randomUUID||!data.shifts.some(x=>x.id===s.id&&x.revision===s.revision))return;
   if(!window.confirm('Associare la prestazione visualizzata al turno di '+person(s.personId)+' senza registrarla di nuovo?'))return;
   const seq=++epoch;busy=true;controls();renderDetail();status.textContent='Associazione in verifica…';
   let outcome='Esito da verificare. Nessun nuovo invio automatico. Controlla il turno aggiornato.';
   try{
    const r=await rpc('associate',{shiftId:s.id,expectedRevision:s.revision,performanceId:d.performanceId,fingerprint:d.fingerprint,operationId:crypto.randomUUID()});
    if(seq!==epoch||!visible())return;
    if(r?.test===true&&r.ok===true&&r.role===role&&r.data?.status==='linked')outcome='Prestazione esistente associata.';
   }catch(e){/* Readback only. No automatic resend. */}
   finally{if(seq===epoch&&visible()){busy=false;await load();if(visible()&&data)status.textContent=outcome;}}
  }
  async function retireReservation(s,reason){
   if(!manager||!visible()||busy||blocked||pending||context.performanceEnabled!==true||s.reservationState!=='closable'||selected!==s.id||!globalThis.crypto?.randomUUID)return;
   if(typeof reason!=='string'||!reason.trim()||reason.length>500){status.textContent='Inserisci il motivo dello sblocco.';return;}
   if(!window.confirm('Confermi la verifica e chiusura del tentativo non eseguito? Nessuna prestazione verrà creata o cancellata.'))return;
   const seq=++epoch;busy=true;controls();renderDetail();status.textContent='Verifica archivio…';
   let outcome='Sblocco non confermato. Verifica lo stato aggiornato prima di procedere.';
   try{
    const r=await rpc('retire',{shiftId:s.id,expectedRevision:s.revision,operationId:crypto.randomUUID(),reason:reason.trim()});
    if(seq!==epoch||!visible())return;
    if(r?.test===true&&r.ok===true&&r.role===role&&r.data?.status==='retired')outcome='Tentativo chiuso. È possibile preparare una nuova registrazione dopo verifica del turno.';
   }catch(e){/* Never retry automatically. */}
   finally{if(seq===epoch&&visible()){busy=false;await load();if(visible()&&data)status.textContent=outcome;}}
  }
  async function reconcilePerformance(s){
   if(!visible()||busy||blocked||pending||context.performanceEnabled!==true)return;
   const seq=++epoch;busy=true;controls();renderDetail();status.textContent='Verifica registrazione…';
   let outcome='Registrazione da verificare. Nessun nuovo invio.';
   try{
    const r=await rpc('reconcile',{shiftId:s.id});
    if(seq!==epoch||!visible())return;
    if(r?.test===true&&r.ok===true&&r.role===role){if(r.data?.status==='linked')outcome='Prestazione collegata.';else if(r.data?.status==='annulled')outcome='Annullamento della prestazione verificato. Il turno e le timbrature restano nello storico.';}
   }catch(e){/* do not resend */}
   finally{if(seq===epoch&&visible()){busy=false;await load();if(visible()&&data)status.textContent=outcome;}}
  }
  async function draft(s){
   if(!visible()||busy)return;
   const seq=++epoch;busy=true;controls();
   try{const r=await rpc('draft',{shiftId:s.id});if(seq!==epoch||!visible()||selected!==s.id)return;
    const d=r?.test===true&&r.ok===true&&r.role===role?r.data:null;
    detail.querySelector('.tu-draft')?.remove();const b=el('div',undefined,'tu-draft');
    b.append(el('strong','Bozza prestazione'));
    if(d?.actualInterval)b.append(el('p','Intervallo effettivo dichiarato/osservato: '+d.actualInterval.start+' – '+d.actualInterval.end+' · '+d.actualInterval.minutes+' minuti.'));
    if(d?.legacyFields)b.append(el('p',d.legacyFields.date+' · '+d.legacyFields.start+'–'+d.legacyFields.end));
    else if(d?.extendedFields)b.append(el('p','Unica prestazione: date, orari e fusi verificati, non modificabili nel modulo.'));
    else b.append(el('p',({MISSING_START:'Entrata mancante: occorre verificare l’orario effettivo.',TIME_CORRECTION_REQUIRED:'Gli orari al minuto richiedono verifica.',OVERNIGHT_REVIEW:'Prestazione oltre mezzanotte: verifica necessaria.',DST_REVIEW:'Cambio ora solare/legale: verifica necessaria.',DATE_REVIEW:'Data da verificare.'})[d?.blockReason]||'Orari da verificare o correggere.'));
    b.append(el('p',s.attendance.status==='reviewRequired'?'Verifica l’esito della registrazione prima di qualsiasi nuovo invio.':'Nessuna prestazione salvata.'));
    if(!manager&&!blocked&&!pending&&context.performanceEnabled===true&&typeof openLegacy==='function'&&d?.canSubmit===true&&d.shiftId===s.id&&d.revision===s.revision&&d.personId===context.personId&&(d.legacyFields||d.extendedFields)?.person===context.personId){
     b.append(button('Apri modulo prestazione',()=>{if(visible()&&!busy&&!blocked&&!pending&&selected===s.id&&data.shifts.some(x=>x.id===s.id&&x.revision===s.revision)){try{openLegacy(d);}catch(e){status.textContent='Modulo non disponibile. Riprova dopo aver aggiornato i turni.';}}}));
    }
    detail.append(b);
   }catch(e){if(seq===epoch&&visible())status.textContent='Bozza non disponibile.';}
   finally{if(seq===epoch){busy=false;controls();}}
  }
  // Existing portal can explicitly invalidate on revocation. A late reply
  // cannot repopulate a closed section; no polling and no auto-write.
  controls();
  return Object.freeze({enter,leave,revoke,openNotice});
 }
 return Object.freeze({mount});
})();
if(typeof module!=='undefined'&&module.exports)module.exports=TurniPortalUI;
