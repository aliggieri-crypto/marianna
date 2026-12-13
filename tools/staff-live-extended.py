"""Extended read-only hosted staff TEST checks. No authenticated artifacts or private output."""
import datetime
import os
import re
import runpy
import sys
import time
from zoneinfo import ZoneInfo
from playwright.sync_api import sync_playwright, expect

# Fixed deployment and validated link parser used by the successful live run.
runner=runpy.run_path("tools/staff-remote-test.py")
parse_link=runpy.run_path("tools/staff-live-link-check.py")["parse_link"]
nav=runner["nav"]
timed=runner["timed"]

def verified_tokens():
    base=runner["base_url"]()
    tokens=[]
    for key,label in (("STAFF_A_TEST_LINK","staff_a"),("STAFF_B_TEST_LINK","staff_b")):
        status,token=parse_link(os.environ.pop(key,""),base)
        print(label+" link validation: "+status,flush=True)
        tokens.append(token)
    if any(t is None for t in tokens) or tokens[0]==tokens[1]:
        raise RuntimeError("link_validation_failed")
    return base,tokens

def summary(frame):
    nav(frame,"summary")
    expect(frame.locator("#summaryData")).to_be_visible(timeout=60000)
    expect(frame.locator("#summaryStatus")).to_have_text("Riepilogo aggiornato.",timeout=60000)

def sections(frame,label):
    def shifts():
        nav(frame,"shifts")
        expect(frame.locator("#shiftsView")).to_be_visible()
        expect(frame.locator("#summaryStatus")).to_have_text("Riepilogo aggiornato.",timeout=60000)
        expect(frame.locator("#rows")).to_be_visible()
        # Filter without mutating archive or choosing a shift.
        frame.locator("#filter").select_option("paid")
        frame.locator("#filter").select_option("all")
    def payments():
        nav(frame,"payments")
        expect(frame.locator("#paymentsView")).to_be_visible()
        expect(frame.locator("#summaryStatus")).to_have_text("Riepilogo aggiornato.",timeout=60000)
        expect(frame.locator("#paymentTotal")).not_to_have_text("")
        frame.locator("#paymentSource").select_option("Contanti")
        frame.locator("#paymentSource").select_option("all")
    def monte():
        nav(frame,"monte")
        expect(frame.locator("#montePanel")).to_be_visible()
        expect(frame.locator("#monteStatus")).to_have_text("Monte ore aggiornato.",timeout=60000)
        expect(frame.locator("#monteResult")).to_be_visible()
    def report():
        nav(frame,"report")
        expect(frame.locator("#reportView")).to_be_visible()
        expect(frame.locator("#pdf")).to_be_enabled(timeout=60000)
        # PDF generation/email not invoked: this checks access to the view only.
    for name,fn in [("shift_filters",shifts),("payment_filters",payments),("hours_balance",monte),("report_view",report)]:
        timed(label+" "+name,fn)

def own_ids(frame,token,role,start,end):
    # Existing read RPC. Return only eligible IDs into ephemeral process memory.
    result=frame.evaluate("""({token,role,start,end})=>new Promise(resolve=>{
      const timer=setTimeout(()=>resolve({ok:false}),60000);
      const finish=r=>{clearTimeout(timer);resolve(r)};
      google.script.run.withSuccessHandler(r=>{
        if(!r||r.test!==true||r.person!==role||!Array.isArray(r.rows)){
          finish({ok:false});return;
        }
        finish({ok:true,ids:r.rows.map(x=>x.id).filter(x=>typeof x==='string'&&
          /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(x))});
      }).withFailureHandler(()=>finish({ok:false})).riepilogoPersonaleTest(token,start,end);
    })""",{"token":token,"role":role,"start":start,"end":end})
    if not result.get("ok"):
        raise RuntimeError("summary_scope_failed")
    ids=result["ids"]
    if len(set(ids))!=len(ids):
        raise RuntimeError("duplicate_own_ids")
    return set(ids)

def shift_check(frame,token,role,sid):
    # No correction submission; this function reads details of one shift.
    return frame.evaluate("""({token,role,sid})=>new Promise(resolve=>{
      const timer=setTimeout(()=>resolve('unexpected'),60000);
      const finish=r=>{clearTimeout(timer);resolve(r)};
      google.script.run.withSuccessHandler(r=>{
        finish(r&&r.test===true&&r.id===sid&&r.person===role&&r.canSave===false?'own_allowed':'unexpected');
      }).withFailureHandler(e=>{
        finish(/Prestazione non disponibile/.test(String(e&&e.message||''))?'denied':'unexpected');
      }).datiSegnalazionePersonaleTest(token,sid);
    })""",{"token":token,"role":role,"sid":sid})

