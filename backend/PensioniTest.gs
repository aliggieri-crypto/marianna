/**
 * Pensioni ricorrenti — esclusivamente archivio di TEST.
 * Progetto amministrativo privato, mai nel progetto pubblico del personale.
 * Una riga di "Pensioni" rappresenta un intervallo di mesi con importo costante.
 * I mesi sono calcolati a richiesta: NON vengono create entrate fittizie.
 */
const PENSIONI_TEST=Object.freeze({
  name:'Pensioni',audit:'Audit',maxMonths:600,maxCents:100000000
});

function elencoPensioniTest(from,to){
  checkAdmin_();
  verificaPeriodoPensioni_(from,to);
  const book=getPrestazioniSheet_().getParent();
  const segments=segmentiPensioni_(book),groups={};
  segments.forEach(function(s){
    const key=s.type.toLocaleLowerCase('it-IT');
    if(!groups[key])groups[key]={type:s.type,segments:[]};
    groups[key].segments.push(s);
  });
  const first=from.slice(0,7),last=to.slice(0,7);
  const today=Utilities.formatDate(new Date(),'Europe/Rome','yyyy-MM');
  const end=last<today?last:today;
  const months=[],totals={},types=Object.keys(groups).sort();
  if(first<=end){
    let current=first,count=0;
    while(current<=end){
      if(++count>PENSIONI_TEST.maxMonths)throw new Error('Periodo troppo lungo.');
      const detail=[],seenTotal=0;
      types.forEach(function(key){
        const matching=groups[key].segments.filter(function(s){
          return s.from.slice(0,7)<=current&&(!s.to||s.to.slice(0,7)>=current);
        });
        if(matching.length>1)throw new Error('Periodi sovrapposti per '+groups[key].type);
        if(matching.length===1){
          detail.push({type:groups[key].type,cents:matching[0].cents});
          totals[key]=(totals[key]||0)+matching[0].cents;
        }
      });
      const sum=detail.reduce(function(a,b){return a+b.cents;},0);
      months.push({month:current,cents:sum,items:detail});
      current=aggiungiMese_(current,1);
    }
  }
  const pensions=types.map(function(key){
    const all=groups[key].segments.slice().sort(function(a,b){return a.from.localeCompare(b.from);});
    return {type:groups[key].type,totalCents:totals[key]||0,
      segments:all.map(function(s){return {from:s.from,to:s.to,cents:s.cents,status:s.status};})};
  });
  return {test:true,from:from,to:to,through:end,
    pensions:pensions,months:months.reverse(),
    totalCents:months.reduce(function(sum,x){return sum+x.cents;},0),
    disclaimer:'Previsioni mensili, non accrediti effettivi sul conto Poste.'};
}

function nuovaPensioneTest(id,type,amount,from,notes){
  const who=checkAdmin_();
  validaIdPensione_(id);const name=nomePensione_(type);
  const cents=importoPensione_(amount);
  const start=inizioMesePensione_(from);
  const note=notePensione_(notes);
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(15000))throw new Error('Archivio occupato.');
  try{
    const book=getPrestazioniSheet_().getParent();
    const sheet=book.getSheetByName(PENSIONI_TEST.name);
    const all=segmentiPensioni_(book);
    const previous=all.filter(function(s){return s.id===id;});
    if(previous.length){
      if(previous.length===1&&previous[0].type===name&&previous[0].from===start&&previous[0].cents===cents)
        return {id:id,duplicate:true};
      throw new Error('Identificativo già utilizzato.');
    }
    if(all.some(function(s){return s.type.toLocaleLowerCase('it-IT')===name.toLocaleLowerCase('it-IT');}))
      throw new Error('Questa pensione esiste già: usa Variazione importo.');
    const now=new Date();
    sheet.appendRow([id,name,cents/100,start,'','Attiva',note]);
    book.getSheetByName(PENSIONI_TEST.audit).appendRow([
      now,'NUOVA_PENSIONE_TEST',who,'amministratore',id,
      name+' · '+start+' · '+(cents/100).toFixed(2)+' euro/mese'
    ]);
    return {id:id,duplicate:false};
  }finally{lock.releaseLock();}
}

