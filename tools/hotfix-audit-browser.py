"""Compare real elapsed-time navigation in isolated browser contexts; never contact PROD."""
import argparse, base64, io, re, shutil, subprocess, time
from PIL import Image
from playwright.sync_api import sync_playwright,expect
BASE="34fbb99c2ac6844ba1bbf257ec9eb835938e417c"
HOT="9589f37b6990cd649cdd20a173b5f44bf6875485"
ASSET="4a5a69b6531ce7a6ea6b129546c0225ebf4dee62"
def git(ref,path):
    return subprocess.check_output(["git","show",ref+":"+path])
def run(minutes):
    path="promotion-candidate/personal/PonteMarianna.html"
    documents=[git(ref,path).decode("utf-8") for ref in (BASE,HOT)]
    image=Image.open(io.BytesIO(git(ASSET,"assets/favicon-prod.png"))).convert("RGBA")
    assert image.size==(64,64) and image.getpixel((32,8))==(168,43,54,255)
    mock=r"""
    (() => {
      window.calls=[];
      const data={test:true,total:1,entries:[{operation:'SYNTHETIC',at:'2026-01-02T10:00:00Z',detail:'Synthetic data'}]};
      function runner(success=()=>{},failure=()=>{}){
       return new Proxy({}, {get(_,name){
        if(name==='withSuccessHandler')return callback=>runner(callback,failure);
        if(name==='withFailureHandler')return callback=>runner(success,callback);
        return (...args)=>{window.calls.push(name);setTimeout(()=>{
         if(name==='auditMariannaTest')success(data);
         else if(name==='notificheMariannaTest')success({test:true,total:0,unread:0,entries:[]});
         else if(name==='homeMariannaTest')success({test:true,today:'2026-12-13',pending:[],people:[],pendingCount:0,due:0,complete:true,adminPending:0});
         else failure({message:'Not exercised in isolated test'});
        },name==='auditMariannaTest'?250:10)};
       }});
      }
      window.google={script:{run:runner()}};
    })();
    """
    chrome=shutil.which("google-chrome") or shutil.which("chromium")
    assert chrome
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=chrome,headless=True,args=["--no-sandbox"])
        sessions=[]
        for index,doc in enumerate(documents):
            context=browser.new_context(viewport={"width":1280,"height":900},locale="it-IT",timezone_id="Europe/Rome")
            page=context.new_page()
            errors=[]
            page.on("pageerror",lambda e,errors=errors:errors.append(str(e)))
            page.add_init_script(mock)
            def isolate(route):
                if route.request.url=="https://marianna-preview.invalid/":
                    route.fulfill(status=200,content_type="text/html; charset=utf-8",body=doc)
                else:route.abort()
            page.route("**/*",isolate)
            page.goto("https://marianna-preview.invalid/")
            page.evaluate("changeTab('audit',{focus:false})")
            expect(page.locator("#auditRecent")).to_be_visible(timeout=12000)
            expect(page.locator("#portalLoadingFeedback")).to_be_hidden(timeout=12000)
            assert page.evaluate("calls.filter(x=>x==='auditMariannaTest').length")==1
            page.evaluate("changeTab('newincome',{focus:false})")
            sessions.append((context,page,errors,time.monotonic()))
        # Both sessions are independent; each matrix job runs one full interval.
        target=max(s[3] for s in sessions)+minutes*60
        time.sleep(max(0,target-time.monotonic()))
        timings=[]
        for index,(context,page,errors,started) in enumerate(sessions):
            assert time.monotonic()-started>=minutes*60
            t=time.monotonic()
            page.evaluate("changeTab('audit',{focus:false})")
            expect(page.locator("#auditRecent")).to_be_visible(timeout=12000)
            elapsed=round((time.monotonic()-t)*1000)
            calls=page.evaluate("calls.filter(x=>x==='auditMariannaTest').length")
            assert calls==(2 if index==0 else 1),(index,calls)
            if index==1:
                assert page.locator("#portalLoadingFeedback").is_hidden()
            timings.append(elapsed)
            page.locator("#auditRefresh").click()
            expect(page.locator("#portalLoadingFeedback")).to_be_hidden(timeout=12000)
            assert page.evaluate("calls.filter(x=>x==='auditMariannaTest').length")==calls+1
            assert not errors,errors
            context.close()
        browser.close()
        print(f"AUDIT {minutes} min: baseline RPC 1, hotfix RPC 0; visible baseline {timings[0]} ms, hotfix {timings[1]} ms; explicit refresh verified. Synthetic 250 ms backend; not live PROD.",flush=True)
if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("--minutes",type=int,choices=[1,5,15,30],required=True)
    run(p.parse_args().minutes)
