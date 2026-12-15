"""Synthetic browser integration on actual Git portal HTML, no live URLs."""
from pathlib import Path
import json, shutil, subprocess, tempfile
from playwright.sync_api import sync_playwright, expect
root=Path(__file__).resolve().parents[2]
screens=root/"turni-portal-screenshots"
screens.mkdir(exist_ok=True)
mock=r"""
<script>
(()=>{
 const role=ROLE;
 const now=Date.parse('2026-12-15T10:00:00+01:00');
 const shift=(id,personId,start,end,status,proposerRole)=>({id,personId,start:Date.parse('2026-12-15T'+start+'+01:00'),end:Date.parse('2026-12-15T'+end+'+01:00'),status,proposerRole,revision:1,attendance:{status:'notClocked',clockInAt:null,clockOutAt:null}});
 const shifts=[shift('one','staff-a','09:00','12:00','confirmed','manager'),shift('two','staff-b','14:00','17:00','confirmed','manager'),shift('three','staff-a','15:00','16:00','proposed',role==='staff'?'manager':'staff')];
 window.turniCalls=[];window.turniDelay=10;window.turniWrongRole=false;window.turniFail=false;
 window.confirm=()=>true;
 const expected={admin:'turniAdminCandidateTest',owner:'turniMariannaCandidateTest',staff:'turniStaffCandidateTest'}[role];
 function runner(ok=()=>{},fail=()=>{}){return new Proxy({}, {get(_,name){
  if(name==='withSuccessHandler')return fn=>runner(fn,fail);
  if(name==='withFailureHandler')return fn=>runner(ok,fn);
  return (...args)=>{if(name===expected){
   const op=args[role==='staff'?1:0],payload=args[role==='staff'?2:1];window.turniCalls.push({op,payload});
   const response=()=>{if(window.turniFail){fail({message:'Fixture error'});return;}
    if(op==='view')return ok({test:true,ok:true,role:window.turniWrongRole?'other':role,writeBlocked:false,context:{serverNow:now,personId:role==='staff'?'staff-a':null,people:role==='staff'?[{id:'staff-a',name:'Collaboratrice A'}]:[{id:'staff-a',name:'Collaboratrice A'},{id:'staff-b',name:'Collaboratrice B'}]},data:{requests:[],shifts:shifts.filter(s=>role!=='staff'||s.personId==='staff-a')}});
    if(op==='command'){const c=payload.command,s=shifts.find(s=>s.id===c.entityId);if(!s||s.revision!==c.expectedRevision)return ok({test:true,ok:false,code:'STALE_REVISION'});
      s.revision++;if(c.type==='respondShift')s.status=c.accept?'confirmed':'declined';if(c.type==='clockIn'){s.attendance.status='clockedIn';s.attendance.clockInAt=now;}if(c.type==='clockOut'){s.attendance.status='draftRequired';s.attendance.clockOutAt=now+15*60000;}
      return ok({test:true,ok:true,result:{entityId:s.id}});}
    if(op==='draft')return ok({test:true,ok:true,role,data:{legacyFields:{date:'2026-12-15',start:'10:00',end:'10:15'}}});
    return fail({message:'Invalid turni fixture operation'});
   };setTimeout(response,window.turniDelay);return;
  }
  setTimeout(()=>{if(name==='verificaLinkPersonaleTest')ok({test:true,person:'Sara'});else if(/notifiche/i.test(name))ok({test:true,total:0,unread:0,entries:[]});else fail({message:'Funzione legacy non esercitata nella fixture turni'});},10);
 };
 }});}
 window.google={script:{run:runner(),url:{getLocation:fn=>setTimeout(()=>fn({hash:'accesso='+'a'.repeat(64)}),0)}}};
})();
</script>
"""
files={'admin':'Admin.html','personal':'PonteMarianna.html','staff':'AreaPersonale.html'}
node="const fs=require('node:fs'),P=require('./modules/turni/portal-patch');process.stdout.write(P.patch(fs.readFileSync('backend/'+process.argv[2],'utf8'),process.argv[1],P.clientSource(Object.fromEntries(['export.js','portal-tools.js','portal-ui.js'].map(n=>[n,fs.readFileSync('modules/turni/'+n,'utf8')])) )));"
with tempfile.TemporaryDirectory() as temp,sync_playwright() as pw:
    chrome=shutil.which("google-chrome") or shutil.which("chromium")
    browser=pw.chromium.launch(executable_path=chrome,args=["--no-sandbox"])
    for role,filename in files.items():
        html=subprocess.check_output(["node","-e",node,role,filename],cwd=root,text=True)
        doc=Path(temp)/(role+".html")
        doc.write_text(html.replace("<head>","<head>"+mock.replace("ROLE",json.dumps("owner" if role=="personal" else role)),1),encoding="utf-8")
        page=browser.new_page(viewport={"width":1366,"height":900},locale="it-IT",timezone_id="Europe/Rome")
        page.route("https://**/*",lambda route:route.abort())
        errors=[]
        page.on("pageerror",lambda e: errors.append(str(e)))
        page.goto(doc.as_uri())
        if role=="staff":expect(page.locator("body")).to_have_class(__import__("re").compile("authorized"))
        attr={"admin":"data-tab","personal":"data-simple-tab","staff":"data-section"}[role]
        nav=page.locator("["+attr+"=turniplan]")
        if not nav.is_visible():page.locator("#menuToggle").click()
        nav.click()
        if role=="staff":
            print("STAFF_NAV_DIAG",page.evaluate("""()=>({section:typeof section==='undefined'?null:section,sectionExists:typeof sectionNames!=='undefined'&&Object.hasOwn(sectionNames,'turniplan'),rootHidden:document.getElementById('turniPortalRoot').hidden,appHidden:document.getElementById('app').hidden,authorized:document.body.classList.contains('authorized'),mounted:!!window.turniPortalUI_})"""),"errors",errors,flush=True)
        panel=page.locator("#turniPortalRoot")
        expect(panel).to_be_visible()
        expect(panel.locator(".tu-status")).to_have_text("Turni aggiornati.")
        expect(panel).to_contain_text("Collaboratrice A")
        if role=="staff":
            expect(panel).not_to_contain_text("Collaboratrice B")
            expect(panel.get_by_label("Filtra collaboratrice")).to_be_hidden()
            panel.locator("[data-turni-shift=one]").click()
            panel.get_by_role("button",name="Timbra entrata",exact=True).click()
            expect(panel).to_contain_text("Entrata registrata")
            panel.get_by_role("button",name="Timbra uscita",exact=True).click()
            expect(panel).to_contain_text("Prestazione da completare")
            panel.get_by_role("button",name="Visualizza bozza prestazione").click()
            expect(panel).to_contain_text("10:00–10:15")
            expect(panel).to_contain_text("Nessuna prestazione salvata")
        else:
            expect(panel).to_contain_text("Collaboratrice B")
            panel.get_by_label("Filtra collaboratrice").select_option("staff-b")
            expect(panel.locator("[data-turni-shift=one]")).to_have_count(0)
            panel.get_by_label("Filtra collaboratrice").select_option("")
        panel.locator("[data-turni-shift=three]").click()
        panel.get_by_role("button",name="Conferma turno",exact=True).click()
        expect(panel.locator(".tu-detail").first).to_contain_text("Confermato")
        panel.get_by_role("button",name="Mese",exact=True).click()
        expect(panel.locator(".tu-month .tu-box").first).to_be_visible()
        panel.get_by_role("button",name="Elenco",exact=True).click()
        expect(panel.locator(".tu-list")).to_be_visible()
        page.screenshot(path=str(screens/(role+"-desktop.png")),full_page=True)
        page.evaluate("window.turniDelay=400")
        panel.get_by_role("button",name="Aggiorna turni").click()
        legacy=page.locator("["+attr+"="+("quadro" if role=="admin" else "home" if role=="personal" else "register")+"]")
        if not legacy.is_visible():page.locator("#menuToggle").click()
        legacy.click()
        expect(panel).to_be_hidden()
        page.wait_for_timeout(500)
        expect(panel.locator(".tu-list")).to_have_count(0)
        expect(panel).not_to_contain_text("Collaboratrice A")
        page.evaluate("window.turniDelay=10;window.turniWrongRole=true")
        if not nav.is_visible():page.locator("#menuToggle").click()
        nav.click()
        expect(panel.locator(".tu-status")).to_contain_text("Turni non disponibili")
        expect(panel).not_to_contain_text("Collaboratrice A")
        page.evaluate("window.turniWrongRole=false")
        panel.get_by_role("button",name="Aggiorna turni").click()
        expect(panel.locator(".tu-status")).to_have_text("Turni aggiornati.")
        page.set_viewport_size({"width":390,"height":844})
        panel.get_by_role("button",name="Settimana",exact=True).click()
        assert panel.evaluate("(e)=>e.scrollWidth<=e.clientWidth+1"),role
        page.screenshot(path=str(screens/(role+"-phone.png")),full_page=True)
        assert not errors,(role,errors)
        print("PORTAL_BROWSER_OK",role,flush=True)
        page.close()
    browser.close()