function variaPensioneTest(id,type,amount,from,notes){
  const who=checkAdmin_();
  validaIdPensione_(id);
  const name=nomePensione_(type),cents=importoPensione_(amount);
  const start=inizioMesePensione_(from),note=notePensione_(notes);
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(15000))throw new Error('Archivio occupato.');
  try{
    const book=getPrestazioniSheet_().getParent(),sheet=book.getSheetByName(PENSIONI_TEST.name);
    const all=segmentiPensioni_(book),existing=all.filter(function(s){return s.id===id;});
    if(existing.length){
      if(existing.length===1&&existing[0].type===name&&existing[0].from===start&&existing[0].cents===cents)
        return {id:id,duplicate:true};
      throw new Error('Identificativo già utilizzato.');
    }
    const parts=all.filter(function(s){return s.type.toLocaleLowerCase('it-IT')===name.toLocaleLowerCase('it-IT');})
      .sort(function(a,b){return a.from.localeCompare(b.from);});
    if(!parts.length)throw new Error('Pensione non trovata: crea prima la pensione.');
    const open=parts.filter(function(s){return !s.to;});
    if(open.length!==1||parts[parts.length-1].id!==open[0].id)
      throw new Error('Storico non coerente o pensione già conclusa.');
    const old=open[0];
    if(start<=old.from)throw new Error('La nuova decorrenza deve essere successiva all’ultima variazione.');
    if(cents===old.cents)throw new Error('L’importo è invariato.');
    const prevMonth=aggiungiMese_(start.slice(0,7),-1);
    const lastDay=Utilities.formatDate(new Date(Date.UTC(Number(prevMonth.slice(0,4)),
      Number(prevMonth.slice(5,7)),0)), 'UTC','yyyy-MM-dd');
    const now=new Date();
    // L'identificativo nuovo serve anche a riconoscere tentativi ripetuti.
    // In caso di interruzione, lo storico e le righe consentono controllo manuale.
    book.getSheetByName(PENSIONI_TEST.audit).appendRow([
      now,'VARIA_PENSIONE_TEST',who,'amministratore',id,
      name+' · da '+(old.cents/100).toFixed(2)+' a '+(cents/100).toFixed(2)+
      ' euro/mese dal '+start
    ]);
    sheet.getRange(old.row,5,1,2).setValues([[lastDay,'Storica']]);
    sheet.appendRow([id,old.type,cents/100,start,'','Attiva',note]);
    return {id:id,duplicate:false};
  }finally{lock.releaseLock();}
}

function segmentiPensioni_(book){
  const sheet=book.getSheetByName(PENSIONI_TEST.name);
  if(!sheet)throw new Error('Scheda Pensioni mancante.');
  const hdr=sheet.getRange(1,1,1,7).getDisplayValues()[0];
  const expected=['ID pensione','Tipologia','Importo mensile previsto (€)',
    'Decorrenza dal','Decorrenza al','Stato','Note'];
  expected.forEach(function(x,i){if(hdr[i]!==x)throw new Error('Colonna Pensioni non conforme: '+x);});
  const last=sheet.getLastRow(),raw=last>1?sheet.getRange(2,1,last-1,7).getValues():[];
  const items=[];
  raw.forEach(function(r,i){
    if(!String(r[0]||'').trim())return;
    const start=isoDate_(r[3]),end=r[4]?isoDate_(r[4]):'';
    const name=String(r[1]||'').trim();
    const cents=centesimiLettura_(r[2]);
    if(!validDatePensione_(start)||start.slice(8)!=='01'||
      (end&&!validDatePensione_(end))||end&&end<start||
      !name||cents<=0)throw new Error('Riga pensione non valida: '+(i+2));
    items.push({id:String(r[0]),type:name,cents:cents,from:start,to:end,
      status:String(r[5]||''),row:i+2});
  });
  const ids=new Set();
  items.forEach(function(s){if(ids.has(s.id))throw new Error('ID pensione duplicato.');ids.add(s.id);});
  const byType={};
  items.forEach(function(s){const k=s.type.toLocaleLowerCase('it-IT');if(!byType[k])byType[k]=[];byType[k].push(s);});
  Object.keys(byType).forEach(function(k){
    const segments=byType[k].sort(function(a,b){return a.from.localeCompare(b.from);});
    for(let i=1;i<segments.length;i++){
      if(!segments[i-1].to||segments[i-1].to.slice(0,7)>=segments[i].from.slice(0,7))
        throw new Error('Periodi sovrapposti per '+segments[i].type);
    }
  });
  return items;
}

function validDatePensione_(str){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(String(str||'')))return false;
  const [y,m,d]=str.split('-').map(Number);
  if(y<1900||y>2100)return false;
  const test=new Date(Date.UTC(y,m-1,d));
  return test.getUTCFullYear()===y&&test.getUTCMonth()===m-1&&test.getUTCDate()===d;
}
function aggiungiMese_(ym,delta){
  const y=Number(ym.slice(0,4)),m=Number(ym.slice(5,7));
  const d=new Date(Date.UTC(y,m-1+delta,1));
  return Utilities.formatDate(d,'UTC','yyyy-MM');
}
function verificaPeriodoPensioni_(from,to){
  if(!validDatePensione_(from)||!validDatePensione_(to)||from>to)
    throw new Error('Intervallo date non valido.');
}
function validaIdPensione_(id){
  if(!/^pen-[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(String(id||'')))
    throw new Error('Identificativo pensione non valido.');
}
function inizioMesePensione_(str){
  if(!validDatePensione_(str)||str.slice(8)!=='01')
    throw new Error('La decorrenza deve essere il primo giorno del mese.');
  return str;
}
function nomePensione_(value){
  const s=String(value||'').trim().replace(/\s+/g,' ');
  if(s.length<2||s.length>100||/^[=+@]/.test(s))
    throw new Error('Tipologia pensione non valida.');
  return s;
}
function notePensione_(value){
  const s=String(value||'').trim();
  if(s.length>400||/^[=+@]/.test(s))throw new Error('Note non valide.');
  return s;
}
function importoPensione_(value){
  const s=String(value||'').trim();
  if(!/^\d{1,8}(?:[.,]\d{1,2})?$/.test(s))
    throw new Error('Importo mensile non valido.');
  const cents=Math.round(Number(s.replace(',','.'))*100);
  if(!Number.isSafeInteger(cents)||cents<=0||cents>PENSIONI_TEST.maxCents)
    throw new Error('Importo mensile fuori limite.');
  return cents;
}
