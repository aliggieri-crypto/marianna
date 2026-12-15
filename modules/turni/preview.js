'use strict';
// Entirely synthetic standalone preview. Role switching is NOT authentication.
// No Google, network API, localStorage or real portal integration.
(()=>{
const D=TurniDomain,$=id=>document.getElementById(id);
const roster=['staff-a','staff-b'],people={'staff-a':'Collaboratrice A','staff-b':'Collaboratrice B'};
const actors={admin:{id:'demo-admin',role:'admin'},owner:{id:'demo-owner',role:'owner'},a:{id:'staff-a',role:'staff'},b:{id:'staff-b',role:'staff'}};
let NOW=Date.parse('2026-12-15T10:00:00+01:00');const today='2026-12-15',fmt=new Intl.DateTimeFormat('it-IT',{timeZone:'Europe/Rome',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}),dateFmt=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit'});
const iso=ms=>{const p=Object.fromEntries(dateFmt.formatToParts(new Date(ms)).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day;};
const date=d=>new Date(d+'T12:00:00Z'),shiftDay=(d,n)=>new Date(date(d).getTime()+n*86400000).toISOString().slice(0,10);
const display=d=>date(d).toLocaleDateString('it-IT',{weekday:'short',day:'numeric',month:'short',timeZone:'UTC'});
const weekStart=d=>shiftDay(d,-((date(d).getUTCDay()+6)%7));
const monthStart=d=>d.slice(0,7)+'-01';
const addMonth=(d,n)=>{const a=date(monthStart(d));a.setUTCMonth(a.getUTCMonth()+n);return a.toISOString().slice(0,10);};
const el=(tag,txt,cls)=>{const n=document.createElement(tag);if(txt!==undefined)n.textContent=txt;if(cls)n.className=cls;return n;};
const append=(p,...children)=>p.append(...children);
const labels={confirmed:'Confermato',proposed:'Da confermare',cancelled:'Annullato',declined:'Rifiutato',registered:'Prestazione registrata',clockedIn:'Entrata registrata',draftRequired:'Prestazione da salvare',reviewRequired:'Da verificare',notPerformed:'Non svolto'};
let state=D.empty(),seq=0,mode='week',anchor=today,selected=null;
const apply=(actor,command)=>{const r=D.apply(state,actor,{id:'demo-'+(++seq),...command},NOW,roster);state=r.state;return r.result;};
const stamp=(d,h)=>{
 const possible=['+01:00','+02:00'].map(o=>d+'T'+h+o).filter(x=>{try{D.instant(x);return true;}catch(e){return false;}});
 if(possible.length!==1)throw Object.assign(Error('Orario ambiguo o inesistente'),{code:'INVALID_LOCAL_TIME'});
 return possible[0];
};
for(const [id,personId,d,start,end,mode] of [
 ['s1','staff-a','2026-12-14','09:00','12:00','agreed'],
 ['s2','staff-a',today,'09:00','12:00','agreed'],
 ['s3','staff-b',today,'14:00','17:00','agreed'],
 ['s4','staff-a','2026-12-16','09:30','13:00','agreed'],
 ['s5','staff-b','2026-12-17','10:00','13:00','proposed'],
 ['s6','staff-b','2026-12-18','09:00','12:00','agreed'],
 ['s7','staff-a','2026-12-21','09:00','12:00','agreed']
])apply(actors.admin,{type:'createShift',entityId:id,personId,start:stamp(d,start),end:stamp(d,end),mode});
apply(actors.a,{type:'clockIn',entityId:'s2',expectedRevision:1});
apply(actors.admin,{type:'openAvailability',entityId:'r1',from:'2026-12-21',to:'2026-12-27',recipients:roster});
apply(actors.b,{type:'answerAvailability',entityId:'r1',expectedRevision:0,status:'available',slots:[{start:stamp('2026-12-22','09:00'),end:stamp('2026-12-22','12:00')}]});
const actor=()=>actors[$('role').value],manager=()=>actor().role!=='staff',view=()=>D.view(state,actor(),roster);
const describe=s=>{const a=manager()?D.attendanceView(s):s.attendance;return s.status!=='confirmed'?labels[s.status]:labels[a.status]||labels.confirmed;};
const title=s=>people[s.personId]||'Collaboratrice';
const italian=d=>d.split('-').reverse().join('/');
function parseDay(v){const m=/^(\d{2})\/(\d{2})\/(\d{4})$/.exec(v.trim());if(!m)throw Object.assign(Error('Data'),{code:'INVALID_DATE'});return m[3]+'-'+m[2]+'-'+m[1];}
const spanText=s=>italian(iso(s.start))+' '+fmt.format(s.start)+' – '+italian(iso(s.end))+' '+fmt.format(s.end);
const freshId=prefix=>prefix+'-'+(seq+1);
const attendance=s=>manager()?D.attendanceView(s):s.attendance;
const time=s=>fmt.format(s.start)+' – '+fmt.format(s.end);
function renderSummary(v){
 const list=v.shifts.filter(s=>s.status==='confirmed'),current=list.filter(s=>s.start<=NOW&&NOW<s.end),up=list.filter(s=>s.start>NOW).sort((a,b)=>a.start-b.start);
 $('summary').replaceChildren();
 const card=(label,headline,sub)=>{const c=el('div',undefined,'card');append(c,el('div',label,'summary-label'),el('div',headline,'big'),el('p',sub,'muted'));$('summary').append(c);};
 card('Turno programmato in corso',current.length?current.map(title).join(' · '):'Nessuno',current.length?current.map(time).join(' · '):'Nessuna fascia programmata ora');
 card('Prossimo turno',up.length?title(up[0]):'Nessuno',up.length?display(iso(up[0].start))+' · '+time(up[0]):'Nessun turno confermato futuro');
 function shortcut(s,index,label){if(!s)return;const b=el('button',label);b.type='button';b.addEventListener('click',()=>{selected=s.id;anchor=iso(s.start);$('filter').value='';renderCalendar(view());$('detail').scrollIntoView({block:'nearest'});$('detail').focus();});$('summary').children[index].append(b);}
 shortcut(current[0],0,manager()?'Apri turno in corso':'Apri timbratura');
 shortcut(up[0],1,'Apri prossimo turno');
 card(manager()?'Proposte da confermare':'I miei turni da confermare',String(v.shifts.filter(s=>s.status==='proposed').length),'Consulta il calendario per i dettagli');
}
function event(s,d){
 const b=el('button',undefined,'event '+(s.personId==='staff-b'?'b ':'')+(s.status==='proposed'?'proposed':['cancelled','declined'].includes(s.status)?'inactive':''));
 b.type='button';b.dataset.shift=s.id;b.setAttribute('aria-label',title(s)+' '+display(d)+' '+time(s)+' '+describe(s));
 append(b,el('span',title(s),'person-label'),el('small',time(s)),el('small',describe(s)),el('span',s.personId==='staff-a'?'A':'B','compact-event'));
 b.addEventListener('click',()=>{selected=s.id;$('detailStatus').textContent='';renderDetail(view());$('detail').scrollIntoView({block:'nearest'});});return b;
}
function renderDetail(v){
 const s=v.shifts.find(s=>s.id===selected),box=$('detail');box.replaceChildren();box.hidden=!s;box.tabIndex=-1;
 if(!s)return;
 append(box,el('strong',title(s)),el('p',spanText(s)),el('p',describe(s),'muted'));
 const att=attendance(s);
 if(s.impediment){box.append(el('p','Impedimento segnalato: '+s.impediment.reason));if(s.impediment.alternative)box.append(el('p','Alternativa: '+spanText(s.impediment.alternative),'muted'));}
 if(att.clockInAt!==null)box.append(el('p','Entrata effettiva: '+italian(iso(att.clockInAt))+' '+fmt.format(att.clockInAt)));
 if(att.clockOutAt!==null)box.append(el('p','Uscita effettiva: '+italian(iso(att.clockOutAt))+' '+fmt.format(att.clockOutAt)));
 const actions=el('div',undefined,'toolbar');box.append(actions);
 const command=(type,extra={})=>feedback(()=>apply(actor(),{type,entityId:s.id,expectedRevision:s.revision,...extra}),'detailStatus');
 function action(label,fn,primary=false){const b=el('button',label,primary?'primary':undefined);b.type='button';b.addEventListener('click',fn);actions.append(b);}
 function formBlock(heading,fields,submitLabel,onSubmit){
  box.querySelector('.form-block')?.remove();
  const form=el('form',undefined,'form-block'),grid=el('div',undefined,'fields'),controls={};
  form.append(el('h3',heading));form.append(grid);
  for(const field of fields){
   const l=el('label',field.label),input=el(field.options?'select':'input');input.name=field.name;
   if(field.options){for(const [value,name] of field.options){const o=el('option',name);o.value=value;input.append(o);}}
   else{input.type='text';if(field.max)input.maxLength=field.max;}
   input.value=field.value||'';input.required=field.required!==false;
   l.append(input);grid.append(l);controls[field.name]=input;
  }
  const bar=el('div',undefined,'toolbar'),save=el('button',submitLabel,'primary'),back=el('button','Indietro');save.type='submit';back.type='button';back.addEventListener('click',()=>form.remove());append(bar,save,back);form.append(bar);
  form.addEventListener('submit',e=>{e.preventDefault();onSubmit(Object.fromEntries(Object.entries(controls).map(([k,v])=>[k,v.value])));});box.append(form);
 }
 const reason={name:'reason',label:'Motivazione',max:500};
 const intervalFields=[
  {name:'day',label:'Data inizio (gg/mm/aaaa)',value:italian(iso(s.start))},
  {name:'start',label:'Dalle (hh:mm)',value:fmt.format(s.start)},
  {name:'endDay',label:'Data fine (gg/mm/aaaa)',value:italian(iso(s.end))},
  {name:'end',label:'Alle (hh:mm)',value:fmt.format(s.end)}
 ];
 const spanFrom=f=>({start:stamp(parseDay(f.day),f.start),end:stamp(parseDay(f.endDay),f.end)});
 const canRespond=s.status==='proposed'&&(manager()?s.proposerRole==='staff':s.proposerRole==='manager');
 if(canRespond){action('Conferma turno',()=>command('respondShift',{accept:true}),true);action('Rifiuta turno',()=>command('respondShift',{accept:false}));}
 if(manager()){
  const changeable=att.status==='notClocked'&&!s.noService&&!s.performance;
  if(s.status==='proposed'||s.status==='confirmed'&&changeable){
   action(s.status==='proposed'?'Ritira proposta':'Annulla turno',()=>formBlock('Motivazione annullamento',[reason],'Conferma annullamento',f=>command('cancelShift',{reason:f.reason})));
  }
  if(s.status==='confirmed'&&changeable&&NOW<s.start){
   action('Modifica o sostituisci',()=>formBlock('Modifica del turno',[
    {name:'person',label:'Collaboratrice',options:Object.entries(people),value:s.personId},...intervalFields,
    {name:'mode',label:'Conferma',options:[['proposed','Richiede nuova conferma'],['agreed','Già concordata']],value:'proposed'},reason
   ],'Salva modifica',f=>feedback(()=>{
    const replacementId=freshId('change');
    apply(actor(),{type:f.mode==='agreed'?'replaceAgreedShift':'proposeShiftChange',entityId:s.id,expectedRevision:s.revision,replacementId,personId:f.person,...spanFrom(f),reason:f.reason});
    selected=replacementId;
   },'detailStatus')));
  }
  if(s.status==='confirmed'&&NOW>=s.end&&att.status!=='registered'){
   action(att.status==='notPerformed'?'Riapri verifica':'Indica turno non svolto',()=>formBlock('Motivazione della verifica',[reason],'Salva esito',f=>command(att.status==='notPerformed'?'reopenReview':'resolveNoService',{reason:f.reason})));
  }
  const requests=v.requests.filter(r=>r.status!=='cancelled'&&r.from<=iso(s.start)&&r.to>=iso(s.end-1));
  if(requests.length){
   const label=el('label','Disponibilità rispetto alla richiesta: '),select=el('select'),result=el('p',undefined,'muted');
   select.setAttribute('aria-label','Richiesta per verifica disponibilità');
   for(const r of requests){const o=el('option',display(r.from)+' – '+display(r.to));o.value=r.id;select.append(o);}
   const refresh=()=>{const value=D.planningIndicators(state,actor(),s.id,select.value,roster).availability;result.textContent='Disponibilità: '+({full:'completa',partial:'parziale',outside:'fuori fascia',unknown:'non comunicata'}[value]||'non comunicata');};
   label.append(select);box.append(label,result);select.addEventListener('change',refresh);refresh();
  }
  const indicators=D.planningIndicators(state,actor(),s.id,null,roster);
  if(indicators.concurrent.length)box.append(el('p','Compresenza programmata: '+indicators.concurrent.map(x=>people[x.personId]+' '+time(x)).join(' · ')));
  if(s.status==='confirmed'&&att.status!=='registered'&&att.status!=='notPerformed')box.append(el('p','L’inserimento manuale e il collegamento della prestazione avverranno nel modulo prestazioni esistente. Non attivi in questa anteprima.','muted'));
 }else if(s.status==='confirmed'&&!['registered','notPerformed'].includes(att.status)){
  if(att.status==='notClocked'){action('Timbra entrata',()=>command('clockIn'),true);action('Timbra uscita senza entrata',()=>command('clockOut'));}
  if(att.status==='clockedIn')action('Timbra uscita',()=>command('clockOut'),true);
  if(att.status==='draftRequired'||att.status==='reviewRequired'){
   if(att.clockOutAt!==null){
    const draft=D.performanceDraft(state,actor(),s.id,roster),panel=el('div',undefined,'draft');
    append(panel,el('h3','Bozza della prestazione'),el('p','Dalle: '+(draft.proposedStart===null?'Da indicare':italian(iso(draft.proposedStart))+' '+fmt.format(draft.proposedStart))),el('p','Alle: '+italian(iso(draft.proposedEnd))+' '+fmt.format(draft.proposedEnd)));
    if(draft.requiresTimeCorrection)panel.append(el('p','Completa o correggi gli orari nel modulo prestazioni.'));
    panel.append(el('p','Il modulo prestazioni esistente non è ancora collegato: questa bozza non crea compensi né registrazioni.','muted'));box.append(panel);
   }
  }
  if(NOW<s.end&&att.status==='notClocked')action('Segnala impedimento',()=>formBlock('Comunica impedimento',[reason,...intervalFields.map(x=>({...x,label:'Alternativa facoltativa · '+x.label,value:'',required:false}))],'Invia segnalazione di prova',f=>feedback(()=>{
   const alternative=[f.day,f.start,f.endDay,f.end].some(Boolean)?spanFrom(f):null;
   apply(actor(),{type:'reportImpediment',entityId:s.id,expectedRevision:s.revision,reason:f.reason,alternative});
  },'detailStatus')));
 }
 action('Chiudi dettagli',()=>{selected=null;box.hidden=true;$('detailStatus').textContent='';});
}
function renderCalendar(v){
 const start=mode==='month'?weekStart(monthStart(anchor)):weekStart(anchor);
 const end=mode==='month'?shiftDay(weekStart(shiftDay(addMonth(anchor,1),-1)),7):shiftDay(start,7);
 $('period').textContent=mode==='month'?date(anchor).toLocaleDateString('it-IT',{month:'long',year:'numeric',timeZone:'UTC'}):display(start)+' – '+display(shiftDay(end,-1));
 const cal=$('calendar');cal.replaceChildren();cal.className=mode==='list'?'listview':'calendar '+mode;$('calendarHint').hidden=mode!=='month';$('calendarWeekdays').hidden=mode!=='month';
 const rows=v.shifts.filter(s=>!manager()||!$('filter').value||s.personId===$('filter').value).sort((a,b)=>a.start-b.start);
 if(mode==='list'){
  const subset=rows.filter(s=>iso(s.end-1)>=start&&iso(s.start)<end);
  if(!subset.length)cal.append(el('p','Nessun turno in questo periodo.','muted'));
  for(const s of subset){const item=event(s,iso(s.start));item.prepend(el('small',display(iso(s.start))));cal.append(item);}
 }else for(let d=start;d<end;d=shiftDay(d,1)){
  const day=el('div',undefined,'day'+(d===today?' today':'')+(mode==='month'&&d.slice(0,7)!==anchor.slice(0,7)?' outside':''));
  day.dataset.day=d;const head=el('h4');append(head,el('span',display(d),'full-day'),el('span',String(Number(d.slice(-2))),'compact-day'));head.setAttribute('aria-label',display(d));day.append(head);
  for(const s of rows.filter(s=>iso(s.start)<=d&&iso(s.end-1)>=d))day.append(event(s,d));
  cal.append(day);
 }
 renderDetail(v);
}
function slotInput(d='2026-12-21',start='09:00',end='12:00',endDay=d){
 const row=el('div',undefined,'slot');
 for(const [label,type,val,key] of [['Data inizio (gg/mm/aaaa)','date',d,'day'],['Dalle (hh:mm)','time',start,'start'],['Data fine (gg/mm/aaaa)','date',endDay,'endDay'],['Alle (hh:mm)','time',end,'end']]){
  const l=el('label',label),input=el('input');input.type='text';input.value=type==='date'?italian(val):val;input.placeholder=type==='date'?'gg/mm/aaaa':'hh:mm';input.required=true;input.dataset.field=key;l.append(input);row.append(l);
 }
 const remove=el('button','Rimuovi');remove.type='button';remove.addEventListener('click',()=>row.remove());row.append(remove);$('slots').append(row);
}
function resetCreate(){for(const [id,value] of Object.entries({createDay:'19/12/2026',createEndDay:'19/12/2026',createStart:'09:00',createEnd:'12:00',createPerson:'staff-a',createMode:'agreed',repeatCount:'1',skipWeeks:''}))$(id).value=value;}
function selectRequest(){
 $('slots').replaceChildren();
 const req=view().requests.find(r=>r.id===$('requestSelect').value);
 if(!req)return;
 for(const s of req.response.slots)slotInput(iso(s.start),fmt.format(s.start),fmt.format(s.end),iso(s.end));
 if(!req.response.slots.length)slotInput(req.from);
}
function renderAvailability(v){
 const box=$('availability');box.replaceChildren();
 if(!v.requests.length)box.append(el('p','Nessuna richiesta di disponibilità.','muted'));
 for(const r of v.requests){
  const entry=el('div',undefined,'availability-entry');entry.append(el('strong',display(r.from)+' – '+display(r.to)));
  for(const a of manager()?r.responses:[r.response]){
   const label={pending:'In attesa',available:'Disponibile',unavailable:'Non disponibile'}[a.status];
   const p=el('p',people[a.personId]+' · '+label);entry.append(p);
   for(const s of a.slots)entry.append(el('div',display(iso(s.start))+' · '+time(s),'muted'));
  }
  box.append(entry);
 }
 $('requestForm').hidden=!manager();$('answerForm').hidden=manager();
 if(!manager()){
  const prev=$('requestSelect').value;$('requestSelect').replaceChildren();
  for(const r of v.requests.filter(r=>r.status==='open')){const o=el('option',display(r.from)+' – '+display(r.to));o.value=r.id;$('requestSelect').append(o);}
  if([...$('requestSelect').options].some(o=>o.value===prev))$('requestSelect').value=prev;
  $('answerForm').hidden=!$('requestSelect').options.length;selectRequest();
 }
}
function render(){
 const v=view();
 $('heading').textContent=manager()?'Gestione turni':'I miei turni';$('roleLabel').textContent=manager()?actor().role==='admin'?'Area amministratori':'Portale Marianna':people[actor().id];
 $('todayText').textContent=italian(iso(NOW))+' · '+fmt.format(NOW)+' · orologio di prova';
 $('createToggle').textContent=manager()?'Nuovo turno':'Proponi un turno';$('createPersonWrap').hidden=!manager();$('createModeWrap').hidden=!manager();$('repeatWrap').hidden=!manager();$('skipWrap').hidden=!manager();$('createSubmit').textContent=manager()?'Salva turno':'Invia proposta di prova';$('coverageCard').hidden=!manager();$('reviewCard').hidden=!manager();renderReviews();
 $('exportPersonWrap').hidden=!manager();$('exportPerson').disabled=!manager();$('filterWrap').hidden=!manager();for(const id of ['createPerson','createMode','repeatCount','skipWeeks'])$(id).disabled=!manager();$('coverageResult').textContent='';renderSummary(v);renderCalendar(v);renderAvailability(v);
}
function feedback(fn,target='status'){
 try{fn();$(target).textContent='Salvato nell’anteprima. Nessun dato reale modificato.';render();}
 catch(e){$(target).textContent='Non salvato: '+({AVAILABILITY_OVERLAP:'le fasce si sovrappongono.',OUTSIDE_PERIOD:'fascia fuori dal periodo richiesto.',INVALID_INTERVAL:'controlla gli orari.',INVALID_RESPONSE:'inserisci almeno una fascia.',INVALID_PERIOD:'controlla le date.',INVALID_DATE:'inserisci una data valida (gg/mm/aaaa).',SHIFT_OVERLAP:'esiste già un turno sovrapposto per questa collaboratrice.',CHANGE_PENDING:'ritira prima la proposta di modifica pendente.',STALE_CHANGE:'il turno originale è cambiato; occorre una nuova proposta.',INVALID_CLOCK_ORDER:'avanza l’orologio di prova prima di timbrare l’uscita.',INVALID_SERIES_EXCEPTION:'controlla le settimane da saltare.',AMBIGUOUS_SERIES_TIME:'la ricorrenza incontra un orario ambiguo: escludi la settimana interessata.',NONEXISTENT_SERIES_TIME:'la ricorrenza incontra un orario inesistente: escludi la settimana interessata.',INVALID_LOCAL_TIME:'orario inesistente o ambiguo al cambio dell’ora; scegli un’altra fascia.'}[e.code]||'controlla i dati inseriti.');}
}
function toggleCreate(open){$('createForm').hidden=!open;$('createToggle').setAttribute('aria-expanded',String(open));}
$('createToggle').addEventListener('click',()=>toggleCreate($('createForm').hidden));
$('role').addEventListener('change',()=>{toggleCreate(false);resetCreate();selected=null;$('filter').value='';for(const id of ['status','createStatus','detailStatus','coverageResult','exportStatus'])$(id).textContent='';render();});
$('filter').addEventListener('change',()=>{selected=null;renderCalendar(view());});
document.querySelectorAll('[data-mode]').forEach(b=>b.addEventListener('click',()=>{mode=b.dataset.mode;selected=null;document.querySelectorAll('[data-mode]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));renderCalendar(view());}));
for(const [id,n] of [['prev',-1],['next',1]])$(id).addEventListener('click',()=>{anchor=mode==='month'?addMonth(anchor,n):shiftDay(anchor,n*7);selected=null;renderCalendar(view());});
$('today').addEventListener('click',()=>{anchor=today;selected=null;renderCalendar(view());});
$('requestFrom').value='21/12/2026';$('requestTo').value='27/12/2026';
$('requestForm').addEventListener('submit',e=>{e.preventDefault();feedback(()=>apply(actor(),{type:'openAvailability',entityId:'request-'+(seq+1),from:parseDay($('requestFrom').value),to:parseDay($('requestTo').value),recipients:roster}));});
$('requestSelect').addEventListener('change',selectRequest);$('addSlot').addEventListener('click',()=>{const r=view().requests.find(x=>x.id===$('requestSelect').value);if(r)slotInput(r.from);});
function answer(status){
 const r=view().requests.find(x=>x.id===$('requestSelect').value);if(!r)return;
 feedback(()=>{const slots=status==='unavailable'?[]:[...$('slots').children].map(row=>{const get=k=>row.querySelector('[data-field='+k+']').value;return {start:stamp(parseDay(get('day')),get('start')),end:stamp(parseDay(get('endDay')),get('end'))};});apply(actor(),{type:'answerAvailability',entityId:r.id,expectedRevision:r.response.revision,status,slots});});
}
$('answerForm').addEventListener('submit',e=>{e.preventDefault();answer('available');});$('unavailable').addEventListener('click',()=>answer('unavailable'));
function renderReviews(){
 const box=$('reviews');box.replaceChildren();if(!manager())return;
 const plan=D.notificationPlan(state,NOW,{reminderMinutes:60,graceMinutes:30,activeFrom:Date.parse('2026-12-01T00:00:00Z')},['demo-admin'],roster);
 if(!plan.reviews.length)box.append(el('p','Nessun turno da verificare.','muted'));
 const reasons={missingPerformance:'Prestazione mancante',missingClockOut:'Uscita non timbrata',draftNotSaved:'Bozza non salvata',performanceAnnulled:'Prestazione annullata'};
 for(const review of plan.reviews){
  const shift=view().shifts.find(s=>s.id===review.shiftId);if(!shift)continue;
  const row=el('div',undefined,'review-row');append(row,el('strong',title(shift)),el('p',spanText(shift)+' · '+reasons[review.reason]));
  const b=el('button','Esamina turno');b.addEventListener('click',()=>{selected=shift.id;anchor=iso(shift.start);$('filter').value='';renderCalendar(view());$('detail').scrollIntoView({block:'nearest'});});row.append(b);box.append(row);
 }
}
for(const [id,value] of Object.entries({createDay:'19/12/2026',createEndDay:'19/12/2026',createStart:'09:00',createEnd:'12:00',needDay:'15/12/2026',needEndDay:'15/12/2026',needStart:'09:00',needEnd:'17:00'}))$(id).value=value;
$('advanceClock').addEventListener('click',()=>{NOW+=15*60000;render();});
$('createForm').addEventListener('submit',e=>{e.preventDefault();feedback(()=>{
 const start=stamp(parseDay($('createDay').value),$('createStart').value),end=stamp(parseDay($('createEndDay').value),$('createEnd').value),personId=manager()?$('createPerson').value:actor().id,mode=manager()?$('createMode').value:'proposed';
 const count=manager()?Number($('repeatCount').value):1;
 const skip=manager()&&$('skipWeeks').value.trim()?$('skipWeeks').value.split(',').map(x=>Number(x.trim())-1):[];
 const entityId=freshId('turno');
 const result=count===1&&!skip.length?apply(actor(),{type:'createShift',entityId,personId,start,end,mode}):apply(actor(),{type:'createWeeklySeries',entityId,personId,start,end,mode,count,skip,choices:[]});
 selected=result.shiftIds?result.shiftIds[0]:entityId;anchor=iso(view().shifts.find(s=>s.id===selected).start);$('filter').value='';
},'createStatus');});
$('coverageForm').addEventListener('submit',e=>{e.preventDefault();
 const box=$('coverageResult');box.replaceChildren();
 try{const result=D.coverage(state,actor(),[{start:stamp(parseDay($('needDay').value),$('needStart').value),end:stamp(parseDay($('needEndDay').value),$('needEnd').value),minimum:Number($('needMin').value)}],roster)[0];
 if(!result.gaps.length)box.append(el('p','Fascia coperta dai turni confermati.'));
 for(const gap of result.gaps)box.append(el('p',spanText(gap)+' · Mancano '+gap.missing+' collaboratrici.'));
 }catch(e){box.append(el('p','Controlla la fascia richiesta.'));}
});
function exportPeriod(){
 const from=mode==='month'?monthStart(anchor):weekStart(anchor);
 const to=mode==='month'?shiftDay(addMonth(anchor,1),-1):shiftDay(from,6);
 $('exportFrom').value=italian(from);$('exportTo').value=italian(to);
 $('exportPerson').value=manager()?$('filter').value:'';
}
function exportReport(){
 return TurniExport.report(D,state,actor(),roster,people,{from:parseDay($('exportFrom').value),to:parseDay($('exportTo').value),personId:manager()?$('exportPerson').value:actor().id,status:$('exportState').value},NOW);
}
function downloadExcel(){
 try{
  const report=exportReport(),bytes=TurniExport.xlsx(report);
  const url=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
  const link=el('a');link.href=url;link.download='turni-anteprima.xlsx';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  $('exportStatus').textContent='Excel generato: '+report.rows.length+' turni. Dati di prova.';
 }catch(e){$('exportStatus').textContent='Esportazione non riuscita: controlla il periodo e i filtri.';}
}
function showPrint(){
 try{
  const r=exportReport(),box=$('printContent');box.replaceChildren();
  append(box,el('h2','Marianna · Turni','print-title'),el('p',r.period+' · '+r.person+' · '+r.status),el('p','Generato il '+r.generated+' · Anteprima DEV, dati fittizi','print-note'));
  const table=el('table',undefined,'print-table'),head=el('thead'),header=el('tr');
  for(const name of ['Collaboratrice','Inizio previsto','Fine prevista','Stato','Esito','Entrata effettiva','Uscita effettiva']){const h=el('th',name);h.scope='col';header.append(h);}
  head.append(header);table.append(head);const body=el('tbody');
  for(const row of r.rows){const tr=el('tr');for(const v of [row.person,row.startText,row.endText,row.status,row.attendance,row.clockIn||'—',row.clockOut||'—'])tr.append(el('td',v));body.append(tr);}
  table.append(body);box.append(table);
  if(!r.rows.length)box.append(el('p','Nessun turno corrispondente ai filtri.'));
  box.append(el('p','Turni inclusi per intero se intersecano il periodo. Gli orari effettivi non attestano ore approvate o liquidate. Fuso Europe/Rome.','print-note'));
  $('printPanel').hidden=false;document.body.classList.add('print-active');$('printNow').focus();window.scrollTo(0,0);
 }catch(e){$('exportStatus').textContent='Esportazione non riuscita: controlla il periodo e i filtri.';}
}
$('exportForm').addEventListener('submit',e=>e.preventDefault());
$('exportPeriod').addEventListener('click',exportPeriod);
$('excelDownload').addEventListener('click',downloadExcel);
$('pdfPreview').addEventListener('click',showPrint);
$('printNow').addEventListener('click',()=>window.print());
$('printClose').addEventListener('click',()=>{document.body.classList.remove('print-active');$('printPanel').hidden=true;$('printContent').replaceChildren();$('pdfPreview').focus();});
exportPeriod();
render();
})();
