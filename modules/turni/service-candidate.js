'use strict';
// Combined review-only candidate. No release API, no writer activation.
// The accounting helpers are scoped and initialized lazily per project.
const T=require('./candidate'),R=require('./service-readers'),C=require('./service-corrections'),J=require('./service-journal'),P=require('./service-reports'),G=require('./service-guards'),E=require('./service-evidence'),W=require('./service-writer'),X=require('./service-handoff');
const roles=['central','admin','personal','staff'],key=n=>n+'|SERVER_JS',helper=key('TurniServiceCandidateTest');
const files=[...T.files,'service-interval.js'];
const names=['turniExtendedRows_','turniServiceInterval_','turniServiceDuration_','turniServiceClock_','turniCorrectionInput_','turniCorrectionOverlap_','turniJournalRow_','turniJournalPlan_','turniJournalReadRow_','turniReportIntervalText_'];
const check=(v,code)=>{if(!v)throw Object.assign(Error(code),{code});};
function once(s,a,b){check(typeof s==='string'&&s.split(a).length===2,'SERVICE_CANDIDATE_ANCHOR');return s.replace(a,b);}
function diff(a,b){return [...new Set([...Object.keys(a),...Object.keys(b)])].filter(k=>a[k]!==b[k]).sort();}
function scopedRuntime(sources){
 const body=R.runtimeSource(sources['domain.js'],sources['service-interval.js'])+C.runtimeSource()+J.runtimeSource()+P.runtimeSource();
 return 'var turniServiceCacheTest_;\nfunction turniServiceRuntimeTest_(){\n if(turniServiceCacheTest_)return turniServiceCacheTest_;\n'+body+
 '\n return turniServiceCacheTest_=Object.freeze({'+names.join(',')+',headers});\n}\n'+
 names.map(n=>'function '+n+'(...args){return turniServiceRuntimeTest_().'+n+'(...args);}\n').join('')+
 'function turniServiceHeadersTest_(){return turniServiceRuntimeTest_().headers.slice();}\n';
}
function patch(input,sources){
 const out=Object.fromEntries(roles.map(r=>[r,{...input[r]}])),c=out.central,s=out.staff;
 const required=['Codice','RegistrazionePrestazioniPonteTest','PagamentiCentraliPonteTest','ReportPrestazioniPonteTest','RettificheSaldateTest','CorrezioniPrestazioniTest','FlussoCorrezioniPrestazioniTest','ArchivioCorrezioniPrestazioniTest','NotificheComuniTest','ArchivioAdminMultiTest'];
 for(const n of required)check(typeof c[key(n)]==='string','SERVICE_CANDIDATE_UNIT_MISSING');
 for(const n of ['Codice','NotificheComuniTest'])check(typeof s[key(n)]==='string','SERVICE_CANDIDATE_UNIT_MISSING');
 for(const role of ['central','staff']){
  check(!Object.hasOwn(out[role],helper),'SERVICE_CANDIDATE_COLLISION');
  for(const src of Object.values(out[role]))for(const n of [...names,'turniServiceRuntimeTest_','turniServiceCacheTest_','turniServiceHeadersTest_','turniServiceSchemaGuardTest_'])
   check(!new RegExp('\\b(?:function|const|let|var)\\s+'+n+'\\b').test(src),'SERVICE_CANDIDATE_COLLISION');
 }
 const read=R.patch({'PonteArchivioPrivatoTest.gs':c[key('Codice')],...Object.fromEntries(['PagamentiCentraliPonteTest','ReportPrestazioniPonteTest','RettificheSaldateTest'].map(n=>[n+'.gs',c[key(n)]]))});
 const cor=C.patch(c[key('RegistrazionePrestazioniPonteTest')],c[key('CorrezioniPrestazioniTest')],c[key('FlussoCorrezioniPrestazioniTest')]);
 const j=J.patch(c[key('ArchivioCorrezioniPrestazioniTest')],c[key('NotificheComuniTest')],read.sources['RettificheSaldateTest.gs'],cor.flow);
 // Staff has its own common module and no central correction writer.
 const staffJournal=J.patch(c[key('ArchivioCorrezioniPrestazioniTest')],s[key('NotificheComuniTest')],read.sources['RettificheSaldateTest.gs'],cor.flow);
 const p=P.patch(read.sources['ReportPrestazioniPonteTest.gs'],s[key('Codice')],read.sources['PonteArchivioPrivatoTest.gs']);
 const g=G.patch(c[key('RegistrazionePrestazioniPonteTest')],p.staff,p.centralArchive,c[key('ArchivioAdminMultiTest')]);
 c[key('Codice')]=g.archive;
 check(!g.registration.includes('function registraPrestazioneEstesaTurniTest_('),'SERVICE_CANDIDATE_COLLISION');
 const writer=W.patch(g.registration);
 check(writer.writerAllowed===false&&writer.deployable===false,'SERVICE_CANDIDATE_GATE');
 c[key('RegistrazionePrestazioniPonteTest')]=g.registration+'\n'+cor.validator+'\n'+writer.writer;
 c[key('CorrezioniPrestazioniTest')]=cor.correction;
 c[key('FlussoCorrezioniPrestazioniTest')]=j.flow;
 c[key('ArchivioCorrezioniPrestazioniTest')]=once(once(j.archive,'JSON.stringify(headers))throw Error("Schema esteso non conforme.");','JSON.stringify(turniServiceHeadersTest_()))throw Error("Schema esteso non conforme.");'),'schema.shifts.concat(headers)','schema.shifts.concat(turniServiceHeadersTest_())');
 c[key('RettificheSaldateTest')]=j.paid;
 c[key('ReportPrestazioniPonteTest')]=p.centralReport;
 c[key('PagamentiCentraliPonteTest')]=read.sources['PagamentiCentraliPonteTest.gs'];
 c[key('ArchivioAdminMultiTest')]=g.admin;
 c[key('NotificheComuniTest')]=j.common;
 s[key('Codice')]=g.staff;s[key('NotificheComuniTest')]=staffJournal.common;
 // Until extended handoff/notification evidence is ready, block even a
 // proposed schema change from enabling turni on the extended archive.
 const helperKey=key('TurniBridgeCandidateTest');
 check(typeof c[helperKey]==='string','SERVICE_CANDIDATE_UNIT_MISSING');
 const guard='function turniServiceSchemaGuardTest_(book){const sh=book.getSheetByName("Prestazioni");if(!sh||sh.getLastColumn()!==22)throw Error("TURNI_EXTENDED_SCHEMA_BLOCKED");}\n';
 let bridge=c[helperKey];
 bridge=once(bridge,"throw Error('TURNI_ARCHIVE');\n      const sh=book.getSheetByName('Persone');","throw Error('TURNI_ARCHIVE');\n      turniServiceSchemaGuardTest_(book);\n      const sh=book.getSheetByName('Persone');");
 bridge=once(bridge,"throw Error('TURNI_ARCHIVE');\n          return book;","throw Error('TURNI_ARCHIVE');\n          turniServiceSchemaGuardTest_(book);\n          return book;");
 const bookEnd="throw Error('TURNI_ARCHIVE');return b;};";
 check(bridge.split(bookEnd).length===3,'SERVICE_CANDIDATE_ANCHOR');
 bridge=bridge.split(bookEnd).join("throw Error('TURNI_ARCHIVE');turniServiceSchemaGuardTest_(b);return b;};");
 bridge=once(bridge,"throw Error('TURNI_ARCHIVE');\n  const {D,R,P,V,Q,B}","throw Error('TURNI_ARCHIVE');\n  turniServiceSchemaGuardTest_(book);\n  const {D,R,P,V,Q,B}");
 c[helperKey]=bridge;
 // A schema-extension correction is not an alternate writer activation path.
 c[key('ArchivioCorrezioniPrestazioniTest')]=once(c[key('ArchivioCorrezioniPrestazioniTest')],"const book=contestoArchivioPrestazioniTest_(identity,role);\n if(confirmed!==true","const book=contestoArchivioPrestazioniTest_(identity,role);\n turniServiceSchemaGuardTest_(book);\n if(confirmed!==true");
 // A paid adjustment may extend the effective interval without changing
 // the physical row. Do not allow this alternative to bypass the schema gate.
 c[key('ArchivioCorrezioniPrestazioniTest')]=once(c[key('ArchivioCorrezioniPrestazioniTest')],"const cmd=JSON.parse(json);\n if(!cmd||!(role===","const cmd=JSON.parse(json);\n if(cmd?.edit&&(Object.hasOwn(cmd.edit,'startLocal')||Object.hasOwn(cmd.edit,'endLocal')))throw Error('TURNI_EXTENDED_SCHEMA_BLOCKED');\n if(!cmd||!(role===");
 // No new public routes, no change to existing manifests.
 for(const role of ['central','staff'])out[role][helper]=scopedRuntime(sources)+(role==='central'?guard:'');
 return out;
}
function prepare(web,head,sources){
 const evidence=X.patch(E.patch(sources));
 const base=T.prepare(web,head,evidence),w=patch(base.web,sources),h=patch(base.head,sources);
 for(const role of roles){
  check(JSON.stringify(diff(w[role],h[role]))===JSON.stringify(diff(web[role],head[role])),'SERVICE_CANDIDATE_DELTA_CHANGED');
  for(const k of diff(web[role],head[role]))check(w[role][k]===web[role][k]&&h[role][k]===head[role][k],'SERVICE_CANDIDATE_DELTA_MODIFIED');
  check(w[role]['appsscript|JSON']===web[role]['appsscript|JSON'],'SERVICE_CANDIDATE_MANIFEST');
 }
 return {web:w,head:h,changes:Object.fromEntries(roles.map(r=>[r,diff(web[r],w[r])])),executable:false,releaseAllowed:false,writerAllowed:false,blockers:[...base.blockers,'EXTENDED_WRITER_RUNTIME_NOT_VERIFIED','EXTENDED_EVIDENCE_RUNTIME_NOT_VERIFIED','REMAINING_CONSUMERS','SCHEMA_CONSENT_REQUIRED']};
}
module.exports={files,prepare,scopedRuntime};
