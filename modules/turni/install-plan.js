'use strict';
// Offline-only planning. This module has no Google services, credentials,
// network, installer, trigger, or mechanism to execute a plan.
const TurniInstallPlan=(()=>{
 const title='Marianna – archivio test prestazioni (non usare per dati reali)';
 const check=(v,code)=>{if(!v)throw Object.assign(Error(code),{code});};
 const roles=['central','admin','personal','staff'];
 const expected={central:59,admin:82,personal:75,staff:35};
 const cell=v=>({userEnteredValue:typeof v==='number'?{numberValue:v}:{stringValue:v}});
 function inventory(input){
  check(input&&input.environment==='TEST'&&input.title===title&&input.timezone==='Europe/Rome','ARCHIVE_NOT_AUTHORIZED');
  check(Array.isArray(input.sheets)&&input.sheets.every(s=>s&&typeof s.name==='string'&&Number.isSafeInteger(s.id)&&s.id>=0),'INVALID_INVENTORY');
  check(new Set(input.sheets.map(s=>s.id)).size===input.sheets.length&&new Set(input.sheets.map(s=>s.name)).size===input.sheets.length,'INVALID_INVENTORY');
  return input.sheets;
 }
 function prepare(D,R,P,digest,input,ids){
  const existing=inventory(input),names=P.names,keys=Object.keys(names);
  check(ids&&Object.keys(ids).sort().join(',')===keys.sort().join(',')&&Object.values(ids).every(x=>Number.isSafeInteger(x)&&x>=0&&x<=2147483647)&&new Set(Object.values(ids)).size===6,'INVALID_SHEET_BINDING');
  check(!existing.some(s=>Object.values(names).some(n=>s.name.trim().toLowerCase()===n.toLowerCase())||Object.values(ids).includes(s.id)),'INSTALL_COLLISION');
  const rows=P.initialRows(R,D,digest),requests=[];
  for(const key of Object.keys(names)){
   const width=rows[key][0].length;
   requests.push({addSheet:{properties:{sheetId:ids[key],title:names[key],gridProperties:{rowCount:1000,columnCount:width,frozenRowCount:1}}}});
   requests.push({updateCells:{start:{sheetId:ids[key],rowIndex:0,columnIndex:0},rows:rows[key].map(r=>({values:r.map(cell)})),fields:'userEnteredValue'}});
  }
  return {environment:'TEST',schemaVersion:R.schemaVersion,ids:{...ids},names:{...names},requests,initialDigest:rows.meta[1][2],
   preserved:existing.map(s=>({id:s.id,name:s.name})),requiresSeparateAuthorization:true,executable:false};
 }
 // An observation is NOT authority to retry installation.
 function inspect(plan,observed){
  const sheets=inventory(observed);
  const added=Object.entries(plan.ids).map(([key,id])=>({id,name:plan.names?.[key]}));
  check(added.every(s=>typeof s.name==='string'),'INVALID_INVENTORY');
  const intact=plan.preserved.every(s=>sheets.some(x=>x.id===s.id&&x.name===s.name));
  if(!intact)return 'LEGACY_INVENTORY_CHANGED';
  const matches=added.filter(s=>sheets.some(x=>x.id===s.id&&x.name===s.name)).length;
  const collisions=sheets.some(s=>added.some(a=>(s.id===a.id||s.name===a.name)&&!(s.id===a.id&&s.name===a.name)));
  if(collisions)return 'REVIEW_REQUIRED';
  if(matches===0&&sheets.length===plan.preserved.length)return 'NO_ADDITIONS_OBSERVED';
  if(matches===6&&sheets.length===plan.preserved.length+6)return 'SCHEMA_PRESENT_VERIFY_CONTENT';
  return 'REVIEW_REQUIRED';
 }
 function readiness(e){
  const missing=[];
  if(!e||e.environment!=='TEST')return {ready:false,missing:['TEST_ENVIRONMENT']};
  for(const role of roles){
   const b=e.baseline?.[role];
   if(!b||b.version!==expected[role]||b.fresh!==true||b.editorReconciled!==true)missing.push('BASELINE_'+role);
   if(!b||b.backupVerified!==true||b.rollbackVerified!==true)missing.push('BACKUP_'+role);
  }
  for(const [field,code] of [['archiveBackupVerified','ARCHIVE_BACKUP'],['schemaReviewed','SCHEMA_REVIEW'],['runtimeVerified','RUNTIME'],['authVerified','AUTH'],['parityVerified','PARITY'],['releasePathVerified','RELEASE_PATH'],['writerIsolationVerified','WRITER_ISOLATION'],['specificTestConsent','TEST_CONSENT']]){
   if(e[field]!==true)missing.push(code);
  }
  return {ready:missing.length===0,missing};
 }

 // Independent offline plan: extension of the existing Prestazioni sheet.
 // The caller must provide a complete, normalized observation. No I/O,
 // no executable batch, no change to the original 22-column contract.
 const legacyHeaders=Object.freeze(['ID prestazione','Data inserimento','Data servizio','ID persona','Persona','Ora inizio','Ora fine','Ore','Attività','Mezzo','Costo biglietti (€)','Forfait (€)','Compenso ore (€)','Totale (€)','Stato verifica','Segnalazione duplicato','Fonte registrazione','ID utente approvatore','Data approvazione','Note','ID saldo','Stato pagamento']);
 const extensionHeaders=Object.freeze(['Inizio servizio ISO','Fine servizio ISO']);
 const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
 const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const blankCell=v=>v===null||(v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===0);
 function serviceObservation(input){
  const sheets=inventory(input),p=input.performance;
  check(p&&sheets.some(s=>s.name==='Prestazioni'&&s.id===p.id),'SERVICE_SHEET_BINDING');
  check(Number.isSafeInteger(p.gridColumns)&&p.gridColumns>=22&&p.gridColumns<=18278&&Number.isSafeInteger(p.gridRows)&&p.gridRows>=1&&p.gridRows<=30001,'SERVICE_GRID');
  check([22,24].includes(p.lastColumn)&&equal(p.legacyHeaders,legacyHeaders)&&hash(p.legacyDigest),'SERVICE_LEGACY_SCHEMA');
  // The verifier must normalize every existing W/X cell in the grid, not
  // merely the visible nonempty rows. Include entered value (formula or
  // literal), note, validation and other reserved-cell metadata; omit default
  // formatting. Missing entries are not proof of emptiness.
  const width=Math.min(2,p.gridColumns-22);
  check(Array.isArray(p.reservedCells)&&p.reservedCells.length===(width?p.gridRows:0)&&p.reservedCells.every(r=>Array.isArray(r)&&r.length===width),'SERVICE_RESERVED_OBSERVATION');
  check(p.mergeFree===true&&p.protectionFree===true,'SERVICE_RESERVED_REVIEW');
  return {sheets,p,width};
 }
 function prepareExtension(input){
  const {sheets,p}=serviceObservation(input);
  check(p.lastColumn===22&&p.reservedCells.every(r=>r.every(blankCell)),'SERVICE_EXTENSION_COLLISION');
  const requests=[];
  if(p.gridColumns<24)requests.push({appendDimension:{sheetId:p.id,dimension:'COLUMNS',length:24-p.gridColumns}});
  requests.push({updateCells:{start:{sheetId:p.id,rowIndex:0,columnIndex:22},rows:[{values:extensionHeaders.map(cell)}],fields:'userEnteredValue'}});
  return {environment:'TEST',operation:'EXTEND_PRESTAZIONI',sheetId:p.id,legacyDigest:p.legacyDigest,gridRows:p.gridRows,originalGridColumns:p.gridColumns,
   expectedGridColumns:Math.max(p.gridColumns,24),preserved:sheets.map(s=>({id:s.id,name:s.name})),requests,
   requiresSeparateAuthorization:true,executable:false};
 }
 function inspectExtension(plan,input){
  const {sheets,p}=serviceObservation(input);
  check(plan&&plan.environment==='TEST'&&plan.operation==='EXTEND_PRESTAZIONI'&&plan.executable===false&&plan.sheetId===p.id,'SERVICE_PLAN_BINDING');
  if(!equal(plan.preserved,sheets.map(s=>({id:s.id,name:s.name})))||p.legacyDigest!==plan.legacyDigest||p.gridRows!==plan.gridRows)return 'LEGACY_INVENTORY_CHANGED';
  if(p.lastColumn===22&&p.gridColumns===plan.originalGridColumns&&p.reservedCells.every(r=>r.every(blankCell)))return 'NO_EXTENSION_OBSERVED';
  const expected=extensionHeaders.map(cell);
  if(p.lastColumn===24&&p.gridColumns===plan.expectedGridColumns&&p.reservedCells[0]?.every((c,i)=>equal(c,expected[i]))&&p.reservedCells.slice(1).every(r=>r.every(blankCell)))return 'EXTENSION_PRESENT_VERIFY_CONTENT';
  return 'REVIEW_REQUIRED';
 }
 return Object.freeze({prepare,inspect,readiness,prepareExtension,inspectExtension,legacyHeaders,extensionHeaders});
})();
if(typeof module!=='undefined'&&module.exports)module.exports=TurniInstallPlan;
