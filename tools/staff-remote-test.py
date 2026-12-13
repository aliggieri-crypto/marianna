"""Hosted Chromium checks for the verified staff TEST deployment only.
Public gates can run without secrets. Authenticated checks require separately
approved TEST-only access links; never print URLs, page data, exceptions or traces.
"""
import argparse
import hashlib
import os
import re
import secrets
import sys
import time
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect

FINGERPRINT = "e34d754cd34c471e53dc2afcac3fcddf706466bd3cac8489334bbae5d6123620"

def base_url():
    text = Path("backend/Prestazioni.gs").read_text()
    matches = re.findall(r"^const STAFF_URL_TEST='([^']+)';$", text, re.M)
    if len(matches) != 1:
        raise ValueError("ambiguous_test_url")
    url = matches[0]
    p = urlsplit(url)
    m = re.fullmatch(r"/macros/s/([A-Za-z0-9_-]+)/exec", p.path)
    if p.scheme != "https" or p.netloc != "script.google.com" or p.query or p.fragment or not m:
        raise ValueError("invalid_test_url")
    if hashlib.sha256(m[1].encode()).hexdigest() != FINGERPRINT:
        raise ValueError("wrong_deployment")
    return url

def ui(page, timeout=60):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        for f in page.frames:
            host = urlsplit(f.url).hostname or ""
            if host == "script.google.com" or host.endswith(".googleusercontent.com"):
                if f.locator("#gateTitle").count() == 1 and f.locator("#app").count() == 1:
                    return f
        time.sleep(0.25)
    raise RuntimeError("test_ui_not_found")

def open_ui(browser, url, viewport):
    ctx = browser.new_context(viewport=viewport, accept_downloads=False)
    page = ctx.new_page()
    start = time.monotonic()
    try:
        page.goto(url, wait_until="domcontentloaded", timeout=60000)
        return ctx, ui(page), start
    except Exception:
        ctx.close()
        raise

def gate(browser, url, expected, label, viewport):
    ctx, f, start = open_ui(browser, url, viewport)
    try:
        expect(f.locator("#gateTitle")).to_have_text(expected, timeout=60000)
        expect(f.locator("#gate")).to_be_visible()
        expect(f.locator("#app")).to_be_hidden()
        expect(f.locator("#menuToggle")).to_be_hidden()
        expect(f.locator("#notifBell")).to_be_hidden()
        # The gate alone contains generic public text; no screenshot of a live
        # authenticated portal, even if a negative test unexpectedly fails.
        out = Path("staff-gate-screenshots")
        out.mkdir(exist_ok=True)
        f.locator("#gate").screenshot(path=str(out / (label + ".png")))
        print(label + ": PASS; gate ready ms " + str(round((time.monotonic()-start)*1000)), flush=True)
    finally:
        ctx.close()

def nav(f, section):
    item = f.locator('[data-section="' + section + '"]')
    if f.locator("#menuToggle").get_attribute("aria-expanded") != "true":
        f.locator("#menuToggle").click()
    item.click()

def timed(label, fn):
    start = time.monotonic()
    fn()
    print(label + ": PASS; ms " + str(round((time.monotonic()-start)*1000)), flush=True)

def staff(browser, url, expected, label):
    ctx, f, start = open_ui(browser, url, {"width": 1366, "height": 900})
    try:
        expect(f.locator("#app")).to_be_visible(timeout=60000)
        expect(f.locator("#gate")).to_be_hidden()
        expect(f.locator("#headerName")).to_have_text(re.compile("^" + expected + r" · Area riservata$"))
        print(label + ": identity marker PASS; entry ms " + str(round((time.monotonic()-start)*1000)), flush=True)
        def summary():
            nav(f, "summary")
            expect(f.locator("#summaryData")).to_be_visible(timeout=60000)
            expect(f.locator("#summaryStatus")).to_have_text("Riepilogo aggiornato.", timeout=60000)
        def history():
            nav(f, "correzioni")
            expect(f.locator("#staffHistoryStatus")).to_have_text(re.compile(r"Storico aggiornato|Sono disponibili altre registrazioni"), timeout=60000)
        def refresh():
            f.locator("#refresh").click()
            expect(f.locator("#summaryStatus")).to_have_text("Riepilogo aggiornato.", timeout=60000)
        timed(label + " first_summary", summary)
        timed(label + " history", history)
        timed(label + " return_summary", summary)
        timed(label + " manual_refresh", refresh)
        def notices():
            f.locator("#notifBell").click()
            expect(f.locator("#notifDialog")).to_be_visible()
            expect(f.locator("#notifStatus")).to_have_text(re.compile(r"\d+ da leggere|Non ci sono notifiche"), timeout=60000)
            f.locator("#notifClose").click()
        timed(label + " notice_list_read_only", notices)
        # No submit, mark-as-read, PDF, email, screenshot, trace or session export.
    finally:
        ctx.close()

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("mode", choices=["public", "authenticated"])
    args = parser.parse_args()
    try:
        url = base_url()
        with sync_playwright() as pw:
            browser = pw.chromium.launch(headless=True)
            try:
                if args.mode == "public":
                    for label, size in [("desktop", {"width":1366,"height":900}), ("phone", {"width":390,"height":844})]:
                        gate(browser, url, "Serve il tuo collegamento personale", label + "_missing", size)
                        invalid = secrets.token_hex(32)
                        gate(browser, url + "#accesso=" + invalid, "Collegamento non valido", label + "_invalid", size)
                    print("PUBLIC GATES VERIFIED; no authenticated role exercised.", flush=True)
                else:
                    # Only dedicated links explicitly authorized for TEST use.
                    tokens = [os.environ.get("STAFF_A_TEST_TOKEN", ""), os.environ.get("STAFF_B_TEST_TOKEN", "")]
                    if any(not re.fullmatch(r"[a-f0-9]{64}", t) for t in tokens) or tokens[0] == tokens[1]:
                        print("BLOCKED: two distinct dedicated TEST tokens not configured.", flush=True)
                        return 2
                    for token, who, label in zip(tokens, ("Sara", "Sonia"), ("staff_a", "staff_b")):
                        staff(browser, url + "#accesso=" + token, who, label)
                    print("Authenticated read-only paths verified; no row-level cross-role isolation, writes or long interval benchmark exercised.", flush=True)
            finally:
                browser.close()
        return 0
    except Exception:
        # Playwright exceptions may reveal credentials or private DOM. Do not log them.
        print("FAILED: browser, gate or role assertion; private diagnostics suppressed.", flush=True)
        return 1

if __name__ == "__main__":
    sys.exit(main())
