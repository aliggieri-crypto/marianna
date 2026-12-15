"""Two actual DEV HTML documents, shared synthetic RPC state, no Google access."""
from pathlib import Path
from copy import deepcopy
from datetime import datetime, timezone
import shutil
from playwright.sync_api import sync_playwright, expect

ROOT=Path(__file__).resolve().parents[1]
HTML={"admin":(ROOT/"backend/Admin.html").read_text(),"personal":(ROOT/"backend/PonteMarianna.html").read_text()}
ID="00000000-0000-4000-8000-000000000001"
DAY="2026-01-02"
COMP={"mezzo":"","durationMinutes":60,"rateCents":1000,"workCents":1000,"forfaitCents":0,"refundCents":0,"totalCents":1000,"breakdownValid":True,"paid":False}
def row():
    return dict(id=ID,date=DAY,person="Sara",start="08:00",end="09:00",activity="Pulizie",note="",status="In attesa",paid="Non saldato",compensation=deepcopy(COMP),trace={"registration":None,"decision":None,"payment":None})
def reverse_keys(x):
    if isinstance(x,dict):return {k:reverse_keys(x[k]) for k in reversed(x)}
    if isinstance(x,list):return [reverse_keys(v) for v in x]
    return x
class Backend:
    def __init__(self):
        self.row=row();self.writes=[];self.events=[];self.calls=[];self.reads={"admin":0,"personal":0}
    def rpc(self,role,name,args):
        self.calls.append((role,name))
        if name=="identitaAdminTest":return {"test":True,"user":"admin@example.test","name":"Admin test","photo":""}
        if name=="getPrestazioniTest":
            self.reads[role]+=1;r={"test":True,"rows":[deepcopy(self.row)]}
            return reverse_keys(r) if self.reads[role]%2==0 else r
        if name=="homeMariannaTest":
            self.reads[role]+=1;pending=self.row["status"]=="In attesa";due=1000 if self.row["status"]=="Approvato" else 0
            people=[dict(person=p,name=p.title(),cents=due if p=="sara" else 0,count=int(due>0 and p=="sara"),blocked=0,available=True,canConfirm=True) for p in ("sara","sonia")]
            r=dict(test=True,today="2026-01-04",from_=DAY,to="2026-01-04",month=None,prior=None,pendingCount=int(pending),pending=[deepcopy(self.row)] if pending else [],adminPending=0,futurePending=0,futureApproved=0,anomalies=0,people=people,due=due,complete=True,counts={"sara":{"accomp":0,"accompPending":0,"hourPending":int(pending)},"sonia":{"accomp":0,"accompPending":0,"hourPending":0}},available=None)
            r["from"]=r.pop("from_")
            return reverse_keys(r) if self.reads[role]%2==0 else r
        if name=="monteOreMariannaTest":
            return {"test":True,"monteVersion":3,"from":args[1],"to":args[2],"people":[]}
        if name=="anteprimaPagamentoMariannaPonteTest":
            person,from_,to=args
            items=[dict(id=ID,date=DAY,start="08:00",end="09:00",minutes=60,cents=1000,activity="Pulizie",mezzo="",workCents=1000,forfaitCents=0,refundCents=0)] if person=="sara" and self.row["status"]=="Approvato" else []
            return {"test":True,"person":person,"from":from_,"to":to,"items":items,"totalCents":1000 if items else 0,"excluded":[],"canConfirm":True}
        if name in ("aggiornaStatoTest","decidiTurnoMariannaPonteTest"):
            assert (name,role) in (("aggiornaStatoTest","admin"),("decidiTurnoMariannaPonteTest","personal"))
            assert args[0]==ID and self.row["status"]=="In attesa"
            if role=="personal":assert args[1]=="In attesa"
            state=args[-1];assert state=="Approvato"
            self.row["status"]=state;self.row["trace"]["decision"]={"name":"Admin test" if role=="admin" else "Titolare test","at":"04/01/2026 12:00"}
            self.writes.append(role);self.events.append(role)
            return {"test":True,"id":ID,"status":state,"changed":True}
        if name in ("notificheAdminTest","notificheMariannaTest"):
            entries=[dict(id="decision-"+str(i),at="2026-01-04T12:00:00Z",title="Prestazione approvata",detail="Prestazione sintetica",read=False,section="prestazioni" if role=="admin" else "review") for i,who in enumerate(self.events) if who!=role]
            return {"test":True,"total":len(entries),"unread":len(entries),"entries":entries}
        # Unrelated sections may request reads at startup. No mock writes.
        if any(s in name.lower() for s in ("salva","conferma","registra","aggiorna","decidi")):raise AssertionError("Unexpected write: "+name)
        return {"test":True}
