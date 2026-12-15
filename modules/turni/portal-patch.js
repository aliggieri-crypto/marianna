'use strict';
// Offline review only. Insert an isolated section without replacing portal HTML.
const TurniPortalPatch=(()=>{
 const check=(v,code)=>{if(!v)throw Object.assign(Error(code),{code});};
 const once=(s,a,b)=>{check(typeof s==='string'&&s.includes(a)&&s.indexOf(a)===s.lastIndexOf(a),'PORTAL_ANCHOR_MISMATCH');return s.replace(a,b);};
 const css='#turniPortalRoot{min-width:0;color:inherit}#turniPortalRoot[hidden]{display:none!important}#turniPortalRoot .tu-toolbar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:10px 0}#turniPortalRoot button,#turniPortalRoot select{min-height:44px;max-width:100%;white-space:normal;overflow-wrap:anywhere}#turniPortalRoot .tu-summary{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-bottom:12px}#turniPortalRoot .tu-calendar{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:5px}#turniPortalRoot .tu-box,#turniPortalRoot .tu-detail{min-width:0;border:1px solid #e6d9cd;border-radius:12px;background:#fff;padding:10px;overflow-wrap:anywhere}#turniPortalRoot .tu-event{width:100%;text-align:left;background:#f8e9e9;color:#54121e;border:1px solid #d5b9b9;border-left:4px solid #8e1f2f;margin:4px 0;padding:6px;font-size:12px}#turniPortalRoot .tu-detail{margin:12px 0}#turniPortalRoot .tu-detail:empty{display:none}#turniPortalRoot .tu-detail button{margin:4px}#turniPortalRoot .tu-list{display:grid;gap:8px}#turniPortalRoot .tu-status{min-height:1.4em}#turniPortalRoot .tu-toolbar [aria-pressed=true]{background:#8e1f2f;color:#fff}#turniPortalRoot :focus-visible{outline:3px solid #bb8700;outline-offset:2px}@media(max-width:980px){#turniPortalRoot .tu-calendar{grid-template-columns:1fr}#turniPortalRoot .tu-summary{grid-template-columns:1fr}}';
 const extraCss='#turniPortalRoot .tu-form{margin:8px 0;padding:10px;border:1px solid #d5c7c2;border-radius:10px;background:white}#turniPortalRoot .tu-form summary{font-weight:650;cursor:pointer}#turniPortalRoot .tu-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,180px),1fr));gap:8px;margin:12px 0}#turniPortalRoot .tu-fields label{min-width:0;display:grid;gap:4px}#turniPortalRoot input,#turniPortalRoot textarea,#turniPortalRoot select{box-sizing:border-box;width:100%;min-width:0}#turniPortalRoot .tu-print{overflow-x:auto}#turniPortalRoot .tu-print table{border-collapse:collapse;font-size:12px}#turniPortalRoot .tu-print td,#turniPortalRoot .tu-print th{padding:6px;border:1px solid #ddd;overflow-wrap:anywhere}@media print{body.tu-printing *{visibility:hidden!important}body.tu-printing #turniPortalRoot .tu-print,body.tu-printing #turniPortalRoot .tu-print *{visibility:visible!important}body.tu-printing #turniPortalRoot .tu-print{position:absolute;top:0;left:0;width:100%;overflow:visible}body.tu-printing #turniPortalRoot .tu-print button{display:none!important}}';
 const keys={admin:'Admin|HTML',personal:'PonteMarianna|HTML',staff:'AreaPersonale|HTML'};
 function clientSource(sources){return ['export.js','portal-tools.js','portal-ui.js'].map(n=>{check(typeof sources[n]==='string','PORTAL_INVALID_SOURCE');return sources[n];}).join('\n;\n');}
 function patch(html,role,source){
  check(['admin','personal','staff'].includes(role)&&typeof source==='string'&&!/<\/script/i.test(source),'PORTAL_INVALID_SOURCE');
  let s=html;
  const p=(a,b)=>{s=once(s,a,b);};
  const add=(a,b)=>p(a,b+a);
  const section='<section id="turniPortalRoot" '+(role==='admin'?'data-view="turniplan" ':'')+'hidden aria-label="Calendario turni"></section>\n';
  const openHook="if(window.turniPortalUI_){if("+ (role==='staff'?"which":"tab")+"==='turniplan')window.turniPortalUI_.enter();else window.turniPortalUI_.leave();}";
  if(role==='admin'){
   add('<button type="button" data-tab="prestazioni"','<button type="button" data-tab="turniplan" aria-pressed="false">Turni</button>\n    ');
   add('<section data-view="segnalazioni"',section);
   p("const appViews=['quadro',","const appViews=['turniplan','quadro',");
   p("if(tab==='audit')adminAuditNavigate_();","if(tab==='audit')adminAuditNavigate_();\n "+openHook);
  }else if(role==='personal'){
   add('<button type="button" id="tabReview"','<button type="button" data-simple-tab="turniplan" aria-pressed="false"><span class="simple-nav-icon" aria-hidden="true">◷</span><span class="simple-nav-label">Turni<small>Calendario e disponibilità</small></span></button>\n');
   add('<section id="simpleHome"',section);
   p("const allowed=['home','review',","const allowed=['turniplan','home','review',");
   p("const titles={home:","const titles={turniplan:'Turni',home:");
   p("const help={home:","const help={turniplan:'Consulta il calendario e le disponibilità.',home:");
   p("$('#simpleHome').hidden=tab!=='home';","$('#turniPortalRoot').hidden=tab!=='turniplan';$('#simpleHome').hidden=tab!=='home';");
   p("$('#archiveFilters').hidden=tab==='review';","$('#archiveFilters').hidden=tab==='review'||tab==='turniplan';");
   p("function closeMenu(){setMenu(false);}","function closeMenu(){setMenu(false);}\nwindow.addEventListener('resize',()=>{if(tab==='turniplan'&&isMobileMenu())closeMenu();});");
   p("else if(tab!=='report'&&(tab!=='budget'||!mariannaCanReuse_('budget')))refresh();","else if(tab!=='turniplan'&&tab!=='report'&&(tab!=='budget'||!mariannaCanReuse_('budget')))refresh();\n "+openHook);
  }else{
   add('<button type="button" data-section="summary"','<button type="button" data-section="turniplan" aria-pressed="false"><span>I miei turni</span></button>');
   add('<section class="card" id="registerPanel"',section);
   p("const sectionNames={","const sectionNames={turniplan:'I miei turni',");
   p("const sectionDescriptions={","const sectionDescriptions={turniplan:'Consulta i turni e registra entrata e uscita.',");
   p("const isRegister=which==='register';","$('turniPortalRoot').hidden=which!=='turniplan';const isRegister=which==='register';");
   p("||which==='correzioni';$('montePanel')","||which==='correzioni'||which==='turniplan';$('montePanel')");
   p("else if(!isRegister&&!reuseSectionRead_","else if(which!=='turniplan'&&!isRegister&&!reuseSectionRead_");
   p("if(focus){$('greeting').focus();window.scrollTo(0,0);}",openHook+"\n if(focus){$('greeting').focus();window.scrollTo(0,0);}");
   p("function setGate(title,message){","function setGate(title,message){if(window.turniPortalUI_)window.turniPortalUI_.revoke();");
  }
  const roleName=role==='personal'?'owner':role;
  const rpc=role==='staff'?"async(op,payload)=>{const active=token;try{const r=await staffReportRead_('turniStaffCandidateTest',active,op,payload);if(active!==token)throw Error('session');return r;}catch(e){if(active===token)secureFailure(e);throw e;}}":role==='admin'?"(op,payload)=>adminFreshRead_('turniAdminCandidateTest',op,payload)":"(op,payload)=>mariannaFreshRead_('turniMariannaCandidateTest',op,payload)";
  const ready=role==='staff'?"()=>!!token&&document.body.classList.contains('authorized')":"()=>true";
  p('</head>','<style>'+css+extraCss+'</style>\n</head>');
  p('</body></html>','<script>\n'+source+'\nwindow.turniPortalUI_=TurniPortalUI.mount(document.getElementById("turniPortalRoot"),'+JSON.stringify(roleName)+','+rpc+','+ready+');\n</script>\n</body></html>');
  return s;
 }
 return Object.freeze({patch,keys,clientSource});
})();
if(typeof module!=='undefined'&&module.exports)module.exports=TurniPortalPatch;
