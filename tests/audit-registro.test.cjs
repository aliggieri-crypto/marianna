const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(require('node:path').join(__dirname,'../backend/PonteArchivioPrivatoTest.gs'),'utf8');
const baseline="function auditElencoTest_(p,role){\n if(!p||Object.keys(p).sort().join(',')!=='from,to')throw Error('Filtri non validi.');\n const period=controlloDatePonte_(p);if((Date.parse(period.to)-Date.parse(period.from))/86400000>366)throw Error('Seleziona al massimo un anno.');\n const book=archivioPonte_(),rows=auditRigheTest_(book,'Audit',6),entries=[],seen=new Set();\n const allowed=new Set(['REGISTRA_PRESTAZIONE_TEST','MODIFICA_STATO_PRESTAZIONE','CONFERMA_PAGAMENTO_TEST','REGISTRA_SPESA_TEST','REGISTRA_PRESSIONE_TEST','IMPOSTA_FORFAIT_TEST','IMPOSTA_MONTE_ORE_TEST']);\n function add(at,operation,who,actorRole,id,detail){\n  const stamp=auditOraTest_(at),m=/^(\\d{2})\\/(\\d{2})\\/(\\d{4})/.exec(stamp),day=m?m[3]+'-'+m[2]+'-'+m[1]:stamp.slice(0,10);\n  if(!/^\\d{4}-\\d{2}-\\d{2}$/.test(day)||day<period.from||day>period.to||role==='marianna'&&!allowed.has(operation))return;\n  if(operation==='REGISTRA_PRESTAZIONE_TEST'&&actorRole==='amministratore'&&String(who).trim().toLowerCase()===auditPortalEmailTest_())who='';\n  entries.push({at:stamp,day,operation,name:auditNomeTest_(who),role:String(actorRole||''),id:String(id||''),detail:String(detail||'')});\n }\n rows.forEach(r=>{seen.add(String(r[1])+'|'+String(r[4]));add(r[0],String(r[1]),r[2],String(r[3]),r[4],r[5]);});\n // Le registrazioni dell'area personale hanno l'identità assistente già salvata nella riga.\n auditRigheTest_(book,'Prestazioni',22).forEach(r=>{if(String(r[16])==='Area personale TEST'&&['sara','sonia'].includes(String(r[3]).toLowerCase())&&!seen.has('REGISTRA_PRESTAZIONE_TEST|'+r[0]))add(r[1],'REGISTRA_PRESTAZIONE_TEST',r[4],'assistente',r[0],String(r[4])+' · '+dataPonte_(r[2])+' · '+String(r[8]));});\n auditRigheTest_(book,'Monte ore assistenti',5).forEach(r=>{if(r[0]&&r[1]&&r[3])add(r[3],'IMPOSTA_MONTE_ORE_TEST',r[4],'amministratore',String(r[0])+' '+dataPonte_(r[1]),String(r[0])+' · '+Number(r[2])+' minuti settimanali · decorrenza '+dataPonte_(r[1]));});\n entries.sort((a,b)=>b.day.localeCompare(a.day)||b.at.localeCompare(a.at));\n return {test:true,from:period.from,to:period.to,total:entries.length,entries:entries.slice(0,200)};\n}";
function run(code,role,bulk=false){
 const counts={stamp:0,detail:0};
 const same=new Date('2026-12-10T12:00:00Z'),outside=new Date('2026-11-10T12:00:00Z');
 const rows=[[same,'REGISTRA_SPESA_TEST','a','amministratore','1','spesa'],[same,'REGISTRA_ENTRATA_TEST','a','amministratore','2','entrata'],[outside,'REGISTRA_PRESTAZIONE_TEST','a','amministratore','3','fuori'],['invalid','REGISTRA_SPESA_TEST','a','amministratore','4','invalid'],['10/12/2026 13:00:00','REGISTRA_PRESTAZIONE_TEST','owner','amministratore','5','legacy']];
 const shift=(id,at)=>{const r=Array(22).fill('');r[0]=id;r[1]=at;r[2]='2026-12-10';r[3]='sara';r[4]='Sara';r[8]='Prova';r[16]='Area personale TEST';return r;};
 if(bulk)for(let i=0;i<230;i++)rows.push([same,'REGISTRA_SPESA_TEST','a','amministratore','bulk'+i,'demo']);
 const sheets={Audit:rows,Prestazioni:[shift('3',same),shift('6',same),shift('7',outside)],'Monte ore assistenti':[['sara','2026-12-01',120,same,'a']]};
 const ctx=vm.createContext({Date,controlloDatePonte_:p=>p,archivioPonte_:()=>({getSheetByName:()=>null}),auditRigheTest_:(_,n)=>sheets[n],auditOraTest_:v=>{counts.stamp++;return v instanceof Date?v.toISOString().slice(0,10)+' 12:00:00':String(v||'').trim();},auditPortalEmailTest_:()=> 'owner',auditNomeTest_:v=>v||'Non disponibile',dataPonte_:v=>{counts.detail++;return String(v);}});
 vm.runInContext(fs.readFileSync(require('node:path').join(__dirname,'../backend/NotificheComuniTest.gs'),'utf8'),ctx);
 vm.runInContext(code,ctx);
 const value=ctx.auditElencoTest_({from:'2026-12-01',to:'2026-12-31'},role);
 return {value:JSON.parse(JSON.stringify(value)),counts};
}
const a=source.indexOf('function auditElencoTest_('),b=source.indexOf('\n\n\n/** Pagina iniziale',a);
assert.ok(a>=0&&b>a);
const updated=source.slice(a,b);
for(const role of ['admin','marianna'])test('audit register: identical output for '+role,()=>{
 const before=run(baseline,role,true),after=run(updated,role,true);
 assert.deepEqual(after.value,before.value);
 assert.ok(after.counts.stamp<before.counts.stamp);
 assert.ok(after.counts.detail<before.counts.detail);
 assert.equal(after.value.entries.length,200);
});
