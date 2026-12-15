'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const D=require('./domain'),E=require('./export');
const roster=['staff-a','staff-b'],admin={id:'admin-a',role:'admin'},owner={id:'owner-a',role:'owner'},a={id:'staff-a',role:'staff'},b={id:'staff-b',role:'staff'};
const people={'staff-a':'Collaboratrice A','staff-b':'Collaboratrice B'};
const now=Date.parse('2026-12-15T16:00:00+01:00');
const base={from:'2026-12-14',to:'2026-12-20'};
let i=0;
function fixture(){
 let s=D.empty();const apply=(actor,command,clock=now)=>{s=D.apply(s,actor,{id:'cmd-'+(++i),...command},clock,roster).state;};
 for(const [id,personId,start,end,mode] of [
  ['a1',a.id,'2026-12-15T09:00+01:00','2026-12-15T10:42+01:00','agreed'],
  ['b1',b.id,'2026-12-15T09:00+01:00','2026-12-15T12:00+01:00','agreed'],
  ['night',a.id,'2026-12-13T23:00+01:00','2026-12-14T01:00+01:00','agreed'],
  ['pending',a.id,'2026-12-18T09:00+01:00','2026-12-18T12:00+01:00','proposed']
 ])apply(admin,{type:'createShift',entityId:id,personId,start,end,mode});
 apply(a,{type:'clockIn',entityId:'a1',expectedRevision:1},Date.parse('2026-12-15T09:30+01:00'));
 apply(a,{type:'clockOut',entityId:'a1',expectedRevision:2},Date.parse('2026-12-15T10:42+01:00'));
 apply(owner,{type:'openAvailability',entityId:'request',from:'2026-12-14',to:'2026-12-20',recipients:roster});
 apply(a,{type:'answerAvailability',entityId:'request',expectedRevision:0,status:'available',slots:[{start:'2026-12-16T09:00+01:00',end:'2026-12-16T11:00+01:00'}]});
 return s;
}
const report=(s,actor=admin,filters=base,names=people)=>E.report(D,s,actor,roster,names,filters,now);
const sheet=(r,name)=>r.sheets.find(s=>s.name===name).rows;
test('manager exports seven distinct sheets, chronological shifts and explicit scope',()=>{
 const r=report(fixture());
 assert.equal(r.sheets.length,7);
 assert.deepEqual(r.rows.map(x=>x.id),['night','a1','b1','pending']);
 assert.equal(r.period,'14/12/2026 - 20/12/2026');
 assert.equal(report(fixture(),owner).rows.length,4);
 assert.equal(sheet(r,'Disponibilità').length,3);
 assert.ok(sheet(r,'Storico').length>1);
 assert.ok(sheet(r,'Anomalie').length>1);
});
test('staff export own rows only, no manager audit or other person names',()=>{
 const s=fixture(),r=report(s,a);
 assert.deepEqual(r.rows.map(x=>x.id),['night','a1','pending']);
 assert.equal(r.sheets.length,5);
 assert.equal(r.sheets.some(s=>s.name==='Storico'||s.name==='Anomalie'),false);
 assert.equal(JSON.stringify(r).includes('Collaboratrice B'),false);
 assert.throws(()=>report(s,a,{...base,personId:b.id}),e=>e.code==='FORBIDDEN');
 assert.throws(()=>E.report(D,s,a,[b.id],people,base,now),e=>e.code==='FORBIDDEN');
});
test('period intersects overnight; exact end boundary excluded; status and person filter',()=>{
 const s=fixture(),r=report(s,admin,{from:'2026-12-14',to:'2026-12-14',personId:a.id,status:'confirmed'});
 assert.deepEqual(r.rows.map(x=>x.id),['night']);
 assert.equal(r.rows[0].plannedMinutes,120);
 assert.equal(report(s,admin,{...base,status:'proposed'}).rows.length,1);
 assert.equal(report(s,admin,{from:'2026-12-20',to:'2026-12-20'}).rows.length,0);
});
test('minutes and totals separated; missing punches blank and accounting not guessed',()=>{
 const r=report(fixture(),a),turns=sheet(r,'Turni'),sum=sheet(r,'Riepilogo ore')[1];
 const completed=turns.find(x=>x[1]==='15/12/2026 09:00');
 assert.equal(completed[7],1.7);assert.equal(completed[8],1.2);
 assert.equal(sum[1],3.7);assert.equal(sum[2],1.2);
 assert.equal(sum[4],'Non disponibile');assert.equal(sum[5],'Non disponibile');
 assert.equal(r.rows.find(x=>x.id==='night').clockedMinutes,null);
 assert.equal(r.rows.find(x=>x.id==='pending').plannedMinutes,0);
});
test('invalid period, impossible day, oversized interval and invalid status rejected',()=>{
 const s=fixture();
 for(const filters of [{from:'2026-02-30',to:'2026-03-01'},{from:'2026-12-20',to:'2026-12-14'},{from:'2026-01-01',to:'2027-01-02'}])
  assert.throws(()=>report(s,admin,filters),e=>e.code==='INVALID_PERIOD');
 assert.throws(()=>report(s,admin,{...base,status:'secret'}),e=>e.code==='INVALID_FILTER');
});
test('XLSX zip contains workbook relationships and typed literal strings rather than formulas',()=>{
 const bytes=E.xlsx(report(fixture(),a,base,{'staff-a':'=1+1 < & è','staff-b':'B'}));
 const data=Buffer.from(bytes);
 assert.equal(data.readUInt32LE(0),0x04034b50);
 assert.equal(data.readUInt32LE(data.length-22),0x06054b50);
 const raw=data.toString('utf8');
 assert.ok(raw.includes('[Content_Types].xml'));assert.ok(raw.includes('xl/workbook.xml'));
 assert.ok(raw.includes('=1+1 &lt; &amp; è'));assert.ok(raw.includes('t="inlineStr"'));
 assert.ok(!raw.includes('<f>'));assert.ok(raw.includes('<v>1.2</v>'));
 assert.ok(!raw.includes('name="Storico"'));
});

test('anomaly report distinguishes missing entrance and overnight punches without implying payable hours',()=>{
 const s=fixture();
 const night=s.shifts.find(x=>x.id==='night');
 night.attendance={inAt:Date.parse('2026-12-13T23:00+01:00'),outAt:Date.parse('2026-12-14T01:00+01:00')};
 const missing=s.shifts.find(x=>x.id==='b1');missing.attendance={inAt:null,outAt:Date.parse('2026-12-15T12:00+01:00')};
 const r=report(s);
 assert.ok(sheet(r,'Anomalie').some(x=>x[3]==='Prestazione oltre mezzanotte da verificare'));
 assert.ok(sheet(r,'Anomalie').some(x=>x[3]==='Entrata non timbrata'));
 assert.equal(r.rows.find(x=>x.id==='night').clockedMinutes,120);
 assert.equal(r.rows.find(x=>x.id==='b1').clockedMinutes,null);
 assert.ok(sheet(r,'Riepilogo ore').slice(1).every(x=>x[4]==='Non disponibile'&&x[5]==='Non disponibile'));
});
