const {test}=require('node:test'),assert=require('node:assert/strict');
const {makeFixture}=require('../tools/staff-isolated-fixture.cjs');
test('real staff token verification: distinct temporary links and invalid credentials rejected before archive read',()=>{
 const f=makeFixture();
 for(const [i,t] of f.tokens.entries())assert.equal(f.rpc('verificaLinkPersonaleTest',[t]).person,f.roles[i]);
 const n=f.opens();
 for(const t of ['',null,'a'.repeat(63),'Z'.repeat(64),'0'.repeat(64)])assert.throws(()=>f.rpc('verificaLinkPersonaleTest',[t]),/Collegamento non valido/);
 assert.equal(f.opens(),n);
});
test('real staff summary and individual shift access scope data to credential',()=>{
 const f=makeFixture();
 for(const [i,t] of f.tokens.entries()){
  const r=f.rpc('riepilogoPersonaleTest',[t,f.day,f.day]);
  assert.equal(r.person,f.roles[i].toLowerCase());assert.equal(r.rows.length,1);assert.equal(r.rows[0].id,f.ids[i]);
  assert.equal(r.totals.approvedDue,i?2400:1000);
  assert.equal(f.rpc('datiSegnalazionePersonaleTest',[t,f.ids[i]]).id,f.ids[i]);
  assert.throws(()=>f.rpc('datiSegnalazionePersonaleTest',[t,f.ids[1-i]]),/Prestazione non disponibile/);
 }
});
test('revocation and ambiguous digest fail closed; other role retains access',()=>{
 const f=makeFixture();const [a,b]=f.tokens;
 f.props.delete('STAFF_LINK_SARA');
 assert.throws(()=>f.rpc('verificaLinkPersonaleTest',[a]),/Collegamento non valido/);
 assert.throws(()=>f.rpc('riepilogoPersonaleTest',[a,f.day,f.day]),/Collegamento non valido/);
 assert.equal(f.rpc('verificaLinkPersonaleTest',[b]).person,'Sonia');
 f.props.set('STAFF_LINK_SARA',f.hash(f.salt+':'+b));
 assert.throws(()=>f.rpc('verificaLinkPersonaleTest',[b]),/Collegamento non valido/);
});
test('archive guard and deny-by-default fixture RPC',()=>{
 const f=makeFixture();f.props.set('SPREADSHEET_ID','synthetic-wrong-archive');
 assert.throws(()=>f.rpc('verificaLinkPersonaleTest',[f.tokens[0]]),/Solo archivio TEST/);
 assert.equal(f.opens(),0);
 assert.throws(()=>f.rpc('registraPersonaleTest',[f.tokens[0],{}]),/Fixture RPC denied/);
});
