'use strict';
// Offline-only planning. This module has no Google services, credentials,
// network, installer, trigger, or mechanism to execute a plan.
const TurniInstallPlan=(()=>{
 const title='Marianna – archivio test prestazioni (non usare per dati reali)';
 const check=(v,code)=>{if(!v)throw Object.assign(Error(code),{code});};
 const roles=['central','admin','personal','staff'];
 const expected={central:59,admin:81,personal:74,staff:35};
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
 return Object.freeze({prepare,inspect,readiness});
})();
if(typeof module!=='undefined'&&module.exports)module.exports=TurniInstallPlan;
