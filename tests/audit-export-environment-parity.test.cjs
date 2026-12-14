const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {execFileSync}=require('node:child_process');
const DEV='4c0a8338dddb6221f6abf38185855a2c52f36355';
const HOT='9589f37b6990cd649cdd20a173b5f44bf6875485';
const source=(env,name)=>execFileSync('git',['show',(env==='DEV'?DEV+':backend/':HOT+':promotion-candidate/central/')+name],{encoding:'utf8'});
const plain=x=>JSON.parse(JSON.stringify(x));
function unit(s,name){
 const start=s.indexOf('function '+name+'(');assert.ok(start>=0);
 const end=s.indexOf('\nfunction ',start+1);
 return s.slice(start,end<0?s.length:end);
}
function audit(env,role){
 const at=new Date('2026-01-02T10:00:00Z'),outside=new Date('2025-12-31T12:00:00Z');
 const reg='REGISTRA_PRESTAZIONE_TEST';
 const row=(id,person,source,date=at)=>{let r=Array(22).fill('');r[0]=id;r[1]=date;r[2]='2026-01-02';r[3]=person;r[4]='Persona '+person;r[8]='Assistenza';r[16]=source;return r;};
 const label=env==='DEV'?'Area personale TEST':'Area personale';
 const sheets={Audit:[[at,reg,'owner','amministratore','known','registrazione'],[at,'REGISTRA_ENTRATA_TEST','admin','amministratore','reserved','riservato'],[at,'REGISTRA_SPESA_TEST','admin','amministratore','expense','spesa'],[outside,reg,'admin','amministratore','old','fuori periodo']],Prestazioni:[row('known','sara',label),row('staff-only','sonia',label),row('other','other',label),row('old-staff','sara',label,outside)],'Monte ore assistenti':[['sara','2026-01-01',120,at,'admin']]};
 const history=[{at:at.toISOString(),id:'correction',person:'sara',operation:'RETTIFICA',before:{date:'2026-01-02',start:'09:00',end:'10:00',activity:'Assistenza'},after:{date:'2026-01-02',start:'09:00',end:'11:00',activity:'Assistenza'}},{at:outside.toISOString(),id:'old-correction',person:'sara',operation:'ANNULLA'}];
 const c=vm.createContext({Date,controlloDatePonte_:p=>p,archivioPonte_:()=>({}),auditRigheTest_:(_b,n)=>sheets[n],auditOraTest_:d=>d.toISOString().slice(0,10)+' 10:00:00',auditPortalEmailTest_:()=> 'owner',auditNomeTest_:v=>v||'Non disponibile',dataPonte_:String,Utilities:{formatDate:d=>d.toISOString().slice(0,10)},notifRegistroPrestazioniTest_:()=>[],storicoCorrezioniVisibileTest_:()=>({corrections:history})});
 vm.runInContext(unit(source(env,'PonteArchivioPrivatoTest.gs'),'auditElencoTest_'),c);
 return plain(c.auditElencoTest_({from:'2026-01-01',to:'2026-01-31'},role));
}
for(const role of ['admin','marianna'])test('audit exact result across environment for '+role,()=>{
 const a=audit('DEV',role),b=audit('HOT',role);assert.deepEqual(a,b);
 const ids=a.entries.map(x=>x.id);
 assert.equal(ids.filter(x=>x==='known').length,1);assert.ok(ids.includes('staff-only'));assert.ok(!ids.includes('other')&&!ids.includes('old')&&!ids.includes('old-staff')&&!ids.includes('old-correction'));
 assert.equal(ids.includes('reserved'),role==='admin');assert.equal(ids.includes('correction'),role==='marianna');
 assert.equal(a.entries.find(x=>x.id==='known').name,'Non disponibile');
});
function pdfCapture(){
 let html='',filename='',mime='';
 return {service:{createHtmlOutput(s){html=s;return {getAs(m){mime=m;return {setName(n){filename=n;return this;},getBytes:()=>Buffer.from(html)}}}}},read:()=>({html,filename,mime})};
}
function reports(env,empty=false){
 const cap=pdfCapture(),c=vm.createContext({HtmlService:cap.service});
 vm.runInContext(source(env,'ReportPrestazioniPonteTest.gs'),c);
 c.monteOreReportHtml_=()=>'<p>Monte ore: fixture identica</p>';
 const row={date:'2026-01-02',start:'09:00',end:'10:00',activity:'Assistenza <test>',minutes:60,accompaniment:false,state:'Approvato',payment:'Saldato',paid:true,workCents:1000,forfaitCents:0,refunds:0,total:1000};
 const report={name:'Persona fittizia',person:'sara',from:'2026-01-01',to:'2026-01-31',filter:'all',rows:empty?[]:[row,{...row,paid:false,payment:'Non saldato',accompaniment:true,workCents:0,forfaitCents:1500,refunds:200,total:1700},{...row,paid:false,state:'In attesa',payment:'Non saldato'}],rettifiche:empty?[]:[{originalDate:row.date,originalStart:row.start,originalEnd:row.end,originalActivity:row.activity,date:row.date,start:row.start,end:'11:00',activity:row.activity,historicalCents:1000,correctedCents:2000,settledDeltaCents:500,pendingDeltaCents:500}]};
 const summary=plain(c.riepilogoEconomicoReportPonteTest_(report)),message=plain(c.testoReportPrestazioniPonteTest_(report));
 c.blobReportPrestazioniPonteTest_(report);
 return {summary,message,...cap.read()};
}
for(const empty of [false,true])test('report summary, HTML and email equivalent except labels; empty='+empty,()=>{
 const a=reports('DEV',empty),b=reports('HOT',empty);
 assert.deepEqual(a.summary,b.summary);
 assert.equal(a.summary.paid.total,empty?0:1000);assert.equal(a.summary.due.total,empty?0:1700);
 assert.equal(a.summary.pending,empty?0:1);
 assert.ok(a.html.includes('AMBIENTE DI PROVA – DATI FITTIZI'));assert.ok(b.html.includes('Documento riservato'));
 assert.equal(a.html.replace('AMBIENTE DI PROVA – DATI FITTIZI','Documento riservato'),b.html);
 assert.equal(a.message.body.replace('AMBIENTE DI PROVA – DATI FITTIZI','Documento riservato').replace('Report di prova, non è una ricevuta di pagamento.','Il riepilogo non è una ricevuta di pagamento.'),b.message.body);
 assert.equal(a.message.subject.replace('Riepilogo prestazioni TEST –','Riepilogo prestazioni –'),b.message.subject);
 assert.equal(a.filename.replace(/_TEST\.pdf$/,'.pdf'),b.filename);assert.equal(a.mime,'application/pdf');assert.equal(a.mime,b.mime);
 if(!empty){assert.ok(a.html.includes('Assistenza &lt;test&gt;'));assert.ok(a.html.includes('Rettifiche delle prestazioni saldate'));}
});
function chartFixture(){
 const built=[];
 return {built,Charts:{ColumnType:{NUMBER:'NUMBER'},Position:{BOTTOM:'BOTTOM'},
  newDataTable(){const cols=[],rows=[];return {addColumn(t,n){cols.push([t,n]);return this;},addRow(r){rows.push(plain(r));return this;},build(){return {cols,rows};}};},
  newLineChart(){const spec={},options={};const chart={setOption(k,v){options[k]=plain(v);return this;},build(){const record=plain({...spec,options});built.push(record);return {getAs(mime){assert.equal(mime,'image/png');return {getBytes:()=>Buffer.from(JSON.stringify(record))};}};}};
   for(const method of ['setDataTable','setTitle','setDimensions','setColors','setLegendPosition','setYAxisTitle'])chart[method]=function(...args){spec[method]=plain(args);return this;};
   return chart;
  }}};
}
function pressure(env,mode){
 const cap=pdfCapture(),chart=chartFixture(),c=vm.createContext({Charts:chart.Charts,HtmlService:cap.service,Utilities:{base64Encode:x=>Buffer.from(x).toString('base64')}});
 vm.runInContext(source(env,'PressionePonteTest.gs'),c);
 const r={date:'2026-01-02',time:'09:00',period:'Mattina',readings:[[110,70,60]],count:1,avg:[110,70,60],notes:'<fixture>'};
 c.pressioneLeggiPonteTest_=()=>({from:'2026-01-01',to:'2026-01-31',period:'all',rows:[r],daily:[{date:r.date,count:1,avg:r.avg}],count:1,avg:r.avg,min:r.avg,max:r.avg});
 const result=plain(c.pressionePdfPonteTest_({from:'2026-01-01',to:'2026-01-31',period:'all',mode}));
 return {result,charts:chart.built,...cap.read()};
}
for(const mode of ['session','daily'])test('pressure document equivalent except environment marking: '+mode,()=>{
 const a=pressure('DEV',mode),b=pressure('HOT',mode);
 assert.equal(a.charts.length,2);assert.deepEqual(a.charts,b.charts);
 assert.deepEqual(a.charts[0].setDataTable[0].rows,[[1,110,70]]);assert.deepEqual(a.charts[1].setDataTable[0].rows,[[1,60]]);
 assert.equal(a.html.replace('AMBIENTE DI PROVA – DATI FITTIZI · Documento riservato','Documento riservato'),b.html);
 assert.ok(a.html.includes('&lt;fixture&gt;'));assert.equal(a.filename.replace(/_TEST\.pdf$/,'.pdf'),b.filename);
 assert.equal(a.result.filename,a.filename);assert.equal(b.result.filename,b.filename);assert.equal(a.result.mimeType,b.result.mimeType);assert.equal(a.mime,'application/pdf');
 assert.equal(Buffer.from(a.result.base64,'base64').toString(),a.html);assert.equal(Buffer.from(b.result.base64,'base64').toString(),b.html);
});
