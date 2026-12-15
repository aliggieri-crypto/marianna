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
 const D=TurniDomain,roster=['sara','sonia'],people={'sara':'Collaboratrice A','sonia':'Collaboratrice B'};
 const admin={id:'fixture-admin',role:'admin'},staff={id:'sara',role:'staff'},actor=role==='staff'?staff:role==='owner'?{id:'fixture-owner',role:'owner'}:admin;
 let state=D.empty(),n=0;
 function apply(a,c,clock=now){const r=D.apply(state,a,c,clock,roster);state=r.state;return r;}
 for(const [id,personId,start,end,mode,a] of [['one','sara','09:00','12:00','agreed',admin],['two','sonia','14:00','17:00','agreed',admin],['three','sara','15:00','16:00','proposed',role==='staff'?admin:staff]])
  apply(a,{id:'fixture-'+(++n),type:'createShift',entityId:id,personId,start:'2026-12-15T'+start+'+01:00',end:'2026-12-15T'+end+'+01:00',mode});
 apply(admin,{id:'fixture-missing-start',type:'createShift',entityId:'missing-start',personId:'sara',start:'2026-12-14T09:00+01:00',end:'2026-12-14T10:00+01:00',mode:'agreed'});
 apply(staff,{id:'fixture-missing-start-out',type:'clockOut',entityId:'missing-start',expectedRevision:1},Date.parse('2026-12-14T10:00+01:00'));
 if(role!=='staff')apply(staff,{id:'fixture-correction',type:'requestAttendanceCorrection',entityId:'missing-start',expectedRevision:2,start:'2026-12-14T09:00+01:00',end:'2026-12-14T10:00+01:00',reason:'Ingresso dimenticato'});
 if(role==='staff'){
  apply(admin,{id:'fixture-night',type:'createShift',entityId:'night',personId:'sara',start:'2026-12-14T22:00+01:00',end:'2026-12-15T06:00+01:00',mode:'agreed'});
  apply(staff,{id:'fixture-night-in',type:'clockIn',entityId:'night',expectedRevision:1},Date.parse('2026-12-14T22:00+01:00'));
  apply(staff,{id:'fixture-night-out',type:'clockOut',entityId:'night',expectedRevision:2},Date.parse('2026-12-15T06:00+01:00'));
 }
 apply(admin,{id:'fixture-request',type:'openAvailability',entityId:'request-one',from:'2026-12-15',to:'2026-12-20',recipients:roster});
 if(role!=='staff'){
  apply(admin,{id:'fixture-night-assoc',type:'createShift',entityId:'night-assoc',personId:'sara',start:'2026-12-14T22:00+01:00',end:'2026-12-15T06:00+01:00',mode:'agreed'});
  apply(admin,{id:'fixture-recovery',type:'createShift',entityId:'recovery',personId:'sara',start:'2026-12-15T12:15+01:00',end:'2026-12-15T13:15+01:00',mode:'agreed'});
  apply(staff,{id:'fixture-recovery-in',type:'clockIn',entityId:'recovery',expectedRevision:1},Date.parse('2026-12-15T12:15+01:00'));
  apply(staff,{id:'fixture-recovery-out',type:'clockOut',entityId:'recovery',expectedRevision:2},Date.parse('2026-12-15T13:15+01:00'));
  const id='33333333-3333-4333-8333-333333333333',digest='a'.repeat(64);
  state=D.reserveVerifiedPerformanceSave(state,staff,{id:'fixture-reservation',type:'reservePerformanceSave',entityId:'recovery',expectedRevision:3,performanceId:id,payloadDigest:digest},Date.parse('2026-12-15T13:16+01:00'),roster,{kind:'validatedPerformanceSave',id,shiftId:'recovery',personId:'sara',payloadDigest:digest}).state;
 }
 window.turniLoseOnce=false;window.turniAnnulOnce=false;window.turniBellRead=false;
 window.turniCalls=[];window.turniDelay=10;window.turniWrongRole=false;window.turniFail=false;
 window.confirm=()=>true;
 const expected={admin:'turniAdminCandidateTest',owner:'turniMariannaCandidateTest',staff:'turniStaffCandidateTest'}[role];
 function runner(ok=()=>{},fail=()=>{}){return new Proxy({}, {get(_,name){
  if(name==='withSuccessHandler')return fn=>runner(fn,fail);
  if(name==='withFailureHandler')return fn=>runner(ok,fn);
  return (...args)=>{if(name===expected){
   const op=args[role==='staff'?1:0],payload=args[role==='staff'?2:1];window.turniCalls.push({op,payload});
   const response=()=>{if(window.turniFail){fail({message:'Fixture error'});return;}
    if(op==='view'){const v=D.view(state,actor,roster);return ok({test:true,ok:true,role:window.turniWrongRole?'other':role,writeBlocked:false,context:{serverNow:now,performanceEnabled:true,personId:role==='staff'?'sara':null,people:roster.filter(id=>role!=='staff'||id===actor.id).map(id=>({id,name:people[id]}))},data:{...v,shifts:v.shifts.map(s=>({...s,attendance:role==='staff'?s.attendance:D.attendanceView(s),...(role==='staff'?{}:{reservationState:s.performanceIntent?(['reserved','notWritten'].includes(s.performanceIntent.phase)?'closable':'uncertain'):null})}))}});}
    if(op==='command'){const c=payload.command;try{const result=apply(actor,c,c.type==='clockOut'?now+15*60000:now);
      if(window.turniLoseOnce){window.turniLoseOnce=false;return fail({message:'Synthetic response lost'});}
      return ok({test:true,ok:true,result:result.result,replayed:result.replayed});}catch(e){return ok({test:true,ok:false,code:e.code||'SERVICE_UNAVAILABLE'});}}
    if(op==='draft'){const d=D.performanceDraft(state,actor,payload.shiftId,roster);
     if(payload.shiftId==='night')return ok({test:true,ok:true,role,data:{...d,canSubmit:true,blockReason:null,legacyFields:null,actualInterval:{start:'2026-12-14T22:00+01:00',end:'2026-12-15T06:00+01:00',minutes:480},extendedFields:{person:'sara',date:'2026-12-14',start:'22:00',end:'06:00',startLocal:'2026-12-14T22:00+01:00',endLocal:'2026-12-15T06:00+01:00'}}});
     return ok({test:true,ok:true,role,data:{...d,canSubmit:!d.missingStart,blockReason:d.missingStart?'MISSING_START':null,legacyFields:d.missingStart?null:{person:'sara',date:'2026-12-15',start:'10:00',end:'10:15'}}});}
    if(op==='save'){
     const p=payload.payload;
     const explicit=payload.shiftId==='night';
     if(role!=='staff'||p.person!==actor.id||p.activity!=='Assistenza'||(explicit?(p.date!=='2026-12-14'||p.start!=='22:00'||p.end!=='06:00'||p.startLocal!=='2026-12-14T22:00+01:00'||p.endLocal!=='2026-12-15T06:00+01:00'):(p.date!=='2026-12-15'||p.start!=='10:00'||p.end!=='10:15'||p.startLocal!==undefined)))return fail({message:'Invalid fixture save'});
     const row=state.shifts.find(s=>s.id===payload.shiftId);
     if(!row||row.revision!==payload.expectedRevision)return fail({message:'Stale fixture'});
     const linked=D.recordVerifiedPerformance(state,actor,{id:payload.operationId,type:'linkPerformance',entityId:row.id,expectedRevision:row.revision,performanceId:p.id},now+20*60000,roster,{id:p.id,shiftId:row.id,personId:actor.id,status:'registered'});
     state=linked.state;
     // Simulate save success with response lost; next action must only reconcile.
     return fail({message:'Synthetic response lost'});
    }
    if(op==='retire'){
     if(role==='staff')return fail({message:'Not allowed'});
     const row=state.shifts.find(s=>s.id===payload.shiftId),p=row?.performanceIntent;
     if(!p||!['reserved','notWritten'].includes(p.phase)||!payload.reason)return fail({message:'Invalid fixture retirement'});
     try{state=D.fenceVerifiedPerformanceSave(state,actor,{id:payload.operationId,type:'retirePerformanceSave',entityId:row.id,expectedRevision:payload.expectedRevision,performanceId:p.id,reason:payload.reason},now+4*3600000,roster,{kind:'retirePerformanceSave',id:p.id,shiftId:row.id,personId:row.personId,payloadDigest:p.payloadDigest,unused:true}).state;
     return ok({test:true,ok:true,role,data:{status:'retired'}});}catch(e){return fail({message:'Invalid retirement'});}
    }
    if(op==='associationoptions'){
     const row=state.shifts.find(s=>s.id===payload.shiftId);
     if(role==='staff'||!row||row.revision!==payload.expectedRevision||row.performance)return ok({test:true,ok:false,code:'ACCESS_DENIED'});
     return ok({test:true,ok:true,role,data:{shiftId:row.id,revision:row.revision,personId:row.personId,date:payload.date,options:[row.id==='night-assoc'?{performanceId:'55555555-5555-4555-8555-555555555555',date:'2026-12-14',start:'22:00',end:'06:00',startLocal:'2026-12-14T22:00+01:00',endLocal:'2026-12-15T06:00+01:00',activity:'Assistenza',state:'Approvato'}:{performanceId:'11111111-1111-4111-8111-111111111111',date:payload.date,start:'09:00',end:'10:00',activity:'Assistenza',state:'Approvato'}]}});
    }
    if(op==='associationpreview'||op==='associate'){
     const row=state.shifts.find(s=>s.id===payload.shiftId),night=row?.id==='night-assoc',id=night?'55555555-5555-4555-8555-555555555555':'11111111-1111-4111-8111-111111111111';
     if(role==='staff'||!row||row.revision!==payload.expectedRevision||payload.performanceId!==id||row.performance)return ok({test:true,ok:false,code:'ACCESS_DENIED'});
     if(op==='associationpreview')return ok({test:true,ok:true,role,data:{shiftId:row.id,revision:row.revision,personId:row.personId,performanceId:id,...(night?{date:'2026-12-14',start:'22:00',end:'06:00',startLocal:'2026-12-14T22:00+01:00',endLocal:'2026-12-15T06:00+01:00'}:{date:'2026-12-15',start:'09:00',end:'10:00'}),activity:'Assistenza',state:'Approvato',fingerprint:'a'.repeat(64)}});
     if(payload.fingerprint!=='a'.repeat(64))return fail({message:'Invalid confirmation'});
     try{state=D.recordVerifiedPerformance(state,actor,{id:payload.operationId,type:'linkPerformance',entityId:row.id,expectedRevision:row.revision,performanceId:id},now,roster,{id,shiftId:row.id,personId:row.personId,status:'registered',origin:'explicitManualAssociation'}).state;
     return ok({test:true,ok:true,role,data:{status:'linked'}});}catch(e){return fail({message:'Invalid association'});}
    }
    if(op==='reconcile'){
     const row=state.shifts.find(s=>s.id===payload.shiftId);
     if(window.turniAnnulOnce&&role!=='staff'&&row?.performance?.status==='registered'){
      window.turniAnnulOnce=false;const id=row.performance.id;
      state=D.recordVerifiedPerformance(state,actor,{id:'fixture-void-'+id,type:'voidPerformanceLink',entityId:row.id,expectedRevision:row.revision,performanceId:id},now,roster,{id,shiftId:row.id,personId:row.personId,status:'annulled'}).state;
     }
     return ok({test:true,ok:true,role,data:{status:state.shifts.find(s=>s.id===payload.shiftId)?.performance?.status==='registered'?'linked':state.shifts.find(s=>s.id===payload.shiftId)?.performance?.status==='annulled'?'annulled':'reviewRequired'}});
    }
    if(op==='report'){const r=TurniExport.report(D,state,actor,roster,people,payload,now);return ok({test:true,ok:true,role,data:{period:r.period,person:r.person,sheets:r.sheets}});}
    return fail({message:'Invalid turni fixture operation'});
   };setTimeout(response,window.turniDelay);return;
  }
  setTimeout(()=>{if(name==='verificaLinkPersonaleTest')ok({test:true,person:'Sara'});else if(/notifiche|leggiNotifica/i.test(name)){
    if(/^leggiNotifica/i.test(name))window.turniBellRead=true;
    ok({test:true,total:1,unread:window.turniBellRead?0:1,entries:[{id:'a'.repeat(64),at:new Date(now).toISOString(),title:'Notifica turno di prova',detail:'Consulta il tuo calendario.',read:window.turniBellRead,section:'turniplan',target:{kind:'shift',id:'one'}}]});
   }else fail({message:'Funzione legacy non esercitata nella fixture turni'});},10);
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
        doc.write_text(html.replace("<head>","<head><script>"+(root/"modules/turni/domain.js").read_text()+"</script>"+mock.replace("ROLE",json.dumps("owner" if role=="personal" else role)),1),encoding="utf-8")
        page=browser.new_page(viewport={"width":1366,"height":900},locale="it-IT",timezone_id="Europe/Rome")
        page.route("https://**/*",lambda route:route.abort())
        errors=[]
        page.on("pageerror",lambda e: errors.append(str(e)))
        page.goto(doc.as_uri())
        if role=="staff":expect(page.locator("body")).to_have_class(__import__("re").compile("authorized"))
        attr={"admin":"data-tab","personal":"data-simple-tab","staff":"data-section"}[role]
        nav=page.locator("["+attr+"=turniplan]")
        expect(page.locator("#notifBell")).to_be_visible()
        page.locator("#notifBell").click()
        expect(page.locator("#notifDialog")).to_be_visible()
        notice=page.locator("#notifEntries").get_by_role("button",name=__import__("re").compile("Notifica turno di prova"))
        expect(notice).to_be_visible()
        page.screenshot(path=str(screens/(role+"-turni-bell.png")),full_page=True)
        notice.click()
        expect(page.locator("#notifDialog")).to_be_hidden()
        assert page.evaluate("window.turniBellRead===true")
        print("PORTAL_TURNI_BELL_OK",role,flush=True)
        if role=="staff":
            print("STAFF_NAV_DIAG",page.evaluate("""()=>({section:typeof section==='undefined'?null:section,sectionExists:typeof sectionNames!=='undefined'&&Object.hasOwn(sectionNames,'turniplan'),rootHidden:document.getElementById('turniPortalRoot').hidden,appHidden:document.getElementById('app').hidden,authorized:document.body.classList.contains('authorized'),mounted:!!window.turniPortalUI_})"""),"errors",errors,flush=True)
        panel=page.locator("#turniPortalRoot")
        expect(panel).to_be_visible()
        expect(panel.locator(".tu-status")).to_have_text("Turni aggiornati.")
        expect(panel).to_contain_text("Collaboratrice A")
        expect(panel.locator('.tu-detail').first).to_contain_text('Collaboratrice A')
        assert page.evaluate("document.activeElement===document.querySelector('#turniPortalRoot .tu-detail')")
        page.screenshot(path=str(screens/(role+"-turni-target.png")),full_page=True)
        page.evaluate("window.turniPortalUI_.openNotice({kind:'request',id:'request-one'})")
        expect(panel.locator('[data-turni-request=request-one]')).to_be_focused()
        page.evaluate("window.turniPortalUI_.openNotice({kind:'shift',id:'unknown-shift'})")
        expect(panel.locator(".tu-status")).to_contain_text("non è più disponibile")
        page.evaluate("window.turniPortalUI_.openNotice({kind:'shift',id:'one'})")
        expect(panel.locator(".tu-status")).to_have_text("Turni aggiornati.")
        expect(panel.locator(".tu-detail").first).to_be_focused()
        print('PORTAL_TURNI_TARGET_OK',role,flush=True)
        panel.locator("[data-turni-shift=missing-start]").click()
        expect(panel.locator(".tu-detail").first).to_contain_text("Entrata non timbrata" if role=="staff" else "Correzione timbrature · In attesa di verifica")
        expect(panel.locator(".tu-detail").first).to_contain_text("UTC+01:00")
        if role=="staff":
            panel.get_by_role("button",name="Visualizza bozza prestazione").click()
            expect(panel).to_contain_text("Entrata mancante: occorre verificare l’orario effettivo.")
            expect(panel.get_by_role("button",name="Apri modulo prestazione")).to_have_count(0)
        page.screenshot(path=str(screens/(role+"-missing-punch.png")),full_page=True)
        print("PORTAL_MISSING_PUNCH_OK",role,flush=True)
        if role=="staff":
            form=panel.locator("details").filter(has=page.get_by_text("Comunica timbratura mancante",exact=True))
            form.locator("summary").click()
            expect(form.locator("[name=startDay]")).to_have_value("")
            expect(form.locator("[name=startTime]")).to_have_value("")
            expect(form.locator("[name=endDay]")).to_have_value("14/12/2026")
            expect(form.locator("[name=endTime]")).to_have_attribute("readonly","")
            form.locator("[name=startDay]").fill("14/12/2026");form.locator("[name=startTime]").fill("09:00")
            form.locator("[name=reason]").fill("Ingresso dimenticato")
            page.screenshot(path=str(screens/"staff-correction-request.png"),full_page=True)
            form.get_by_role("button",name="Invia richiesta",exact=True).click()
            expect(panel.locator(".tu-detail").first).to_contain_text("Correzione timbrature · In attesa di verifica")
            expect(panel.get_by_role("button",name="Visualizza bozza prestazione")).to_have_count(0)
            expect(panel.get_by_text("Decidi sulla richiesta di correzione",exact=True)).to_have_count(0)
        else:
            expect(panel.locator(".tu-detail").first).to_contain_text("Ingresso dimenticato")
            expect(panel.get_by_role("button",name="Cerca prestazioni",exact=True)).to_have_count(0)
            form=panel.locator("details").filter(has=page.get_by_text("Decidi sulla richiesta di correzione",exact=True))
            form.locator("summary").click()
            page.screenshot(path=str(screens/(role+"-correction-decision.png")),full_page=True)
            form.get_by_role("button",name="Conferma decisione",exact=True).click()
            expect(panel.locator(".tu-detail").first).to_contain_text("Correzione timbrature · Approvata")
            expect(panel.get_by_text("Revoca correzione approvata",exact=True)).to_be_visible()
        print("PORTAL_ATTENDANCE_CORRECTION_OK",role,flush=True)
        if role=="staff":
            expect(panel).not_to_contain_text("Collaboratrice B")
            expect(panel.get_by_label("Filtra collaboratrice")).to_be_hidden()
            panel.locator("[data-turni-shift=one]").click()
            expect(panel.get_by_label("ID della prestazione già registrata")).to_have_count(0)
            panel.get_by_role("button",name="Timbra entrata",exact=True).click()
            expect(panel).to_contain_text("Entrata registrata")
            panel.get_by_role("button",name="Timbra uscita",exact=True).click()
            expect(panel).to_contain_text("Prestazione da completare")
            panel.get_by_role("button",name="Visualizza bozza prestazione").click()
            expect(panel).to_contain_text("10:00–10:15")
            expect(panel).to_contain_text("Nessuna prestazione salvata")
            panel.get_by_role("button",name="Apri modulo prestazione").click()
            expect(page.locator("#registerPanel")).to_be_visible()
            expect(page.locator("#turniDraftBanner")).to_be_visible()
            expect(page.locator("#date")).to_have_value("2026-12-15")
            expect(page.locator("[name=ingresso]")).to_have_value("10:00")
            expect(page.locator("[name=uscita]")).to_have_value("10:15")
            page.locator("#activity").select_option("Assistenza")
            page.screenshot(path=str(screens/"staff-linked-form.png"),full_page=True)
            page.evaluate("window.confermaInterna_=async()=>true")
            page.locator("#workForm button[type=submit]").click()
            expect(page.locator("#workStatus")).to_contain_text("Esito non confermato")
            expect(page.locator("#workFields")).to_have_attribute("disabled","")
            expect(page.locator("#date")).to_be_disabled()
            expect(page.locator("#workForm button[type=submit]")).to_be_disabled()
            page.screenshot(path=str(screens/"staff-linked-uncertain.png"),full_page=True)
            page.locator("#turniDraftVerify").click()
            expect(page.locator("#workStatus")).to_contain_text("Prestazione collegata al turno")
            expect(page.locator("#turniDraftBanner")).to_be_hidden()
            assert page.evaluate("window.turniCalls.filter(x=>x.op==='save').length===1 && window.turniCalls.filter(x=>x.op==='reconcile').length===1")
            if not nav.is_visible():page.locator("#menuToggle").click()
            nav.click()
            expect(panel.locator(".tu-status")).to_have_text("Turni aggiornati.")
            panel.locator("[data-turni-shift=one]").click()
            expect(panel.locator(".tu-detail").first).to_contain_text("Prestazione registrata")
            print("PORTAL_LINKED_FORM_OK",flush=True)
            panel.locator("[data-turni-shift=night]").first.click()
            panel.get_by_role("button",name="Visualizza bozza prestazione").click()
            expect(panel).to_contain_text("480 minuti")
            panel.get_by_role("button",name="Apri modulo prestazione").click()
            expect(page.locator("#turniExtendedInterval")).to_be_visible()
            expect(page.locator("#turniExtendedInterval")).to_contain_text("15/12/2026 06:00 (UTC+01:00)")
            expect(page.locator("#date")).to_have_attribute("readonly","")
            expect(page.locator("[name=ingresso]")).to_have_attribute("readonly","")
            expect(page.locator("[name=uscita]")).to_have_attribute("readonly","")
            page.locator("#activity").select_option("Assistenza")
            page.screenshot(path=str(screens/"staff-extended-form.png"),full_page=True)
            page.locator("#workForm button[type=submit]").click()
            expect(page.locator("#workStatus")).to_contain_text("Esito non confermato")
            page.locator("#turniDraftVerify").click()
            expect(page.locator("#workStatus")).to_contain_text("Prestazione collegata al turno")
            expect(page.locator("#turniExtendedInterval")).to_be_hidden()
            expect(page.locator("#date")).not_to_have_attribute("readonly","")
            assert page.evaluate("window.turniCalls.filter(x=>x.op==='save'&&x.payload.shiftId==='night').length===1 && window.turniCalls.filter(x=>x.op==='reconcile'&&x.payload.shiftId==='night').length===1")
            if not nav.is_visible():page.locator("#menuToggle").click()
            nav.click()
            expect(panel.locator(".tu-status")).to_have_text("Turni aggiornati.")
            panel.locator("[data-turni-shift=night]").first.click()
            expect(panel.locator(".tu-detail").first).to_contain_text("Prestazione registrata")
            print("PORTAL_EXTENDED_FORM_OK",flush=True)
        else:
            expect(panel).to_contain_text("Collaboratrice B")
            panel.get_by_label("Filtra collaboratrice").select_option("sonia")
            expect(panel.locator("[data-turni-shift=one]")).to_have_count(0)
            panel.get_by_label("Filtra collaboratrice").select_option("")
            panel.locator("[data-turni-shift=one]").click()
            expect(panel.get_by_label("Data della prestazione (gg/mm/aaaa)")).to_have_value("15/12/2026")
            panel.get_by_role("button",name="Cerca prestazioni",exact=True).click()
            expect(panel).to_contain_text("Ricerca completata. Nessun collegamento automatico.")
            assert page.evaluate("window.turniCalls.filter(x=>x.op==='associate').length===0")
            panel.get_by_role("button",name="Verifica 09:00–10:00",exact=True).click()
            expect(panel.get_by_role("button",name="Conferma associazione",exact=True)).to_be_visible()
            expect(panel).to_contain_text("09:00–10:00")
            assert page.evaluate("window.turniCalls.filter(x=>x.op==='associate').length===0")
            page.screenshot(path=str(screens/(role+"-association-preview.png")),full_page=True)
            panel.get_by_role("button",name="Conferma associazione",exact=True).click()
            expect(panel.locator(".tu-status")).to_contain_text("Prestazione esistente associata")
            expect(panel.locator(".tu-detail").first).to_contain_text("Prestazione registrata")
            assert page.evaluate("window.turniCalls.filter(x=>x.op==='associate').length===1 && window.turniCalls.filter(x=>x.op==='save').length===0")
            print("PORTAL_ASSOCIATION_OK",role,flush=True)
            page.evaluate("window.turniAnnulOnce=true")
            panel.get_by_role("button",name="Verifica registrazione",exact=True).click()
            expect(panel.locator(".tu-status")).to_contain_text("Annullamento della prestazione verificato")
            expect(panel.locator(".tu-detail").first).to_contain_text("Confermato")
            expect(panel.locator(".tu-detail").first).to_contain_text("Da verificare")
            print("PORTAL_VOID_LINK_OK",role,flush=True)
            panel.locator("[data-turni-shift=night-assoc]").first.click()
            expect(panel.get_by_label("Data della prestazione (gg/mm/aaaa)")).to_have_value("14/12/2026")
            panel.get_by_role("button",name="Cerca prestazioni",exact=True).click()
            panel.get_by_role("button",name="Verifica 14/12/2026 22:00 (UTC+01:00) – 15/12/2026 06:00 (UTC+01:00) · 480 minuti",exact=True).click()
            expect(panel.get_by_role("button",name="Conferma associazione",exact=True)).to_be_visible()
            expect(panel.locator(".tu-detail").first).to_contain_text("15/12/2026 06:00 (UTC+01:00)")
            expect(panel.locator(".tu-detail").first).to_contain_text("480 minuti")
            page.screenshot(path=str(screens/(role+"-extended-association.png")),full_page=True)
            panel.get_by_role("button",name="Conferma associazione",exact=True).click()
            expect(panel.locator(".tu-status")).to_contain_text("Prestazione esistente associata")
            assert page.evaluate("window.turniCalls.filter(x=>x.op==='associate'&&x.payload.shiftId==='night-assoc').length===1 && window.turniCalls.filter(x=>x.op==='save').length===0")
            print("PORTAL_EXTENDED_ASSOCIATION_OK",role,flush=True)
            panel.locator("[data-turni-shift=recovery]").click()
            expect(panel.get_by_role("button",name="Cerca prestazioni",exact=True)).to_have_count(0)
            form=panel.locator("details").filter(has=page.get_by_text("Sblocca registrazione non eseguita",exact=True))
            form.locator("summary").click()
            form.locator("[name=reason]").fill("Archivio verificato")
            page.screenshot(path=str(screens/(role+"-retire-reservation.png")),full_page=True)
            form.get_by_role("button",name="Verifica e sblocca",exact=True).click()
            expect(panel.locator(".tu-status")).to_contain_text("Tentativo chiuso")
            expect(panel.get_by_role("button",name="Cerca prestazioni",exact=True)).to_be_visible()
            assert page.evaluate("window.turniCalls.filter(x=>x.op==='retire').length===1 && window.turniCalls.filter(x=>x.op==='save').length===0")
            print("PORTAL_RETIRE_RESERVATION_OK",role,flush=True)
        panel.locator("[data-turni-shift=three]").click()
        panel.get_by_role("button",name="Conferma turno",exact=True).click()
        expect(panel.locator(".tu-detail").first).to_contain_text("Confermato")
        # Exercise added form commands against the actual domain, not a mock success.
        if role=="staff":
            form=panel.locator("details").filter(has=page.get_by_text("Comunica o aggiorna disponibilità",exact=True))
            form.locator("summary").click()
            form.locator("[name=slots]").fill("16/12/2026 09:00 16/12/2026 10:30\n16/12/2026 15:00 16/12/2026 17:00")
            form.get_by_role("button",name="Conferma",exact=True).click()
            expect(panel).to_contain_text("Disponibile")
            panel.locator("[data-turni-shift=three]").click()
            f=panel.locator("details").filter(has=page.get_by_text("Segnala impedimento o cambio orario",exact=True))
            f.locator("summary").click();f.locator("[name=reason]").fill("Impegno di prova")
            f.get_by_role("button",name="Conferma",exact=True).click()
            expect(panel).to_contain_text("Impedimento: Impegno di prova")
        else:
            f=panel.locator("details").filter(has=page.get_by_text("Aggiungi turno o ricorrenza",exact=True))
            f.locator("summary").click()
            f.locator("[name=person]").select_option("sonia")
            f.locator("[name=mode]").select_option("agreed")
            f.locator("[name=startDay]").fill("17/12/2026");f.locator("[name=startTime]").fill("09:00")
            f.locator("[name=endDay]").fill("17/12/2026");f.locator("[name=endTime]").fill("10:00")
            f.locator("[name=count]").fill("2")
            page.evaluate("window.turniLoseOnce=true")
            f.get_by_role("button",name="Conferma",exact=True).click()
            retry=panel.get_by_role("button",name="Verifica e riprova la stessa operazione")
            expect(retry).to_be_enabled()
            retry.click()
            expect(retry).to_be_hidden()
            commands=page.evaluate("window.turniCalls.filter(x=>x.op==='command'&&x.payload.command.type==='createWeeklySeries').map(x=>x.payload.command)")
            assert len(commands)==2 and commands[0]==commands[1],commands
            assert commands[0]["count"]==2
            # The newly created recurring shift can be edited without losing the original.
            created=commands[0]["entityId"]+"-0"
            panel.locator("[data-turni-shift='"+created+"']").click()
            f=panel.locator("details").filter(has=page.get_by_text("Modifica o sostituisci",exact=True))
            f.locator("summary").click()
            f.locator("[name=startTime]").fill("09:15");f.locator("[name=reason]").fill("Cambio di prova")
            f.get_by_role("button",name="Conferma",exact=True).click()
            expect(panel.locator(".tu-status")).to_contain_text("Operazione confermata")
            assert page.evaluate("window.turniCalls.some(x=>x.op==='command'&&x.payload.command.type==='proposeShiftChange')")
            # Open and close a request, independently of scheduled shifts.
            f=panel.locator("details").filter(has=page.get_by_text("Richiedi disponibilità",exact=True))
            f.locator("summary").click()
            f.locator("[name=from]").fill("21/12/2026");f.locator("[name=to]").fill("27/12/2026")
            f.get_by_role("button",name="Conferma",exact=True).click()
            expect(panel).to_contain_text("2026-12-21 – 2026-12-27")
            f=panel.locator("details").filter(has=page.get_by_text("Chiudi richiesta",exact=True)).last
            f.locator("summary").click();f.get_by_role("button",name="Conferma",exact=True).click()
            expect(panel).to_contain_text("2026-12-21 – 2026-12-27 · Chiusa")
            f=panel.locator("details").filter(has=page.get_by_text("Verifica copertura programmata",exact=True))
            f.locator("summary").click();f.locator("[name=minimum]").fill("2")
            f.get_by_role("button",name="Verifica fascia",exact=True).click()
            expect(f).to_contain_text("1 su 2")

        report=panel.locator("details").filter(has=page.get_by_text("Esporta turni e riepiloghi",exact=True))
        report.locator("summary").click()
        with page.expect_download() as downloaded:
            report.get_by_role("button",name="Prepara report").click()
        dest=screens/(role+"-turni.xlsx")
        downloaded.value.save_as(dest)
        import zipfile
        with zipfile.ZipFile(dest) as z:
            assert z.testzip() is None
            if role=="staff":
                assert b'Storico' not in z.read("xl/workbook.xml")
                assert all(b'Collaboratrice B' not in z.read(n) for n in z.namelist() if n.startswith("xl/worksheets/"))
        expect(panel.locator(".tu-status")).to_have_text("Report generato.")
        report.locator("[name=format]").select_option("pdf")
        report.get_by_role("button",name="Prepara report").click()
        expect(panel.locator(".tu-print")).to_be_visible()
        if role=="staff":expect(panel.locator(".tu-print")).not_to_contain_text("Collaboratrice B")
        page.screenshot(path=str(screens/(role+"-report.png")),full_page=True)
        panel.get_by_role("button",name="Chiudi report").click()
        print("PORTAL_OPERATIONS_OK",role,flush=True)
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
        if role=='personal':assert not page.locator('body').evaluate("e=>e.classList.contains('menu-open')")
        page.screenshot(path=str(screens/(role+"-phone.png")),full_page=True)
        # Exercise the generated historical interval formatter in the actual portal,
        # using visible text nodes at both viewport sizes (no native data).
        page.evaluate("""()=>{
          const host=document.createElement('section');
          host.id='fixtureHistoryReview';host.className='simple-card';
          host.style.cssText='position:fixed;inset:72px 12px auto;max-width:620px;z-index:9999;background:white;color:#24382e;border:1px solid #87988c;border-radius:12px;padding:16px;box-sizing:border-box;overflow-wrap:anywhere';
          const title=document.createElement('h3');title.textContent='Storico prestazioni — fixture sintetica';host.append(title);
          for(const [row,legacy] of [
            [{},'15/12/2026 · 09:00–10:00'],
            [{startLocal:'2026-12-15T22:00+01:00',endLocal:'2026-12-16T06:00+01:00',compensation:{}},'legacy'],
            [{startLocal:'2026-10-25T02:30+02:00',endLocal:'2026-10-25T02:30+01:00'},'legacy'],
            [{startLocal:null,endLocal:null},'legacy']
          ]){const line=document.createElement('p');line.textContent=turniHistoryInterval_(row,legacy);host.append(line);}
          document.body.append(host);
        }""")
        history=page.locator('#fixtureHistoryReview')
        expect(history).to_contain_text('15/12/2026 · 09:00–10:00')
        expect(history).to_contain_text('15/12/2026 22:00 (UTC+01:00) – 16/12/2026 06:00 (UTC+01:00)')
        expect(history).to_contain_text('25/10/2026 02:30 (UTC+02:00) – 25/10/2026 02:30 (UTC+01:00)')
        expect(history).to_contain_text('Intervallo da verificare')
        assert history.evaluate("(e)=>e.scrollWidth<=e.clientWidth+1")
        history.screenshot(path=str(screens/(role+'-history-label-phone.png')))
        page.set_viewport_size({"width":1366,"height":900})
        history.screenshot(path=str(screens/(role+'-history-label-desktop.png')))
        page.evaluate("document.getElementById('fixtureHistoryReview').remove()")
        print('PORTAL_HISTORY_LABEL_OK',role,flush=True)
        assert not errors,(role,errors)
        print("PORTAL_BROWSER_OK",role,flush=True)
        page.close()
    browser.close()
