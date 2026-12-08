/** Anteprima grafica riservata: soltanto progetto amministrativo TEST.
 * Le copie HTML derivano dai portali personali; sincronizzarle a ogni modifica.
 * Nessun token personale, accesso all'archivio o RPC reale nell'iframe.
 */
function anteprimaPortaleAdminTest(person){
  checkAdmin_();
  if(!['marianna','sara','sonia'].includes(person))throw Error('Profilo non valido.');
  const file=person==='marianna'?'AnteprimaMariannaTest':'AnteprimaAssistentiTest';
  let html=HtmlService.createHtmlOutputFromFile(file).getContent();
  if(!/<head\b[^>]*>/i.test(html)||!/<\/body>/i.test(html)||/google\s*\.\s*script\s*\./.test(html)||/<base\b/i.test(html)||!html.includes('previewRpc.run'))throw Error('Copia anteprima non isolata.');
  const policy="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'";
  const runtime='const previewRpc=('+anteprimaRuntimeTest_.toString()+')('+JSON.stringify(person)+');';
  html=html.replace(/<head\b[^>]*>/i,m=>m+'<meta http-equiv="Content-Security-Policy" content="'+policy+'"><meta name="referrer" content="no-referrer"><script>'+runtime+'</script>');
  return {test:true,person:person,html:html};
}
function anteprimaRuntimeTest_(profile){
  'use strict';
  const dateParts=new Intl.DateTimeFormat('it-IT',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
  const today=['year','month','day'].map(k=>dateParts.find(x=>x.type===k).value).join('-');
  const month=today.slice(0,7),monthStart=month+'-01';
  const name=p=>p==='sara'?'Sara':p==='sonia'?'Sonia':'Marianna';
  const people=['sara','sonia'].map(p=>({id:p,person:p,name:name(p),available:true,blocked:false,cents:0,forfaitCents:3000,rateCents:1000}));
  const shift={id:'demo-prestazione',person:'Sara',date:today,start:'09:00',end:'10:00',activity:'Pulizie',status:'In attesa',note:'Esempio grafico',compensation:{durationMinutes:60,breakdownValid:true,rateCents:1000,workCents:1000,forfaitCents:0,refundCents:0,totalCents:1000}};
  const counts={sara:{accomp:0,accompPending:0,hourPending:1},sonia:{accomp:0,accompPending:0,hourPending:0}};
  const sampleMonth={month,budgetBasis:'planned',budgetBaseCents:80000,outgoingCents:20000,budgetRemainingCents:60000,budgetOverCents:0};
  let read=false;
  function notice(mark){
    if(mark)read=true;
    return {test:true,total:1,unread:read?0:1,extra:0,entries:[{id:'demo-notifica',read,title:profile==='marianna'?'Prestazione registrata':'Prestazione approvata',detail:profile==='marianna'?'Sara · Pulizie · Esempio grafico':'Pulizie · Esempio grafico',at:new Date().toISOString(),section:profile==='marianna'?'review':'shifts'}]};
  }
  function hours(person,from,to){
    return {test:true,monteVersion:3,from,to,people:people.filter(p=>person==='all'||p.id===person).map(p=>({name:p.name,person:p.id,today,current:{from:monthStart,minutes:240},history:[{from:monthStart,minutes:240}],weeks:[],total:{expected:240,actual:60,approved:60,pending:0,net:-180,missing:0,currentRemaining:180,futureExpected:0,extra:0,accomp:0,pendingAccomp:0,unknownDays:0,invalid:0,complete:true}}))};
  }
  function blocked(){
    let el=document.getElementById('previewBlockedNotice');
    if(!el){el=document.createElement('div');el.id='previewBlockedNotice';el.setAttribute('role','status');el.style.cssText='position:fixed;bottom:12px;left:12px;right:12px;z-index:2147483647;padding:12px;background:#fff2ce;color:#54121e;border:1px solid #8e1f2f;border-radius:8px;font:600 14px Arial;box-shadow:0 2px 8px #0003';document.body.append(el);}
    el.textContent='Anteprima grafica: nessun dato salvato, nessuna email inviata.';
    setTimeout(()=>el.remove(),4500);
    throw Error('Anteprima grafica: operazione non eseguita.');
  }
  function response(method,a){
    switch(method){
      case 'verificaLinkPersonaleTest':return {test:true,person:name(profile)};
      case 'homeMariannaTest':return {test:true,today,from:monthStart,to:today,pending:[shift],pendingCount:1,people,due:0,complete:true,counts,month:sampleMonth,available:{remaining:60000,over:0},anomalies:0};
      case 'categorieSpeseMariannaPonteTest':return {test:true,canRegister:true,categories:[{id:'cibo',name:'Cibo'},{id:'altro',name:'Altro'}]};
      case 'opzioniRegistrazionePrestazioneMariannaTest':return {test:true,people};
      case 'anteprimaPagamentoMariannaPonteTest':return {test:true,person:a[0],name:name(a[0]),from:a[1],to:a[2],items:[],excluded:[],totalCents:0,canConfirm:false};
      case 'leggiDatiMariannaPonteTest':
        if(a[0]==='budget')return {test:true,asOf:today,months:[sampleMonth]};
        if(a[0]==='spese')return {test:true,from:a[1],to:a[2],expenseCents:10000,paidCents:10000,totalCents:20000,count:2,extra:0,entries:[{kind:'expense',date:today,cents:10000,category:'Cibo',description:'Spesa dimostrativa',source:'Postepay'},{kind:'payment',date:today,cents:10000,description:'Sara',source:'Contanti'}]};
        return blocked();
      case 'monteOreMariannaTest':return hours(a[0],a[1],a[2]);
      case 'monteOrePersonaleTest':return hours(profile,a[1],a[2]);
      case 'pressioneLeggiMariannaTest':return {test:true,from:a[0],to:a[1],period:a[2],rows:[],daily:[]};
      case 'riepilogoPersonaleTest':{
        const row={date:today,start:'09:00',end:'10:00',activity:'Pulizie',minutes:60,state:'Approvato',payment:'Non saldato',paid:false,accompaniment:false,workCents:1000,forfaitCents:0,refunds:0,total:1000};
        const visible=today>=a[1]&&today<=a[2];
        return {test:true,person:profile,from:a[1],to:a[2],rows:visible?[row]:[],payments:[],paymentTotal:0,totals:{paid:0,approvedDue:visible?1000:0,unquantified:0}};
      }
      case 'notificheMariannaTest':case 'notifichePersonaleTest':return notice(false);
      case 'leggiNotificaMariannaTest':case 'leggiNotificaPersonaleTest':return notice(true);
      default:return blocked();
    }
  }
  function chain(success,failure){
    return new Proxy(Object.create(null),{get(_,prop){
      if(prop==='withSuccessHandler')return fn=>chain(fn,failure);
      if(prop==='withFailureHandler')return fn=>chain(success,fn);
      return (...args)=>setTimeout(()=>{let r;try{r=response(prop,args);}catch(e){if(failure)failure(e);return;}if(success)success(r);},0);
    }});
  }
  // Il valore fittizio soddisfa soltanto il controllo di forma del client.
  // Non è un collegamento personale e non viene mai inviato a un server.
  return {get run(){return chain(null,null);},url:{getLocation:fn=>setTimeout(()=>fn({hash:'accesso='+'0'.repeat(64)}),0)}};
}