def scope_checks(sessions):
    today=datetime.datetime.now(ZoneInfo("Europe/Rome")).date()
    # Two bounded read periods: recent year and historical synthetic test year.
    periods=[((today-datetime.timedelta(days=365)).isoformat(),today.isoformat()),
             ("2020-01-01","2020-12-31")]
    own=[set(),set()]
    for start,end in periods:
        for i,s in enumerate(sessions):
            own[i].update(own_ids(s["frame"],s["token"],s["role"],start,end))
        if all(own):
            break
    if own[0]&own[1]:
        raise RuntimeError("cross_role_overlap")
    print("Scope: disjoint returned shift identifiers PASS",flush=True)
    missing=False
    for i,s in enumerate(sessions):
        if not own[i]:
            print(s["label"]+" own shift: NOT_EXERCISED no eligible record",flush=True)
            missing=True
        else:
            if shift_check(s["frame"],s["token"],s["role"],sorted(own[i])[0])!="own_allowed":
                raise RuntimeError("own_shift_not_allowed")
            print(s["label"]+" own shift read PASS",flush=True)
        if not own[1-i]:
            print(s["label"]+" foreign shift: NOT_EXERCISED no eligible other record",flush=True)
            missing=True
        else:
            if shift_check(s["frame"],s["token"],s["role"],sorted(own[1-i])[0])!="denied":
                raise RuntimeError("foreign_shift_not_denied")
            print(s["label"]+" foreign shift read denied PASS",flush=True)
    # Missing fixture is not treated as a successful negative authorization check.
    if missing:
        print("Scope coverage incomplete; no eligible records in one or more periods.",flush=True)
    return not missing

def interval_checks(sessions):
    # Independent idle intervals for each session, not cumulative checkpoints.
    for minutes in (1,5,15,30):
        for s in sessions:
            nav(s["frame"],"register")
            expect(s["frame"].locator("#registerPanel")).to_be_visible()
            s["away_since"]=time.monotonic()
        print("Idle interval started: "+str(minutes)+" min; no manual interaction.",flush=True)
        for s in sessions:
            remaining=s["away_since"]+60*minutes-time.monotonic()
            if remaining>0:
                time.sleep(remaining)
            idle_ms=round((time.monotonic()-s["away_since"])*1000)
            started=time.monotonic()
            summary(s["frame"])
            elapsed=round((time.monotonic()-started)*1000)
            print(s["label"]+" return_after_"+str(minutes)+"m PASS; idle_ms "+str(idle_ms)+" return_ms "+str(elapsed),flush=True)
    for s in sessions:
        def refresh():
            s["frame"].locator("#refresh").click()
            expect(s["frame"].locator("#summaryStatus")).to_have_text("Riepilogo aggiornato.",timeout=60000)
        timed(s["label"]+" final_manual_refresh",refresh)

def main():
    base,tokens=verified_tokens()
    sessions=[]
    complete=False
    with sync_playwright() as pw:
        browser=pw.chromium.launch(headless=True)
        try:
            for i,(token,who) in enumerate(zip(tokens,("Sara","Sonia"))):
                ctx=browser.new_context(viewport={"width":1366,"height":900},locale="it-IT",timezone_id="Europe/Rome",accept_downloads=False)
                s={"context":ctx,"token":token,"role":who.lower(),"label":"staff_"+("a" if i==0 else "b")}
                sessions.append(s)
                page=ctx.new_page()
                page.goto(base+"#accesso="+token,wait_until="domcontentloaded",timeout=60000)
                f=runner["ui"](page)
                s["frame"]=f
                expect(f.locator("#app")).to_be_visible(timeout=60000)
                expect(f.locator("#gate")).to_be_hidden()
                expect(f.locator("#headerName")).to_have_text(who+" · Area riservata")
                timed(s["label"]+" prepare_summary",lambda:summary(f))
                sections(f,s["label"])
                summary(f)
            complete=scope_checks(sessions)
            interval_checks(sessions)
        finally:
            for s in sessions:
                s["context"].close()
            browser.close()
    print("Extended TEST reads and interval measurements completed; no screenshots, writes or full economic reconciliation.",flush=True)
    return 0 if complete else 3

if __name__=="__main__":
    try:
        sys.exit(main())
    except Exception:
        print("FAILED: extended TEST read or assertion; private diagnostics suppressed.",flush=True)
        sys.exit(1)
