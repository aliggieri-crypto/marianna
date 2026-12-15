'use strict';
// Portable report model. Caller must supply authenticated actor/roster in
// production. Browser demo uses synthetic identities only.
const TurniExport=(()=>{
 const fail=code=>{throw Object.assign(Error(code),{code});};
 const check=(v,code)=>{if(!v)fail(code);};
 const df=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit'});
 const tf=new Intl.DateTimeFormat('it-IT',{timeZone:'Europe/Rome',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 const day=ms=>{const p=Object.fromEntries(df.formatToParts(new Date(ms)).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day;};
 const date=d=>{check(typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d),'INVALID_PERIOD');const ms=Date.parse(d+'T00:00:00Z');check(Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===d,'INVALID_PERIOD');return ms;};
 const it=d=>d.split('-').reverse().join('/');
 const instant=ms=>ms==null?'':it(day(ms))+' '+tf.format(ms);
 const statuses={confirmed:'Confermato',proposed:'Da confermare',cancelled:'Annullato',declined:'Rifiutato'};
 const attendance={notClocked:'Non timbrato',clockedIn:'Entrata registrata',draftRequired:'Bozza da salvare',registered:'Prestazione registrata',reviewRequired:'Da verificare',notPerformed:'Non svolto'};
 const reasons={attendanceCorrectionPending:'Correzione timbrature in attesa di verifica',missingPerformance:'Turno senza timbrature o collegamento',missingClockOut:'Uscita non timbrata',missingClockIn:'Entrata non timbrata',timeCorrectionRequired:'Orari effettivi da verificare',overnightReview:'Prestazione oltre mezzanotte da verificare',dstReview:'Cambio ora / orario ambiguo da verificare',draftNotSaved:'Bozza non salvata',performanceAnnulled:'Prestazione collegata annullata',performanceSaveUncertain:'Esito registrazione incerto',performanceNotWritten:'Tentativo non eseguito da sbloccare'};
 function report(D,state,actor,roster,people,filters,now){
  const v=D.view(state,actor,roster),manager=actor.role!=='staff';
  check(filters&&date(filters.from)<=date(filters.to)&&date(filters.to)-date(filters.from)<=365*86400000,'INVALID_PERIOD');
  check(Number.isSafeInteger(now)&&Number.isFinite(new Date(now).getTime()),'INVALID_CLOCK');
  const person=filters.personId||'',status=filters.status||'';
  check(!person||roster.includes(person),'INVALID_FILTER');
  check(manager||!person||person===actor.id,'FORBIDDEN');
  check(!status||Object.hasOwn(statuses,status),'INVALID_FILTER');
  const name=id=>typeof people[id]==='string'?people[id]:id;
  const inPeriod=s=>day(s.start)<=filters.to&&day(s.end-1)>=filters.from;
  const own=id=>manager?(!person||id===person):id===actor.id;
  const rows=v.shifts.filter(s=>own(s.personId)&&inPeriod(s)&&(!status||s.status===status))
    .sort((a,b)=>a.start-b.start||a.id.localeCompare(b.id)).map(s=>{
      const a=manager?D.attendanceView(s):s.attendance;
      return {id:s.id,personId:s.personId,person:name(s.personId),start:s.start,end:s.end,
        startText:instant(s.start),endText:instant(s.end),status:statuses[s.status],statusKey:s.status,
        attendance:attendance[a.status]||a.status,reviewReason:a.reviewReason||null,correctionStatus:a.correction?.status||'',declaredStart:a.correction?.status==='approved'?instant(a.correction.start):'',declaredEnd:a.correction?.status==='approved'?instant(a.correction.end):'',declaredMinutes:a.correction?.status==='approved'?(a.correction.end-a.correction.start)/60000:null,clockIn:instant(a.clockInAt),clockOut:instant(a.clockOutAt),
        plannedMinutes:s.status==='confirmed'?(s.end-s.start)/60000:0,
        clockedMinutes:a.clockInAt!=null&&a.clockOutAt!=null&&a.clockOutAt>a.clockInAt?(a.clockOutAt-a.clockInAt)/60000:null};
    });
  const ids=new Set(rows.map(r=>r.id));
  const availabilityRows=[];
  for(const request of v.requests){
   if(request.from>filters.to||request.to<filters.from)continue;
   for(const a of manager?request.responses:[request.response]){
    if(!own(a.personId))continue;
    const label={available:'Disponibile',unavailable:'Non disponibile',pending:'In attesa'}[a.status];
    const slots=a.slots.filter(inPeriod);
    if(!slots.length)availabilityRows.push([name(a.personId),it(request.from),it(request.to),label,'','']);
    else for(const s of slots)availabilityRows.push([name(a.personId),it(request.from),it(request.to),label,instant(s.start),instant(s.end)]);
   }
  }
  const totals=new Map();
  for(const r of rows){
   const t=totals.get(r.personId)||{name:r.person,planned:0,clocked:0,complete:0};
   t.planned+=r.plannedMinutes;
   if(r.clockedMinutes!==null){t.clocked+=r.clockedMinutes;t.complete++;}
   totals.set(r.personId,t);
  }
  // These are elapsed-time observations, not payable or approved hours.
  const summary=[...totals.values()].map(t=>[t.name,t.planned/60,t.complete?t.clocked/60:'',t.complete,'Non disponibile','Non disponibile']);
  const reviews=(manager?rows:[]).filter(r=>r.statusKey==='confirmed'&&now>=r.end+30*60000&&!['Prestazione registrata','Non svolto'].includes(r.attendance))
   .map(r=>[r.person,r.startText,r.endText,reasons[r.reviewReason]||'Verifica richiesta']);
  // Minimal history only for already-authorized selected shifts. No raw
  // snapshots, reasons, actor identity, receipt, performance ID or roster.
  const history=[];
  const eventLabels={shiftCreated:'Creazione',shiftResponded:'Risposta alla proposta',shiftChangeProposed:'Proposta modifica',shiftCancelled:'Annullamento',shiftReplaced:'Sostituzione',impedimentReported:'Impedimento',clockedIn:'Entrata',clockedOut:'Uscita',attendanceCorrectionRequested:'Richiesta correzione timbrature',attendanceCorrectionApproved:'Correzione timbrature approvata',attendanceCorrectionRejected:'Correzione timbrature rifiutata',performanceSaveReserved:'Riserva registrazione prestazione',armPerformanceSave:'Autorizzazione tentativo registrazione',markPerformanceNotWritten:'Tentativo rifiutato prima del salvataggio',retirePerformanceSave:'Chiusura tentativo non eseguito',performanceLinked:'Collegamento prestazione',performanceLinkAnnulled:'Annullamento collegamento',resolveNoService:'Turno non svolto',reopenReview:'Riapertura verifica',weeklySeriesCreated:'Creazione ricorrenza'};
  const byId=new Map(rows.map(r=>[r.id,r]));
  for(const e of manager?state.journal:[]){
   const affected=new Set([e.entityId,e.replacement?.id,e.originalAfter?.id,...(Array.isArray(e.next)?e.next.map(r=>r.id):[])]);
   for(const id of affected)if(ids.has(id)&&eventLabels[e.kind])history.push([byId.get(id).person,byId.get(id).startText,instant(Date.parse(e.at)),eventLabels[e.kind]]);
  }
  const sheets=[
   {name:'Periodo',rows:[['Marianna - Turni'],['Dal',it(filters.from)],['Al',it(filters.to)],['Collaboratrice',manager?(person?name(person):'Tutte'):name(actor.id)],['Stato',status?statuses[status]:'Tutti'],['Generato',instant(now)],['Nota','Turni che intersecano il periodo; orari completi, fuso Europe/Rome. Ore timbrate non equivalgono a ore liquidabili. Dati contabili non collegati.']]},
   {name:'Calendario',rows:[['Data inizio','Collaboratrice','Inizio previsto','Fine prevista','Stato','Esito'],...rows.map(r=>[it(day(r.start)),r.person,r.startText,r.endText,r.status,r.attendance])]},
   {name:'Turni',rows:[['Collaboratrice','Inizio previsto','Fine prevista','Stato','Esito','Entrata effettiva','Uscita effettiva','Ore programmate confermate','Ore timbrate','Inizio dichiarato approvato','Fine dichiarata approvata','Ore dichiarate approvate'],...rows.map(r=>[r.person,r.startText,r.endText,r.status,r.attendance,r.clockIn,r.clockOut,r.plannedMinutes/60,r.clockedMinutes===null?'':r.clockedMinutes/60,r.declaredStart,r.declaredEnd,r.declaredMinutes===null?'':r.declaredMinutes/60])]},
   {name:'Disponibilità',rows:[['Collaboratrice','Richiesta dal','Richiesta al','Risposta','Dalle','Alle'],...availabilityRows]},
   {name:'Riepilogo ore',rows:[['Collaboratrice','Ore programmate confermate','Ore timbrate','Timbrature complete','Ore approvate','Ore liquidate'],...summary]},
   {name:'Anomalie',rows:[['Collaboratrice','Inizio previsto','Fine prevista','Motivo'],...reviews]},
   {name:'Storico',rows:[['Collaboratrice','Turno dal','Evento del','Evento'],...history]}
  ];
  return {period:it(filters.from)+' - '+it(filters.to),generated:instant(now),person:sheets[0].rows[3][1],status:sheets[0].rows[4][1],rows,sheets:manager?sheets:sheets.filter(s=>!['Anomalie','Storico'].includes(s.name))};
 }
 // Minimal genuine XLSX (OOXML ZIP stored, no external scripts or network).
 // Strings are inlineStr, never formulas; numeric hours remain numbers.
 const xml=s=>String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;');
 const enc=s=>new TextEncoder().encode(s);
 const declaration='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
 const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
 function worksheet(s){
  const width=s.rows.reduce((max,r)=>Math.max(max,r.length),0);
  const cols=Array.from({length:width},(_,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+(s.name==='Periodo'&&i===1?85:i===0?27:27)+'" customWidth="1"/>').join('');
  const data=s.rows.map((r,i)=>'<row r="'+(i+1)+'">'+r.map((v,j)=>{
   const ref=String.fromCharCode(65+j)+(i+1),style=i===0?' s="1"':typeof v==='number'?' s="2"':'';
   return typeof v==='number'&&Number.isFinite(v)?'<c r="'+ref+'"'+style+'><v>'+v+'</v></c>':'<c r="'+ref+'" t="inlineStr"'+style+'><is><t xml:space="preserve">'+xml(v)+'</t></is></c>';
  }).join('')+'</row>').join('');
  return declaration+'<worksheet xmlns="'+ns+'"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>'+cols+'</cols><sheetData>'+data+'</sheetData></worksheet>';
 }
 function crc32(bytes){let c=0xffffffff;for(const b of bytes){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;}
 function zip(files){
  const chunks=[],central=[];let offset=0,size=0;
  const header=(n,values)=>{const a=new Uint8Array(n),d=new DataView(a.buffer);for(const [p,w,v] of values)d[w===2?'setUint16':'setUint32'](p,v,true);return a;};
  for(const [name,text] of files){
   const n=enc(name),b=enc(text),crc=crc32(b);
   const h=header(30,[[0,4,0x04034b50],[4,2,20],[14,4,crc],[18,4,b.length],[22,4,b.length],[26,2,n.length]]);
   const c=header(46,[[0,4,0x02014b50],[4,2,20],[6,2,20],[16,4,crc],[20,4,b.length],[24,4,b.length],[28,2,n.length],[42,4,offset]]);
   chunks.push(h,n,b);central.push(c,n);offset+=h.length+n.length+b.length;size+=c.length+n.length;
  }
  check(offset+size<=20000000,'EXPORT_TOO_LARGE');
  const tail=header(22,[[0,4,0x06054b50],[8,2,files.length],[10,2,files.length],[12,4,size],[16,4,offset]]);
  const out=new Uint8Array(offset+size+22);let p=0;for(const a of [...chunks,...central,tail]){out.set(a,p);p+=a.length;}return out;
 }
 function xlsx(report){
  const sheets=report.sheets;
  const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
  const pkg='http://schemas.openxmlformats.org/package/2006/relationships';
  const types='http://schemas.openxmlformats.org/package/2006/content-types';
  const content='application/vnd.openxmlformats-officedocument.spreadsheetml.';
  const files=[
   ['[Content_Types].xml',declaration+'<Types xmlns="'+types+'"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="'+content+'sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="'+content+'styles+xml"/>'+sheets.map((s,i)=>'<Override PartName="/xl/worksheets/sheet'+(i+1)+'.xml" ContentType="'+content+'worksheet+xml"/>').join('')+'</Types>'],
   ['_rels/.rels',declaration+'<Relationships xmlns="'+pkg+'"><Relationship Id="rId1" Type="'+rel+'officeDocument" Target="xl/workbook.xml"/></Relationships>'],
   ['xl/workbook.xml',declaration+'<workbook xmlns="'+ns+'" xmlns:r="'+rel.slice(0,-1)+'"><sheets>'+sheets.map((s,i)=>'<sheet name="'+xml(s.name)+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join('')+'</sheets></workbook>'],
   ['xl/_rels/workbook.xml.rels',declaration+'<Relationships xmlns="'+pkg+'">'+sheets.map((s,i)=>'<Relationship Id="rId'+(i+1)+'" Type="'+rel+'worksheet" Target="worksheets/sheet'+(i+1)+'.xml"/>').join('')+'<Relationship Id="rId'+(sheets.length+1)+'" Type="'+rel+'styles" Target="styles.xml"/></Relationships>'],
   ['xl/styles.xml',declaration+'<styleSheet xmlns="'+ns+'"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF8E1F2F"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="2" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'],
   ...sheets.map((s,i)=>['xl/worksheets/sheet'+(i+1)+'.xml',worksheet(s)])
  ];
  return zip(files);
 }
 return Object.freeze({report,xlsx});
})();
if(typeof module!=='undefined'&&module.exports)module.exports=TurniExport;