INIT="""(() => {
 function runner(success=()=>{},failure=()=>{}) {
  return new Proxy({}, {get(_,name) {
   if(name==='withSuccessHandler')return callback=>runner(callback,failure);
   if(name==='withFailureHandler')return callback=>runner(success,callback);
   if(name==='withUserObject')return ()=>runner(success,failure);
   return (...args)=>window.rpcTest(name,args).then(success,failure);
  }});
 }
 window.google={script:{run:runner()}};
})();"""
def page_for(context,role,backend):
    page=context.new_page()
    errors=[]
    page.on("pageerror",lambda e:errors.append(str(e)))
    page.expose_function("rpcTest",lambda name,args:backend.rpc(role,name,args))
    page.add_init_script(INIT)
    def isolate(route):
        if route.request.url=="https://"+role+".invalid/":
            route.fulfill(status=200,content_type="text/html; charset=utf-8",body=HTML[role])
        else:route.abort()
    page.route("**/*",isolate)
    page.clock.install(time=datetime(2026,1,4,12,0,tzinfo=timezone.utc))
    page.goto("https://"+role+".invalid/")
    return page,errors
def open_both(browser,backend):
    a=browser.new_context(viewport={"width":1440,"height":1000})
    p=browser.new_context(viewport={"width":1440,"height":1000})
    ap,ae=page_for(a,"admin",backend);pp,pe=page_for(p,"personal",backend)
    ap.locator('[data-tab="prestazioni"]').click()
    expect(ap.locator("#items .pill").first).to_have_text("In attesa")
    expect(pp.locator("#homePending")).to_have_text("1")
    pp.locator('#simpleHome').get_by_role('button',name='Controlla le ore',exact=True).click()
    expect(pp.locator("#simpleReviewList").get_by_role("button",name="Approva",exact=True)).to_be_enabled()
    # Establish notification baseline without waiting a real minute.
    for page in (ap,pp):
        page.evaluate("window.notifichePortalRefresh()")
    expect(ap.locator("#notifBell")).to_be_visible()
    expect(pp.locator("#notifBell")).to_be_visible()
    expect(ap.locator('#notifStatus')).to_have_text('Non ci sono notifiche.')
    expect(pp.locator('#notifStatus')).to_have_text('Non ci sono notifiche.')
    return a,p,ap,pp,ae,pe
def run(browser,role):
    b=Backend();a,p,ap,pp,ae,pe=open_both(browser,b)
    if role=="admin":
        ap.locator("#items").get_by_role("button",name="Approva",exact=True).click()
        ap.locator("#portalConfirmDialog").get_by_role("button",name="Conferma",exact=True).click()
        expect(ap.locator("#items .pill").first).to_have_text("Approvato")
        pp.clock.fast_forward(65000)
        expect(pp.locator("#simpleReviewList").get_by_role("button",name="Approva",exact=True)).to_have_count(0)
        expect(pp.locator("#simplePayList")).to_contain_text("10,00")
        pp.locator("#simpleHomeBack").click()
        expect(pp.locator("#homePending")).to_have_text("0")
    else:
        pp.locator("#simpleReviewList").get_by_role("button",name="Approva",exact=True).click()
        pp.locator(".payment-dialog").get_by_role("button",name="Conferma",exact=True).click()
        expect(pp.locator("#simpleReviewList").get_by_role("button",name="Approva",exact=True)).to_have_count(0)
        expect(pp.locator("#simplePayList")).to_contain_text("10,00")
        ap.clock.fast_forward(65000)
        expect(ap.locator("#items .pill").first).to_have_text("Approvato")
        expect(ap.locator("#items")).to_contain_text("Titolare test")
    assert b.writes==[role],b.writes
    assert not ae and not pe,(ae,pe)
    print("CROSS_PORTAL_BROWSER_OK",role,"single write, fresh opposite view",flush=True)
    a.close();p.close()
if __name__=="__main__":
    chrome=shutil.which("google-chrome") or shutil.which("chromium")
    assert chrome
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=chrome,headless=True,args=["--no-sandbox"])
        for role in ("admin","personal"):run(browser,role)
        browser.close()
