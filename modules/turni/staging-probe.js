'use strict';
// Private editor-only diagnostic generator, NOT injected into the candidate.
// Its future installation/execution requires separate TEST consent. No RPC,
// property write, trigger creation, deployment, network fetch or mail.
const Stage=require('./staging-plan');
function probe(binding,flags,api){
 const fail=code=>{throw Error(code);};
 const check=(v,code)=>{if(!v)fail(code);};
 const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
 const text=x=>String(x||'').trim().toLowerCase();
 check(binding&&binding.environment==='TEST'&&['central','admin','personal','staff'].includes(binding.role)&&hex(binding.owner)&&hex(binding.project),'PROBE_BINDING');
 const {Session,ScriptApp,PropertiesService,Utilities}=api;
 const digest=s=>{
  const b=Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,String(s),Utilities.Charset.UTF_8);
  check(Array.isArray(b)&&b.length===32&&b.every(x=>Number.isInteger(x)&&x>=-128&&x<=255),'PROBE_DIGEST');
  return b.map(x=>(x&255).toString(16).padStart(2,'0')).join('');
 };
 check(digest('abc')==='ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad','PROBE_DIGEST');
 const active=text(Session.getActiveUser().getEmail()),effective=text(Session.getEffectiveUser().getEmail());
 check(active&&active===effective&&digest(active)===binding.owner&&digest(ScriptApp.getScriptId())===binding.project,'PROBE_OWNER_OR_PROJECT');
 const props=PropertiesService.getScriptProperties();
 const readFlags=()=>Object.fromEntries(flags.map(k=>[k,props.getProperty(k)]));
 const observed=readFlags(),off=Object.values(observed).every(v=>v===null||v==='false');
 // Only classifications leave this function, never unexpected property values.
 const result={environment:'TEST',role:binding.role,flags:Object.fromEntries(flags.map(k=>[k,observed[k]===null?null:observed[k]==='false'?'false':'NOT_OFF'])),off};
 if(binding.role==='central'){
  check(hex(binding.archive)&&typeof api.archivioPonte==='function'&&typeof api.readMaintenance==='function','PROBE_BINDING');
  check(props.getProperty('ENVIRONMENT')==='DEV','PROBE_ENVIRONMENT');
  const book=api.archivioPonte(),title='Marianna – archivio test prestazioni (non usare per dati reali)';
  check(digest(book.getId())===binding.archive&&book.getName()===title&&book.getSpreadsheetTimeZone()==='Europe/Rome','PROBE_ARCHIVE');
  const lock=api.LockService.getScriptLock();
  check(lock.tryLock(1000),'PROBE_BUSY');
  try{
   const marker=api.readMaintenance(props);
   check(marker.active===null,'PROBE_ACTIVE');
   const sh=book.getSheetByName('Prestazioni'),cols=sh?.getMaxColumns(),rows=sh?.getMaxRows();
   check(cols===22&&sh.getLastColumn()===22&&Number.isSafeInteger(rows)&&rows>=1&&rows<=30001,'PROBE_SCHEMA');
   const headers=sh.getRange(1,1,1,22).getDisplayValues()[0];
   check(JSON.stringify(headers)===JSON.stringify(binding.headers),'PROBE_HEADERS');
   // Direct read of structural metadata; missing sheet data is not proof.
   const metadata=api.Sheets.Spreadsheets.get(book.getId(),{fields:'spreadsheetId,properties(title,timeZone),namedRanges,sheets(properties(sheetId,title,gridProperties),merges,protectedRanges,charts,conditionalFormats)'});
   check(metadata?.spreadsheetId===book.getId()&&metadata.properties?.title===title&&metadata.properties?.timeZone==='Europe/Rome'&&Array.isArray(metadata.sheets),'PROBE_METADATA');
   const target=metadata.sheets.filter(x=>x.properties?.sheetId===sh.getSheetId());
   check(target.length===1&&target[0].properties?.title==='Prestazioni'&&target[0].properties.gridProperties?.columnCount===22&&target[0].properties.gridProperties?.rowCount===rows,'PROBE_METADATA');
   const q=target[0];
   for(const k of ['merges','protectedRanges','charts','conditionalFormats'])check(q[k]===undefined||Array.isArray(q[k]),'PROBE_METADATA');
   check(metadata.namedRanges===undefined||Array.isArray(metadata.namedRanges),'PROBE_METADATA');
   // Hash user-entered values, notes and validations, rather than display
   // values. No row contents are returned or logged.
   const range="'Prestazioni'!A1:V"+rows;
   const data=api.Sheets.Spreadsheets.get(book.getId(),{ranges:[range],includeGridData:true,fields:'spreadsheetId,sheets(properties(sheetId),data(startRow,startColumn,rowData(values(userEnteredValue,note,dataValidation))))'});
   check(data?.spreadsheetId===book.getId()&&data.sheets?.length===1&&data.sheets[0].properties?.sheetId===sh.getSheetId()&&data.sheets[0].data?.length===1,'PROBE_GRID');
   const grid=data.sheets[0].data[0],rr=grid.rowData;
   check((grid.startRow??0)===0&&(grid.startColumn??0)===0&&Array.isArray(rr)&&rr.length>=1&&rr.length<=rows&&rr.every(r=>!r.values||Array.isArray(r.values)&&r.values.length<=22),'PROBE_GRID');
   check(headers.every((v,i)=>rr[0].values?.[i]?.userEnteredValue?.stringValue===v),'PROBE_GRID');
   const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
   const legacyDigest=digest(JSON.stringify(canonical({rows,cols,grid:rr})));
   const maintenance=api.readMaintenance(props);
   check(JSON.stringify(marker)===JSON.stringify(maintenance)&&JSON.stringify(observed)===JSON.stringify(readFlags()),'PROBE_DRIFT');
   result.archive={width:22,rows,headerVerified:true,legacyDigest,structure:{merges:q.merges?.length??0,protections:q.protectedRanges?.length??0,
    charts:metadata.sheets.reduce((n,x)=>n+(x.charts?.length??0),0),conditionalFormats:metadata.sheets.reduce((n,x)=>n+(x.conditionalFormats?.length??0),0),
    namedRanges:metadata.namedRanges?.length??0}};
   result.maintenance={idle:marker.active===null,paused:marker.pause!==null};
   result.triggerCount=ScriptApp.getProjectTriggers().filter(t=>t.getHandlerFunction()==='inviaNotificheProgrammateTest').length;
   // Optional post-stage probe. Do not initialize the application or write.
   result.runtime=typeof api.checkRuntime==='function'?api.checkRuntime():null;
  }finally{lock.releaseLock();}
 }
 check(JSON.stringify(observed)===JSON.stringify(readFlags()),'PROBE_DRIFT');
 return result;
}
function source(binding){
 const keys=['environment','role','owner','project',...(binding?.role==='central'?['archive','headers']:[])].sort();
 if(!binding||JSON.stringify(Object.keys(binding).sort())!==JSON.stringify(keys)||binding.environment!=='TEST'||!['central','admin','personal','staff'].includes(binding.role)||![binding.owner,binding.project,...(binding.role==='central'?[binding.archive]:[])].every(x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)))throw Error('PROBE_BINDING');
 if(binding.role==='central'&&JSON.stringify(binding.headers)!==JSON.stringify(require('./install-plan').legacyHeaders))throw Error('PROBE_HEADERS');
 const central=binding.role==='central';
 // Use only supplied hash bindings from the independently verified private
 // plan. No raw email or project identifier in generated source.
 return 'function turniStageOwnerProbeTest_(){return ('+probe.toString()+')('+JSON.stringify(binding)+','+JSON.stringify(Stage.flags)+',{Session,ScriptApp,PropertiesService,Utilities'+(central?',LockService,Sheets,archivioPonte:archivioPonte_,readMaintenance:notifMaintenanceReadTest_,checkRuntime:typeof turniBuildModulesTest_===\'function\'?()=>{const {D,R,P,V}=turniBuildModulesTest_();return V.check(D,R,P,Utilities);}:null':'')+'});}\n';
}
module.exports={source};
