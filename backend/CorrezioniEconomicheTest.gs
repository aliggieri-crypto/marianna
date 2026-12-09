/** Modulo DEV: pianificazione pura delle correzioni. Non espone RPC e non scrive fogli.
 * I valori data delle righe devono essere normalizzati ISO dal futuro adattatore.
 * La persistenza atomica, i controlli di identità e le revisioni sono da integrare prima del deployment.
 */
function regoleCorrezioniEconomicheTest_(){
  return {
    spesa:{sheet:'Spese',headers:['ID spesa','Data registrazione','Data spesa','Categoria','Descrizione','Importo (€)','Registrato da','Note','Fonte pagamento'],editable:[2,3,4,5,7,8]},
    entrata:{sheet:'Entrate ricevute',headers:['ID entrata','Data accredito','Tipologia','Importo ricevuto (€)','Periodo di riferimento','Arretrati (€)','Note','Destinazione entrata'],editable:[1,2,3,4,5,6,7]},
    trasferimento:{sheet:'Trasferimenti liquidità',headers:['ID trasferimento','Data trasferimento','Da','A','Importo (€)','Registrato da','Note'],editable:[1,2,3,4,6]},
    esterno:{sheet:'Movimenti esterni',headers:['ID movimento esterno','Data movimento','Direzione','Disponibilità','Persona','Modalità','Causale','Importo (€)','Note','Registrato da','Data registrazione'],editable:[1,2,3,4,5,6,7,8]}
  };
}

function preparaCorrezioneEconomicaTest_(kind,original,edit,options){
  const rules=regoleCorrezioniEconomicheTest_();
  if(!Object.prototype.hasOwnProperty.call(rules,kind))throw Error('Tipo movimento non consentito.');
  const rule=rules[kind];
  if(!Array.isArray(original)||original.length!==rule.headers.length||typeof original[0]!=='string'||!original[0].trim())throw Error('Movimento originale non valido.');
  if(!options||typeof options.today!=='string')throw Error('Configurazione mancante.');
  const keys=(o,list)=>{if(!o||typeof o!=='object'||Array.isArray(o)||Object.keys(o).sort().join(',')!==list.slice().sort().join(','))throw Error('Campi non validi.');};
  function day(s){
    if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))throw Error('Data non valida.');
    const d=new Date(s+'T00:00:00Z');
    if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==s||s>options.today)throw Error('Data non valida o futura.');
    return s;
  }
  function txt(v,max,required=false){
    if(typeof v!=='string')throw Error('Testo non valido.');
    const s=v.trim();
    if((required&&!s)||s.length>max||/[\u0000-\u001f]/.test(s))throw Error('Testo non valido.');
    return s;
  }
  function cents(n,zero=false){
    if(!Number.isSafeInteger(n)||n<(zero?0:1)||n>100000000)throw Error('Importo non valido.');
    return n/100;
  }
  const account=a=>{if(!['Poste','Postepay','Contanti'].includes(a))throw Error('Disponibilità non valida.');return a;};
  const reason=txt(options.reason,400,true);
  const old=original.slice(),next=original.slice();
  if(options.cancel===true){
    keys(edit,[]);
    return {kind,id:old[0],sheet:rule.sheet,before:old,after:null,reason,operation:'ANNULLA',editable:rule.editable.slice()};
  }
  if(options.cancel!==false)throw Error('Operazione non valida.');
  if(kind==='spesa'){
    keys(edit,['date','category','description','amountCents','notes','source']);
    const category=txt(edit.category,180,true);
    if(category!==String(old[3])&&(!Array.isArray(options.categories)||options.categories.filter(c=>c===category).length!==1))throw Error('Categoria non attiva o ambigua.');
    next[2]=day(edit.date);next[3]=category;next[4]=txt(edit.description,180,true);
    next[5]=cents(edit.amountCents);next[7]=txt(edit.notes,400);next[8]=account(edit.source);
  }else if(kind==='entrata'){
    keys(edit,['date','kind','amountCents','period','arrearsCents','notes','destination']);
    next[1]=day(edit.date);next[2]=txt(edit.kind,100,true);next[3]=cents(edit.amountCents);
    next[4]=txt(edit.period,80);next[5]=cents(edit.arrearsCents,true);
    if(edit.arrearsCents>edit.amountCents)throw Error('Arretrati superiori al totale.');
    next[6]=txt(edit.notes,400);next[7]=account(edit.destination);
  }else if(kind==='trasferimento'){
    keys(edit,['date','source','destination','amountCents','notes']);
    const src=account(edit.source),dst=account(edit.destination);
    if(!['Poste>Postepay','Postepay>Contanti','Poste>Contanti','Contanti>Poste','Contanti>Postepay'].includes(src+'>'+dst))throw Error('Direzione non consentita.');
    next[1]=day(edit.date);next[2]=src;next[3]=dst;next[4]=cents(edit.amountCents);next[6]=txt(edit.notes,400);
  }else{
    keys(edit,['date','direction','account','person','channel','reason','amountCents','notes']);
    const dir=edit.direction,acc=account(edit.account),channel=edit.channel,why=edit.reason;
    const incoming=['Contributo familiare o regalo','Anticipo ricevuto','Restituzione ricevuta','Rimborso ricevuto','Altro movimento'];
    const outgoing=['Restituzione di un anticipo','Rimborso spesa anticipata','Contributo o regalo','Altro movimento'];
    if(!['Entrata','Uscita'].includes(dir)||!(dir==='Entrata'?incoming:outgoing).includes(why)||
       !((channel==='Contanti'&&acc==='Contanti')||(channel==='Bonifico'&&acc==='Postepay')||(dir==='Entrata'&&channel==='Ricarica Postepay'&&acc==='Postepay')))throw Error('Operazione esterna non consentita.');
    next[1]=day(edit.date);next[2]=dir;next[3]=acc;next[4]=txt(edit.person,120,true);next[5]=channel;next[6]=why;
    next[7]=cents(edit.amountCents);next[8]=txt(edit.notes,400,why==='Rimborso spesa anticipata');
  }
  if(rule.editable.every(i=>JSON.stringify(old[i])===JSON.stringify(next[i])))throw Error('Nessuna modifica.');
  return {kind,id:old[0],sheet:rule.sheet,before:old,after:next,reason,operation:'MODIFICA',editable:rule.editable.slice()};
}

function chiaviVerificaCorrezioneTest_(plan){
  if(!plan||!['spesa','entrata','trasferimento','esterno'].includes(plan.kind)||!plan.id)throw Error('Piano non valido.');
  // All accounts, including previously verified historical versions: old verification must never revive.
  return ['Poste','Postepay','Contanti','Non specificato'].map(a=>plan.kind+'|'+plan.id+'|'+a);
}
