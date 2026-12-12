const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(require('node:path').join(__dirname,'../backend/ArchivioAdminMultiTest.gs'),'utf8');
test('dashboard latest observation matches stable sort including ties and empty results',()=>{
 const a=source.indexOf('  const latestObservation=rows=>'),b=source.indexOf('  const poste=latestObservation',a);
 assert.ok(a>=0&&b>a);
 for(const to of ['2025-01-01','2026-01-02','2027-01-01']){
 const select=vm.runInNewContext(source.slice(a,b)+'\nlatestObservation',{to,isoDate_:String,centesimiLettura_:Number});
 const rows=[['a','2026-01-02',20],['b','2026-01-01',10],['c','2026-01-02',30],['d','2026-12-01',50]];
 for(const input of [[],rows,rows.slice().reverse()]){
 const old=input.map(r=>({date:String(r[1]),cents:Number(r[2])})).filter(r=>r.date<=to).sort((a,b)=>a.date.localeCompare(b.date)).at(-1)||null;
 assert.deepEqual(JSON.parse(JSON.stringify(select(input))),old);
 }
 }
});
test('dashboard reference index is reused only for the same read snapshot',()=>{
 const a=source.indexOf('  let referencedRows,referencedIds;'),b=source.indexOf('  const outstanding=',a);
 assert.ok(a>=0&&b>a);
 const read=vm.runInNewContext('const lettureCompensi={};'+source.slice(a,b)+'\nlettureCompensi.referencedForReadOnly');
 const rows=[['x',' a '],['y','b'],['z','a'],['w',null]];
 const first=read(rows);
 assert.deepEqual([...first],[...new Set(rows.map(r=>String(r[1]||'').trim()))]);
 assert.equal(read(rows),first);
 assert.notEqual(read(rows.slice()),first);
 assert.deepEqual([...read([['x','c']])],['c']);
});
