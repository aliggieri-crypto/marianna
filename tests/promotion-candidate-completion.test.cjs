const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const crypto=require('node:crypto');
const path=require('node:path');
const root=path.join(__dirname,'..','promotion-candidate');
function read(n){return fs.readFileSync(path.join(root,n),'utf8')}
test('staged admin client preserves PROD HMAC v2 and does not expose TEST URL repair',()=>{
 const props={ADMIN_BRIDGE_URL:'https://script.google.com/macros/s/synthetic/exec',ADMIN_BRIDGE_SECRET:'k'.repeat(64)};
 const sent=[];let reply={ok:true,test:true,environment:'PROD',data:{ok:true}};
 const c=vm.createContext({checkAdmin_:()=> 'owner@example.test',PropertiesService:{getScriptProperties:()=>({getProperty:k=>props[k]})},Utilities:{getUuid:()=> '00000000-0000-4000-8000-000000000001',computeHmacSha256Signature:(s,k)=>Array.from(crypto.createHmac('sha256',k).update(s).digest())},UrlFetchApp:{fetch:(_url,options)=>{sent.push(JSON.parse(options.payload));return {getResponseCode:()=>200,getContentText:()=>JSON.stringify(reply)}}}});
 vm.runInContext(read('admin/PonteAdminClientTest.gs'),c);
 assert.equal(c.chiamaPonteAdminTest_('adminBudgetMensileTest',{from:'2026-01-01',to:'2026-01-02'}).ok,true);
 const p=sent[0];assert.equal(p.version,2);assert.equal(p.signature,crypto.createHmac('sha256',props.ADMIN_BRIDGE_SECRET).update(['PROD',p.timestamp,p.nonce,p.email,p.action,JSON.stringify(p.data)].join('\n')).digest('hex'));
 assert.equal(typeof c.ripristinaUrlPonteAdminTest,'undefined');assert.equal(typeof c.diagnosticaComunicazioneAdminTest,'undefined');
 reply.environment='DEV';assert.throws(()=>c.chiamaPonteAdminTest_('adminBudgetMensileTest',{}),/rifiutata/);
});
test('all staged files parse; notification trigger name retained and preview remains isolated',()=>{
 for(const project of ['admin','personal','central','staff']){
  const gs=[],html=[];
  for(const name of fs.readdirSync(path.join(root,project))){
   if(name.endsWith('.gs'))gs.push(read(project+'/'+name));
   if(name.endsWith('.html'))html.push([name,read(project+'/'+name)]);
  }
  new vm.Script(gs.join('\n;\n'));
  for(const [name,source] of html){
   const scripts=[...source.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)];for(const s of scripts)new vm.Script(s[1]);
   if(name.startsWith('Anteprima')){assert.ok(source.includes('previewRpc.run'));assert.ok(!/google\s*\.\s*script\s*\./.test(source));}
   else assert.ok(!source.includes('_TEST.pdf'),name+' test filename');
  }
 }
 const n=read('central/NotifichePonteTest.gs');assert.ok(n.includes('function inviaNotificheProgrammateTest_()'));assert.ok(n.includes("getHandlerFunction()==='inviaNotificheProgrammateTest_'"));assert.ok(!n.includes('[Marianna TEST]'));assert.ok(!n.includes('function inviaNotificheProgrammateTest()'));
 const a=read('central/ArchivioCorrezioniTest.gs');assert.ok(a.includes("getProperty('CORRECTIONS_ENABLED_PROD')!=='true'"));assert.ok(a.includes("getProperty('ENVIRONMENT')!=='PROD'"));
});


test('recovered economic validator matches published source and validates real admin expense wrapper',()=>{
 const source=read('admin/ValidazioneEconomica.gs');
 const digest=crypto.createHash('sha256').update(source.replace(/\r\n/g,'\n').replace(/\n+$/,'')).digest('hex');
 assert.equal(digest,'a67233e02a884b95a2cdf42764247adff7fe6ae4c7cd7b742f9353dfe7b383b5');
 const calls=[];
 let authorized=true;
 const c=vm.createContext({
  checkAdmin_(){if(!authorized)throw Error('Accesso non autorizzato');},
  chiamaPonteAdminTest_:(action,data)=>{calls.push({action,data});return {id:data.requestId,duplicate:false};}
 });
 for(const n of ['PagamentiTest.gs','ValidazioneEconomica.gs','EconomiaTest.gs'])vm.runInContext(read('admin/'+n),c,{filename:n});
 const id='mexp-10000000-0000-4000-8000-000000000001';
 const ok=c.registraSpesaTest(id,'2026-01-02','category-a','Voce sintetica','12,34','Nota','Contanti');
 assert.equal(ok.id,id);assert.equal(calls.length,1);assert.equal(calls[0].action,'adminRegistraSpesaTest');assert.equal(calls[0].data.amountCents,1234);
 for(const args of [
 [id,'2026-02-30','category-a','Voce','12,34','','Contanti'],
 [id,'2026-01-02','category-a','=FORMULA()','12,34','','Contanti'],
 [id,'2026-01-02','category-a','Voce','-1','','Contanti'],
 [id,'2026-01-02','category-a','Voce','0','','Contanti'],
 [id,'2026-01-02','category-a','Voce','1.999','','Contanti'],
 [id,'2026-01-02','category-a','Voce','1000001','','Contanti']
 ])assert.throws(()=>c.registraSpesaTest(...args));
 authorized=false;assert.throws(()=>c.registraSpesaTest(id,'2026-01-02','category-a','Voce','12,34','','Contanti'));assert.equal(calls.length,1);
});

test('personal operational UI never tells the holder to enter fictitious values',()=>{
 const html=read('personal/PonteMarianna.html');
 assert.ok(!/È una prova\.|Inserisci solo valori inventati|Il portale non sposta soldi veri/.test(html));
 assert.ok(html.includes('Il portale registra i dati reali. Non trasferisce denaro.'));
 assert.ok(html.includes('Inserisci i valori che hai misurato. I dati sono riservati.'));
});
