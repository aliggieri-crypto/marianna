// Eseguire dal repository: node --test tests/correzioni-economiche.test.cjs
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const ctx=vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(__dirname,'../backend/CorrezioniEconomicheTest.gs'),'utf8'),ctx);
const prepare=ctx.preparaCorrezioneEconomicaTest_;
const options={today:'2026-12-09',reason:'Correzione dimostrativa',cancel:false,categories:['Categoria A','Categoria B']};
const expense=['s1','2026-12-09T12:00:00Z','2026-12-09','Categoria A','Esempio',35,'utente-test','','Contanti'];
const edit={date:'2026-12-08',category:'Categoria B',description:'Esempio corretto',amountCents:4200,notes:'Nota',source:'Postepay'};
test('spesa: tutti i campi modificabili e metadati originali preservati',()=>{
 const p=prepare('spesa',expense,edit,options);
 assert.deepEqual(Array.from(p.after),['s1','2026-12-09T12:00:00Z','2026-12-08','Categoria B','Esempio corretto',42,'utente-test','Nota','Postepay']);
 assert.equal(expense[5],35);
 assert.deepEqual(Array.from(ctx.chiaviVerificaCorrezioneTest_(p)),['spesa|s1|Poste','spesa|s1|Postepay','spesa|s1|Contanti','spesa|s1|Non specificato']);
});
test('spesa: rifiuta input non valido e motivo mancante',()=>{
 for(const patch of [{date:'2026-02-30'},{date:'2026-12-10'},{category:'Sconosciuta'},{amountCents:3.5},{amountCents:0},{source:'Sconosciuta'},{notes:'a\nb'},{extra:'non ammesso'}]){
  assert.throws(()=>prepare('spesa',expense,{...edit,...patch},options));
 }
 assert.throws(()=>prepare('spesa',expense,edit,{...options,reason:' '}));
});
test('annullamento: conserva il prima, non altera la riga originale',()=>{
 const p=prepare('spesa',expense,{}, {...options,cancel:true});
 assert.equal(p.after,null);assert.equal(p.operation,'ANNULLA');assert.equal(p.before[5],35);
 assert.throws(()=>prepare('spesa',expense,edit,{...options,cancel:true}));
 assert.throws(()=>prepare('compenso',expense,edit,options));
});
test('entrata: arretrati compresi nel totale',()=>{
 const row=['i1','2026-12-01','Pensione',100,'Dicembre',0,'','Poste'];
 const data={date:'2026-12-01',kind:'Pensione',amountCents:10000,period:'Dicembre',arrearsCents:1000,notes:'Nota',destination:'Poste'};
 assert.equal(prepare('entrata',row,data,options).after[5],10);
 assert.throws(()=>prepare('entrata',row,{...data,arrearsCents:10001},options));
});
test('trasferimento: conserva un unico movimento e controlla la direzione',()=>{
 const row=['t1','2026-12-01','Poste','Contanti',100,'utente-test',''];
 const data={date:'2026-12-02',source:'Poste',destination:'Postepay',amountCents:5000,notes:''};
 assert.equal(prepare('trasferimento',row,data,options).after[3],'Postepay');
 assert.throws(()=>prepare('trasferimento',row,{...data,destination:'Poste'},options));
});
test('movimento esterno: causali, modalità e rimborso coerenti',()=>{
 const row=['e1','2026-12-01','Entrata','Contanti','Persona fittizia','Contanti','Altro movimento',100,'','utente-test','2026-12-01T12:00:00Z'];
 const data={date:'2026-12-01',direction:'Uscita',account:'Postepay',person:'Persona fittizia',channel:'Bonifico',reason:'Rimborso spesa anticipata',amountCents:9000,notes:'Ricevuta dimostrativa'};
 assert.equal(prepare('esterno',row,data,options).after[7],90);
 assert.throws(()=>prepare('esterno',row,{...data,notes:''},options));
 assert.throws(()=>prepare('esterno',row,{...data,account:'Contanti'},options));
});
