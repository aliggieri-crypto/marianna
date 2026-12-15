'use strict';
// Entirely synthetic standalone preview. Role switching is NOT authentication.
// No Google, network API, localStorage or real portal integration.
(()=>{
const D=TurniDomain,$=id=>document.getElementById(id);
const roster=['staff-a','staff-b'],people={'staff-a':'Collaboratrice A','staff-b':'Collaboratrice B'};
const actors={admin:{id:'demo-admin',role:'admin'},owner:{id:'demo-owner',role:'owner'},a:{id:'staff-a',role:'staff'},b:{id:'staff-b',role:'staff'}};
const NOW=Date.parse('2026-12-15T10:00:00+01:00'),today='2026-12-15',fmt=new Intl.DateTimeFormat('it-IT',{timeZone:'Europe/Rome',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}),dateFmt=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit'});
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
const time=s=>fmt.format(s.start)+' – '+fmt.format(s.end);
function renderSummary(v){
 const list=v.shifts.filter(s=>s.status==='confirmed'),current=list.filter(s=>s.start<=NOW&&NOW<s.end),up=list.filter(s=>s.start>NOW).sort((a,b)=>a.start-b.start);
 $('summary').replaceChildren();
 const card=(label,headline,sub)=>{const c=el('div',undefined,'card');append(c,el('div',label,'summary-label'),el('div',headline,'big'),el('p',sub,'muted'));$('summary').append(c);};
 card('Turno programmato in corso',current.length?current.map(title).join(' · '):'Nessuno',current.length?current.map(time).join(' · '):'Nessuna fascia programmata ora');
 card('Prossimo turno',up.length?title(up[0]):'Nessuno',up.length?display(iso(up[0].start))+' · '+time(up[0]):'Nessun turno confermato futuro');
 card(manager()?'Proposte da confermare':'I miei turni da confermare',String(v.shifts.filter(s=>s.status==='proposed').length),'Consulta il calendario per i dettagli');
}
function event(s,d){
 const b=el('button',undefined,'event '+(s.personId==='staff-b'?'b ':'')+(s.status==='proposed'?'proposed':['cancelled','declined'].includes(s.status)?'inactive':''));
 b.type='button';b.dataset.shift=s.id;b.setAttribute('aria-label',title(s)+' '+display(d)+' '+time(s)+' '+describe(s));
 append(b,el('span',title(s),'person-label'),el('small',time(s)),el('small',describe(s)),el('span',s.personId==='staff-a'?'A':'B','compact-event'));
 b.addEventListener('click',()=>{selected=s.id;renderDetail(view());});return b;
}
function renderDetail(v){
 const s=v.shifts.find(s=>s.id===selected),box=$('detail');box.replaceChildren();box.hidden=!s;
 if(!s)return;
 append(box,el('strong',title(s)),el('p',display(iso(s.start))+' · '+time(s)),el('p',describe(s),'muted'));
 const close=el('button','Chiudi dettagli');close.addEventListener('click',()=>{selected=null;box.hidden=true;});box.append(close);
}
function renderCalendar(v){
 const start=mode==='month'?weekStart(monthStart(anchor)):weekStart(anchor);
 const end=mode==='month'?shiftDay(weekStart(shiftDay(addMonth(anchor,1),-1)),7):shiftDay(start,7);
 $('period').textContent=mode==='month'?date(anchor).toLocaleDateString('it-IT',{month:'long',year:'numeric',timeZone:'UTC'}):display(start)+' – '+display(shiftDay(end,-1));
 const cal=$('calendar');cal.replaceChildren();cal.className=mode==='list'?'listview':'calendar '+mode;$('calendarHint').hidden=mode!=='month';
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
 for(const [label,type,val,key] of [['Data inizio','date',d,'day'],['Dalle','time',start,'start'],['Data fine','date',endDay,'endDay'],['Alle','time',end,'end']]){
  const l=el('label',label),input=el('input');input.type=type;input.value=val;input.required=true;input.dataset.field=key;l.append(input);row.append(l);
 }
 const remove=el('button','Rimuovi');remove.type='button';remove.addEventListener('click',()=>row.remove());row.append(remove);$('slots').append(row);
}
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
 $('todayText').textContent='Martedì 15 dicembre 2026 · orologio di prova';
 $('filterWrap').hidden=!manager();renderSummary(v);renderCalendar(v);renderAvailability(v);
}
function feedback(fn){
 try{fn();$('status').textContent='Salvato nell’anteprima. Nessun dato reale modificato.';render();}
 catch(e){$('status').textContent='Non salvato: '+({AVAILABILITY_OVERLAP:'le fasce si sovrappongono.',OUTSIDE_PERIOD:'fascia fuori dal periodo richiesto.',INVALID_INTERVAL:'controlla gli orari.',INVALID_RESPONSE:'inserisci almeno una fascia.',INVALID_PERIOD:'controlla le date.',INVALID_LOCAL_TIME:'orario inesistente o ambiguo al cambio dell’ora; scegli un’altra fascia.'}[e.code]||'controlla i dati inseriti.');}
}
$('role').addEventListener('change',()=>{selected=null;$('filter').value='';$('status').textContent='';render();});
$('filter').addEventListener('change',()=>{selected=null;renderCalendar(view());});
document.querySelectorAll('[data-mode]').forEach(b=>b.addEventListener('click',()=>{mode=b.dataset.mode;selected=null;document.querySelectorAll('[data-mode]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));renderCalendar(view());}));
for(const [id,n] of [['prev',-1],['next',1]])$(id).addEventListener('click',()=>{anchor=mode==='month'?addMonth(anchor,n):shiftDay(anchor,n*7);selected=null;renderCalendar(view());});
$('today').addEventListener('click',()=>{anchor=today;selected=null;renderCalendar(view());});
$('requestFrom').value='2026-12-21';$('requestTo').value='2026-12-27';
$('requestForm').addEventListener('submit',e=>{e.preventDefault();feedback(()=>apply(actor(),{type:'openAvailability',entityId:'request-'+(seq+1),from:$('requestFrom').value,to:$('requestTo').value,recipients:roster}));});
$('requestSelect').addEventListener('change',selectRequest);$('addSlot').addEventListener('click',()=>{const r=view().requests.find(x=>x.id===$('requestSelect').value);if(r)slotInput(r.from);});
function answer(status){
 const r=view().requests.find(x=>x.id===$('requestSelect').value);if(!r)return;
 feedback(()=>{const slots=status==='unavailable'?[]:[...$('slots').children].map(row=>{const get=k=>row.querySelector('[data-field='+k+']').value;return {start:stamp(get('day'),get('start')),end:stamp(get('endDay'),get('end'))};});apply(actor(),{type:'answerAvailability',entityId:r.id,expectedRevision:r.response.revision,status,slots});});
}
$('answerForm').addEventListener('submit',e=>{e.preventDefault();answer('available');});$('unavailable').addEventListener('click',()=>answer('unavailable'));
render();
})();
