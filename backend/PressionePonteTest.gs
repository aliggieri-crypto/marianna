/** Diario pressione arteriosa – SOLO archivio TEST. Nessun dato reale nel repository.
 * Tutte le funzioni sono private: accesso esclusivamente dal doPost firmato.
 * Le correzioni aggiungono una revisione; nessuna rilevazione originale viene cancellata.
 */
const PRESSIONE_TEST_HEADERS=['ID sessione','Revisione','ID richiesta','Registrata il','Ruolo','Giorno','Ora','Periodo del giorno','Massima 1','Minima 1','Pulsazioni 1','Massima 2','Minima 2','Pulsazioni 2','Massima 3','Minima 3','Pulsazioni 3','Numero misurazioni','Media massima','Media minima','Media pulsazioni','Note (JSON)'];
const PRESSIONE_TEST_PERIODI=['Mattina','Metà giornata','Pomeriggio','Sera','Notte'];
function pressioneDataValida_(s){
 if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s)||s<'1900-01-01'||s>'2100-12-31')return false;
 const d=new Date(s+'T00:00:00Z');return !isNaN(d)&&d.toISOString().slice(0,10)===s;
}
function pressioneMedia_(a){return [0,1,2].map(i=>Math.round(a.reduce((s,v)=>s+v[i],0)/a.length));}
function pressioneRilevazioniValide_(a){
 return Array.isArray(a)&&a.length>=1&&a.length<=3&&a.every(r=>Array.isArray(r)&&r.length===3&&r.every(n=>Number.isSafeInteger(n)&&n>0&&n<=999));
}
function pressioneIdValido_(s){return typeof s==='string'&&/^[a-f0-9-]{36}$/i.test(s);}
function pressioneOggi_(){return Utilities.formatDate(new Date(),'Europe/Rome','yyyy-MM-dd');}
function pressioneFoglio_(create){
 const book=archivioPonte_();
 let sh=book.getSheetByName('Pressione arteriosa');
 if(!sh&&create){sh=book.insertSheet('Pressione arteriosa');sh.getRange(1,1,1,PRESSIONE_TEST_HEADERS.length).setValues([PRESSIONE_TEST_HEADERS]);sh.setFrozenRows(1);sh.getRange('F:G').setNumberFormat('@');}
 if(sh){const h=sh.getRange(1,1,1,PRESSIONE_TEST_HEADERS.length).getDisplayValues()[0];if(h.some((v,i)=>v!==PRESSIONE_TEST_HEADERS[i]))throw Error('Schema pressione non valido.');}
 return sh;
}
function pressioneLeggiRevisioni_(sh){
 if(!sh||sh.getLastRow()<2)return [];
 const n=sh.getLastRow()-1;if(n>30000)throw Error('Archivio pressione troppo grande.');
 const rows=sh.getRange(2,1,n,PRESSIONE_TEST_HEADERS.length).getValues(),seen=new Set(),latest=new Map(),out=[];
 rows.forEach(r=>{
  if(!r.some(v=>v!==''&&v!==null))return;
  const id=String(r[0]),revision=Number(r[1]),requestId=String(r[2]),date=dataPonte_(r[5]),time=r[6] instanceof Date?Utilities.formatDate(r[6],'Europe/Rome','HH:mm'):String(r[6]),period=String(r[7]),count=Number(r[17]);
  const readings=Array.from({length:count>=1&&count<=3?count:0},(_,i)=>r.slice(8+i*3,11+i*3).map(Number));
  let notes;try{notes=JSON.parse(String(r[21]));}catch(e){throw Error('Nota pressione non valida.');}
  const prior=latest.get(id);
  if(!pressioneIdValido_(id)||!pressioneIdValido_(requestId)||seen.has(requestId)||!Number.isSafeInteger(revision)||revision!==(prior?prior.revision+1:1)||!pressioneDataValida_(date)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)||!PRESSIONE_TEST_PERIODI.includes(period)||!pressioneRilevazioniValide_(readings)||typeof notes!=='string'||notes.length>500||!['admin','marianna'].includes(String(r[4])))throw Error('Archivio pressione incoerente.');
  const avg=pressioneMedia_(readings);
  if(avg.some((v,i)=>v!==Number(r[18+i])))throw Error('Media pressione incoerente.');
  const item={id,revision,requestId,date,time,period,readings,avg,notes,role:String(r[4])};
  seen.add(requestId);latest.set(id,item);out.push(item);
 });
 return out;
}
function pressionePubblica_(r){return {id:r.id,revision:r.revision,date:r.date,time:r.time,period:r.period,readings:r.readings,avg:r.avg,notes:r.notes,count:r.readings.length};}
function pressioneSalvaPonteTest_(p,role,identity){
 if(typeof identity!=='string'||!identity)throw Error('Identità non valida.');
 const keys='date,id,notes,period,readings,requestId,revision,time';
 if(!p||Object.keys(p).sort().join(',')!==keys||!['admin','marianna'].includes(role)||!pressioneIdValido_(p.requestId)||!pressioneDataValida_(p.date)||p.date>pressioneOggi_()||typeof p.time!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(p.time)||!PRESSIONE_TEST_PERIODI.includes(p.period)||!pressioneRilevazioniValide_(p.readings)||typeof p.notes!=='string'||p.notes.length>500||!(p.id===''&&p.revision===0||pressioneIdValido_(p.id)&&Number.isSafeInteger(p.revision)&&p.revision>=1))throw Error('Dati pressione non validi.');
 const lock=LockService.getScriptLock();lock.waitLock(15000);
 try{
  const sh=pressioneFoglio_(true),all=pressioneLeggiRevisioni_(sh),retry=all.find(r=>r.requestId===p.requestId);
  if(retry){
   if(retry.role!==role||retry.revision!==p.revision+1||(p.id&&retry.id!==p.id)||['date','time','period','notes'].some(k=>retry[k]!==p[k])||JSON.stringify(retry.readings)!==JSON.stringify(p.readings))throw Error('Richiesta pressione non coerente.');
   return {test:true,item:pressionePubblica_(retry),already:true};
  }
  const old=p.id?all.filter(r=>r.id===p.id).pop():null;
  if(p.id&&(!old||old.revision!==p.revision))throw Error('Sessione modificata: aggiornare lo storico.');
  const audit=sh.getParent().getSheetByName('Audit');if(!audit)throw Error('Audit non disponibile.');
  const id=p.id||Utilities.getUuid(),revision=p.revision+1,avg=pressioneMedia_(p.readings),values=p.readings.flat();while(values.length<9)values.push('');
  sh.appendRow([id,revision,p.requestId,new Date(),role,p.date,p.time,p.period,...values,p.readings.length,...avg,JSON.stringify(p.notes)]);
  audit.appendRow([new Date(),'REGISTRA_PRESSIONE_TEST',identity,role,id,'Revisione '+revision]);
  SpreadsheetApp.flush();return {test:true,item:pressionePubblica_({id,revision,...p, id,revision,avg})};
 }finally{lock.releaseLock();}
}
function pressioneRiepilogo_(rows){
 const days=new Map(),all=[];
 rows.forEach(r=>{if(!days.has(r.date))days.set(r.date,[]);days.get(r.date).push(...r.readings);all.push(...r.readings);});
 const daily=[...days.entries()].sort((a,b)=>a[0].localeCompare(b[0])).map(([date,readings])=>({date,count:readings.length,avg:pressioneMedia_(readings)}));
 return {daily,count:all.length,avg:all.length?pressioneMedia_(all):null,min:all.length?[0,1,2].map(i=>Math.min(...all.map(r=>r[i]))):null,max:all.length?[0,1,2].map(i=>Math.max(...all.map(r=>r[i]))):null};
}
function pressioneLeggiPonteTest_(p){
 if(!p||Object.keys(p).sort().join(',')!=='from,period,to'||!pressioneDataValida_(p.from)||!pressioneDataValida_(p.to)||p.from>p.to||(Date.parse(p.to)-Date.parse(p.from))/86400000>366||!['all',...PRESSIONE_TEST_PERIODI].includes(p.period))throw Error('Intervallo pressione non valido (massimo 367 giorni).');
 const all=pressioneLeggiRevisioni_(pressioneFoglio_(false)),map=new Map();all.forEach(r=>map.set(r.id,r));
 const rows=[...map.values()].filter(r=>r.date>=p.from&&r.date<=p.to&&(p.period==='all'||r.period===p.period)).sort((a,b)=>a.date.localeCompare(b.date)||a.time.localeCompare(b.time)||a.id.localeCompare(b.id)).map(pressionePubblica_);
 if(rows.length>2000)throw Error('Troppe sessioni: ridurre il periodo.');
 const index=new Map(auditRigheTest_(archivioPonte_(),'Audit',6).filter(r=>String(r[1])==='REGISTRA_PRESSIONE_TEST').map(r=>[String(r[4])+'|'+String(r[5]),r]));
 rows.forEach(r=>{const entry=index.get(r.id+'|Revisione '+r.revision);r.actor=auditRecordTest_(entry&&entry[2],entry&&entry[0]);});
 return {test:true,from:p.from,to:p.to,period:p.period,rows,...pressioneRiepilogo_(rows)};
}
// Indici numerici per mantenere la spaziatura uniforme e mostrare solo etichette leggibili.
function pressioneRiferimentiGrafico_(points){
 const n=points.length;if(!n)return [];
 const count=Math.min(n,7);
 return Array.from({length:count},(_,i)=>{
  const index=count===1?0:Math.round(i*(n-1)/(count-1));
  const label=points[index].label,short=label.replace(/^(\d{2}\/\d{2})\/\d{4}(?=\s|$)/,'$1');
  return {v:index+1,f:short,full:label};
 });
}
function pressioneGraficoPdf_(points,indices,title,unit){
 if(!points.length)return '';
 const dt=Charts.newDataTable().addColumn(Charts.ColumnType.NUMBER,'Posizione');
 indices.forEach(i=>dt.addColumn(Charts.ColumnType.NUMBER,['Massima','Minima','Pulsazioni'][i]));
 points.forEach((p,i)=>dt.addRow([i+1,...indices.map(j=>p.avg[j])]));
 const refs=pressioneRiferimentiGrafico_(points),ticks=refs.map(r=>({v:r.v,f:r.f}));
 const chart=Charts.newLineChart().setDataTable(dt.build()).setTitle(title).setDimensions(1000,310).setColors(indices.map(i=>['#a82b36','#3272bd','#39845c'][i])).setLegendPosition(Charts.Position.BOTTOM).setOption('pointSize',4).setOption('chartArea',{left:85,top:45,width:830,height:190}).setOption('hAxis',{ticks,viewWindow:{min:0.65,max:points.length+0.35},slantedText:false,textStyle:{fontSize:12},gridlines:{color:'transparent'},minorGridlines:{count:0}}).setYAxisTitle(unit).build();
 return '<img style="width:100%;max-height:70mm" alt="'+title+'" src="data:image/png;base64,'+Utilities.base64Encode(chart.getAs('image/png').getBytes())+'">';
}
function pressionePdfPonteTest_(p){
 if(!p||Object.keys(p).sort().join(',')!=='from,mode,period,to'||!['session','daily'].includes(p.mode))throw Error('Filtro PDF pressione non valido.');
 const d=pressioneLeggiPonteTest_({from:p.from,to:p.to,period:p.period});
 if(d.rows.length>500)throw Error('Report troppo grande: selezionare un periodo più breve.');
 const esc=v=>String(v==null?'':v).replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
 const date=s=>s.split('-').reverse().join('/');
 const points=p.mode==='daily'?d.daily.map(r=>({label:date(r.date),avg:r.avg})):d.rows.map(r=>({label:date(r.date)+' '+r.time,avg:r.avg}));
 const td=v=>'<td>'+esc(v)+'</td>',tr=values=>'<tr>'+values.map(td).join('')+'</tr>';
 const triplet=a=>a?a[0]+'/'+a[1]+' mmHg · '+a[2]+' bpm':'—';
 const html='<!doctype html><html lang="it"><head><meta charset="UTF-8"><style>@page{size:A4 landscape;margin:12mm}body{font-family:Arial,sans-serif;font-size:10px;color:#322a2b}h1,h2{color:#54121e}table{border-collapse:collapse;width:100%;margin:8px 0 14px}th,td{border:1px solid #dfd5d0;padding:6px;vertical-align:top;overflow-wrap:anywhere}th{background:#fceacc;text-align:left}thead{display:table-header-group}tr{page-break-inside:avoid}.note{font-size:9px;color:#675358}.graph{page-break-inside:avoid}</style></head><body>'+
 '<p><b>AMBIENTE DI PROVA – DATI FITTIZI · Documento riservato</b></p><h1>Diario della pressione arteriosa – Marianna</h1><p>Periodo: '+esc(date(d.from))+' – '+esc(date(d.to))+' | Fascia: '+esc(d.period==='all'?'Tutte':d.period)+' | Sessioni: '+d.rows.length+' | Singole rilevazioni: '+d.count+'</p>'+
 '<h2>Riepilogo delle rilevazioni selezionate</h2><p>Media complessiva: '+esc(triplet(d.avg))+' | Minimi osservati: '+esc(triplet(d.min))+' | Massimi osservati: '+esc(triplet(d.max))+'</p>'+
 '<div class="graph">'+pressioneGraficoPdf_(points,[0,1],'Pressione – '+(p.mode==='daily'?'medie giornaliere':'medie delle sessioni'),'mmHg')+'</div><div class="graph">'+pressioneGraficoPdf_(points,[2],'Pulsazioni – '+(p.mode==='daily'?'medie giornaliere':'medie delle sessioni'),'bpm')+'</div>'+
 '<h2>Medie giornaliere</h2><table><thead><tr><th>Data</th><th>N. rilevazioni</th><th>Massima media (mmHg)</th><th>Minima media (mmHg)</th><th>Pulsazioni medie (bpm)</th></tr></thead><tbody>'+d.daily.map(r=>tr([date(r.date),r.count,...r.avg])).join('')+'</tbody></table>'+
 '<h2>Dettaglio sessioni</h2><table><thead><tr><th>Data e ora</th><th>Fascia</th><th>Rilevazione 1</th><th>Rilevazione 2</th><th>Rilevazione 3</th><th>N.</th><th>Media</th><th>Note</th></tr></thead><tbody>'+d.rows.map(r=>tr([date(r.date)+' '+r.time,r.period,...[0,1,2].map(i=>triplet(r.readings[i])),r.count,triplet(r.avg),r.notes])).join('')+'</tbody></table>'+
 '<p class="note">Medie aritmetiche delle singole rilevazioni disponibili, arrotondate all’intero; i campi non compilati non valgono zero. Le medie giornaliere ponderano ogni singola rilevazione. I grafici mostrano i punti in ordine cronologico, con spaziatura uniforme tra i punti. Per mantenere leggibili i grafici sono riportati sull’asse orizzontale fino a sette riferimenti di data e ora; tutte le date complete e le misurazioni sono nelle tabelle. Nessuna interpretazione clinica automatica. Documento da condividere solo con destinatari autorizzati.</p></body></html>';
 const filename='Pressione_Marianna_'+d.from+'_'+d.to+'_TEST.pdf',blob=HtmlService.createHtmlOutput(html).getAs('application/pdf').setName(filename);
 return {test:true,filename,base64:Utilities.base64Encode(blob.getBytes()),mimeType:'application/pdf'};
}
