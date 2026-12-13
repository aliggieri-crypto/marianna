"""Hosted browser against isolated synthetic data, not a deployed Apps Script portal."""
import json
import subprocess
import urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

def main():
    proc=subprocess.Popen(["node","tools/promotion-candidate-browser-server.cjs"],stdout=subprocess.PIPE,text=True)
    try:
        port=int(proc.stdout.readline().strip())
        base=f"http://127.0.0.1:{port}"
        with urllib.request.urlopen(base+"/fixture",timeout=10) as r:
            fixture=json.load(r)
        out=Path("candidate-staff-screenshots");out.mkdir(exist_ok=True)
        with sync_playwright() as pw:
            browser=pw.chromium.launch()
            try:
                for i,who in enumerate(("Sara","Sonia")):
                    for label,viewport in [("desktop",{"width":1366,"height":900}),("phone",{"width":390,"height":844})]:
                        ctx=browser.new_context(viewport=viewport, locale="it-IT", timezone_id="Europe/Rome")
                        try:
                            ctx.route("**/*",lambda route:route.continue_() if route.request.url.startswith(base+"/") else route.abort())
                            p=ctx.new_page()
                            p.goto(base+"/#accesso="+fixture["tokens"][i])
                            expect(p.locator("#headerName")).to_have_text(who+" · Area riservata")
                            expect(p.locator("#app")).to_be_visible()
                            expect(p.locator("#gate")).to_be_hidden()
                            def nav(name):
                                if p.locator("#menuToggle").get_attribute("aria-expanded")!="true":
                                    p.locator("#menuToggle").click()
                                p.locator('[data-section="'+name+'"]').click()
                            nav("summary")
                            expect(p.locator("#summaryStatus")).to_have_text("Riepilogo aggiornato.")
                            expect(p.locator("#count")).to_have_text("1")
                            expect(p.locator("#due")).to_have_text("10,00 €" if i==0 else "24,00 €")
                            expect(p.locator("#portalLoadingFeedback")).to_be_hidden(timeout=15000)
                            p.screenshot(path=str(out/f"role-{i}-{label}-summary.png"))
                            nav("shifts")
                            expect(p.locator("#rows")).to_contain_text("09:00" if i==0 else "14:00")
                            expect(p.locator("#rows")).not_to_contain_text("14:00" if i==0 else "09:00")
                            p.locator("#rows").get_by_role("button",name="Segnala errore").click()
                            expect(p.locator("#staffReportForm")).to_be_visible()
                            expect(p.locator("#portalLoadingFeedback")).to_be_hidden(timeout=15000)
                            p.screenshot(path=str(out/f"role-{i}-{label}-own-shift.png"))
                            print(f"role-{i} {label}: identity, summary, own shift and report preparation PASS",flush=True)
                        finally:
                            ctx.close()
            finally:
                browser.close()
    finally:
        proc.terminate();proc.wait(timeout=10)
if __name__=="__main__":
    try:
        main()
    except Exception:
        print("Isolated browser check failed; inspect synthetic test selectors or fixtures.")
        raise
