'use strict';

/** Central TEST-only storage port. Services and configuration are server-injected.
 * No installer, trigger, global RPC, credential, or default archive.
 * Requires exclusive central ownership of these sheets: human edits and other
 * writers are NOT supported. Sheets has no native conditional batch update.
 */
const TurniSheetsPort=(()=>{
  const names=Object.freeze({
    meta:'Turni meta',requests:'Turni disponibilità',shifts:'Turni pianificati',
    journal:'Turni eventi',receipts:'Turni comandi',notificationLedger:'Turni avvisi'
  });
  const metaHead=['Schema','Versione','Digest','Ultimo comando','Intent pendente'];
  const rowHead=['Chiave','Ordine','Payload JSON'];
  const fail=code=>{throw Object.assign(new Error(code),{code});};
  const check=(v,code)=>{if(!v)fail(code);};
  const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const cell=v=>({userEnteredValue:typeof v==='number'?{numberValue:v}:{stringValue:v}});
  const values=arr=>({values:arr.map(cell)});
  const maxRows=10000, maxBytes=1500000;
  function create(R,services,config,digest){
    check(config&&config.environment==='TEST'&&typeof config.archiveId==='string'&&config.archiveId.length>0&&
      config.archiveTitle==='Marianna – archivio test prestazioni (non usare per dati reali)'&&
      typeof config.assertWriter==='function','ARCHIVE_NOT_AUTHORIZED');
    const {SpreadsheetApp,Sheets,LockService}=services;
    const tables=R.names;
    let locked=false;
    const sheetIds=config.sheetIds;
    check(sheetIds&&Object.keys(sheetIds).sort().join(',')===Object.keys(names).sort().join(',')&&
      Object.values(sheetIds).every(x=>Number.isSafeInteger(x)&&x>=0)&&
      new Set(Object.values(sheetIds)).size===6,'INVALID_SHEET_BINDING');
    const guard=()=>{
      check(locked,'CENTRAL_LOCK_REQUIRED');
      check(config.assertWriter()===true,'CENTRAL_WRITER_NOT_AUTHORIZED');
      const book=SpreadsheetApp.openById(config.archiveId);
      check(book.getId()===config.archiveId&&book.getName()===config.archiveTitle&&
        book.getSpreadsheetTimeZone()==='Europe/Rome','ARCHIVE_NOT_AUTHORIZED');
      const result={};
      for(const [key,name] of Object.entries(names)){
        const sheet=book.getSheetByName(name);
        check(sheet&&sheet.getSheetId()===sheetIds[key],'INVALID_SHEET_BINDING');
        check(sheet.getLastColumn()===(key==='meta'?5:3),'INVALID_SHEET_SCHEMA');
        check(sheet.getLastRow()<=(key==='meta'?2:maxRows+1),'STORAGE_CAPACITY_EXCEEDED');
        result[key]=sheet;
      }
      return result;
    };
    function readRows(sh,width){
      const n=sh.getLastRow();
      check(n>=1,'INVALID_SHEET_SCHEMA');
      const range=sh.getRange(1,1,n,width);
      // Reject formulas even if the cached value happens to be valid.
      check(range.getFormulas().every(r=>r.every(v=>v==='')),'FORMULA_IN_STORAGE');
      return range.getValues();
    }
    function meta(sh){
      const rows=readRows(sh,5);
      check(rows.length===2&&eq(rows[0],metaHead),'INVALID_SHEET_SCHEMA');
      const [schemaVersion,version,digestValue,marker,intent]=rows[1];
      check(typeof marker==='string'&&typeof intent==='string','INVALID_STORAGE_META');
      let pending=null;
      if(intent!==''){
        try{pending=JSON.parse(intent);}catch(e){fail('INVALID_STORAGE_INTENT');}
        check(pending&&eq(Object.keys(pending).sort(),['fromDigest','fromVersion','operationId','toDigest','toVersion']),'INVALID_STORAGE_INTENT');
      }
      return {schemaVersion,version,digest:digestValue,lastCommit:marker||null,pending};
    }
    function snapshot(sheets){
      const m=meta(sheets.meta),tablesData={},positions={};
      for(const n of tables){
        const rows=readRows(sheets[n],3);
        check(eq(rows[0],rowHead),'INVALID_SHEET_SCHEMA');
        positions[n]=new Map();
        tablesData[n]=rows.slice(1).map((r,i)=>{
          const [key,ordinal,payload]=r;
          check(!positions[n].has(key),'DUPLICATE_STORAGE_KEY');
          positions[n].set(key,i+1);
          return {key,ordinal,payload};
        });
      }
      const image={schemaVersion:m.schemaVersion,version:m.version,digest:m.digest,lastCommit:m.lastCommit,tables:tablesData};
      R.decode(image,digest);
      return {image,positions,pending:m.pending};
    }
    function write(requests){
      check(requests.length>0,'EMPTY_BATCH');
      // Bounded batch size. UTF-16 * 3 is a conservative UTF-8 upper bound.
      check(JSON.stringify(requests).length*3<=maxBytes,'STORAGE_BATCH_TOO_LARGE');
      SpreadsheetApp.flush();
      Sheets.Spreadsheets.batchUpdate({requests},config.archiveId);
      return true;
    }
    function update(sh,row,col,arr){
      return {updateCells:{start:{sheetId:sh.getSheetId(),rowIndex:row,columnIndex:col},rows:[values(arr)],fields:'userEnteredValue'}};
    }
    function sameIntent(a,b){
      return a&&b&&['operationId','fromVersion','fromDigest','toVersion','toDigest'].every(k=>a[k]===b[k]);
    }
    function baseline(image,p){
      check(image.version===p.fromVersion&&image.digest===p.fromDigest,'STALE_STORAGE_BASELINE');
    }
    function buildBatch(sheets,s,p,changes){
        const requests=[];
        const next=JSON.parse(JSON.stringify(s.image));
        for(const n of tables){
          const change=changes[n];
          check(change&&Array.isArray(change.upserts)&&Array.isArray(change.deletes)&&change.deletes.length===0,'INVALID_STORAGE_DIFF');
          const sh=sheets[n],existing=s.positions[n],append=[];
          const map=new Map(next.tables[n].map(x=>[x.key,x]));
          const seen=new Set();
          for(const row of change.upserts){
            check(!seen.has(row.key),'DUPLICATE_STORAGE_KEY');seen.add(row.key);
            const arr=[row.key,row.ordinal,row.payload];
            if(existing.has(row.key)){
              check(n!=='journal'&&n!=='receipts','IMMUTABLE_HISTORY_CHANGED');
              requests.push(update(sh,existing.get(row.key),0,arr));
            }else append.push(values(arr));
            map.set(row.key,row);
          }
          check(map.size<=maxRows,'STORAGE_CAPACITY_EXCEEDED');
          if(append.length)requests.push({appendCells:{sheetId:sh.getSheetId(),rows:append,fields:'userEnteredValue'}});
          next.tables[n]=[...map.values()];
        }
        Object.assign(next,{version:p.toVersion,digest:p.toDigest,lastCommit:p.operationId});
        R.decode(next,digest);
        requests.push(update(sheets.meta,1,1,[p.toVersion,p.toDigest,p.operationId]));
        check(JSON.stringify(requests).length*3<=maxBytes,'STORAGE_BATCH_TOO_LARGE');
        return requests;
    }
    return Object.freeze({
      exclusive(fn){
        check(!locked,'NESTED_CENTRAL_LOCK');
        const lock=LockService.getScriptLock();
        check(lock.tryLock(15000),'CENTRAL_LOCK_BUSY');
        locked=true;
        try{return fn();}finally{locked=false;lock.releaseLock();}
      },
      // Only a private central caller may supply its already-held script lock.
      // No callback, writes or nested acquisition on this read-only path.
      readForBell(lock){
        check(!locked&&lock&&typeof lock.hasLock==='function'&&lock.hasLock(),'CENTRAL_LOCK_REQUIRED');
        locked=true;
        try{const s=snapshot(guard());check(!s.pending,'STORAGE_RECONCILIATION_REQUIRED');return R.decode(s.image,digest);}
        finally{locked=false;}
      },
      load(){return snapshot(guard()).image;},
      pending(){return meta(guard().meta).pending;},
      begin(p){
        const sheets=guard(),s=snapshot(sheets);
        check(!s.pending,'STORAGE_RECONCILIATION_REQUIRED');baseline(s.image,p);
        return write([update(sheets.meta,1,4,[JSON.stringify(p)])]);
      },
      preflight(p,changes){
        const sheets=guard(),s=snapshot(sheets);
        check(!s.pending,'STORAGE_RECONCILIATION_REQUIRED');baseline(s.image,p);
        buildBatch(sheets,s,p,changes);
        return true;
      },
      commit(p,changes){
        const sheets=guard(),s=snapshot(sheets);
        check(sameIntent(s.pending,p),'STORAGE_INTENT_MISMATCH');baseline(s.image,p);
        return write(buildBatch(sheets,s,p,changes));
      },
      finish(p){
        const sheets=guard(),s=snapshot(sheets);
        check(sameIntent(s.pending,p)&&s.image.version===p.toVersion&&s.image.digest===p.toDigest&&
          s.image.lastCommit===p.operationId,'STORAGE_COMMIT_UNVERIFIED');
        return write([update(sheets.meta,1,4,[''])]);
      }
    });
  }
  function initialRows(R,D,digest){
    const image=R.encode(D.empty(),digest);
    return Object.fromEntries(Object.keys(names).map(n=>[n,n==='meta'?[metaHead.slice(),
      [R.schemaVersion,0,image.digest,'','']]:[rowHead.slice()]]));
  }
  return Object.freeze({create,initialRows,names});
})();
if(typeof module!=='undefined'&&module.exports)module.exports=TurniSheetsPort;
