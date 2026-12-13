// Ephemeral loopback server on hosted CI. It exposes only fixture operations.
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const {makeFixture}=require('./promotion-candidate-browser-fixture.cjs');
const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const f=makeFixture(day);
const html=fs.readFileSync(path.join(__dirname,'../promotion-candidate/staff/AreaPersonale.html'),'utf8');
const bridge=String.raw`
<script>
(function(){
 function runner(ok,fail){return new Proxy({}, {get(_,name){
  if(name==='withSuccessHandler')return fn=>runner(fn,fail);
  if(name==='withFailureHandler')return fn=>runner(ok,fn);
  return (...args)=>fetch('/rpc',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name,args})})
    .then(r=>r.json()).then(r=>r.ok?ok(r.value):fail({message:r.error})).catch(()=>fail({message:'Fixture transport failed'}));
 }});}
 window.google={script:{run:runner(()=>{},()=>{}),url:{getLocation:fn=>setTimeout(()=>fn({hash:location.hash.slice(1)}),0)}}};
})();
</script>
`;
const insert=html.replace(/<head[^>]*>/i,m=>m+bridge);
if(insert===html)throw Error('Missing head');
const json=(res,data,status=200)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
const server=http.createServer(async(req,res)=>{
 if(req.method==='GET'&&req.url==='/'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});res.end(insert);return;}
 if(req.method==='GET'&&req.url==='/fixture'){json(res,{tokens:f.tokens,ids:f.ids});return;}
 if(req.method==='POST'&&req.url==='/rpc'){
  try{
   let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>16000)throw Error('Invalid request');}
   const {name,args}=JSON.parse(raw);if(!Array.isArray(args))throw Error('Invalid request');
   json(res,{ok:true,value:f.rpc(name,args)});
  }catch(e){json(res,{ok:false,error:String(e.message||'Fixture request denied')});}return;
 }
 json(res,{ok:false},404);
});
server.listen(0,'127.0.0.1',()=>console.log(server.address().port));
