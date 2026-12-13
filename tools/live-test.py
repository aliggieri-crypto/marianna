"""Read-only authenticated TEST UI runner. Never export browser state or page data."""
import argparse
import hashlib
import json
import os
import re
import sys
import time
from getpass import getpass
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit

ROOT = Path.home() / ".marianna-test-browser"
FINGERPRINTS = {
    "admin": "dc999d434ed622523171af8b787d8eec3f45179d1fbaf5bb1cf08c7caf8faf19",
    "personal": "3579d4702be89056975c4aae532e92f8c5f4791477ad4f6285ea964acf51a04e",
    "staff_a": "e34d754cd34c471e53dc2afcac3fcddf706466bd3cac8489334bbae5d6123620",
    "staff_b": "e34d754cd34c471e53dc2afcac3fcddf706466bd3cac8489334bbae5d6123620",
}
MARKERS = {"admin": '#shiftFindJump', "personal": '#tabAudit', "staff_a": 'body.authorized #app', "staff_b": 'body.authorized #app'}
# Admin search is inside a hidden section: use the menu button as the entry marker.
MARKERS["admin"] = '[data-tab="prestazioni"]'
ROLE_LABELS = {"admin": "Amministratori", "personal": "Marianna", "staff_a": "Collaboratrice Sara", "staff_b": "Collaboratrice Sonia"}
class CheckError(Exception):
    pass

def verified_url(role, value, fingerprints=FINGERPRINTS):
    p = urlsplit(value.strip())
    m = re.fullmatch(r"/macros/s/([A-Za-z0-9_-]+)/exec", p.path)
    if p.scheme != "https" or p.netloc != "script.google.com" or not m:
        raise CheckError("invalid_test_url")
    if hashlib.sha256(m[1].encode()).hexdigest() != fingerprints[role]:
        raise CheckError("wrong_deployment")
    if role.startswith("staff"):
        if not re.fullmatch(r"accesso=[a-f0-9]{64}", p.fragment) or p.query:
            raise CheckError("invalid_staff_link")
    elif p.fragment:
        raise CheckError("unexpected_fragment")
    return urlunsplit((p.scheme, p.netloc, p.path, "", p.fragment))

def local_dir():
    os.umask(0o077)
    ROOT.mkdir(mode=0o700, exist_ok=True)
    if ROOT.is_symlink() or ROOT.stat().st_uid != os.getuid():
        raise CheckError("unsafe_local_directory")
    ROOT.chmod(0o700)

def read_config():
    p = ROOT / "links.json"
    if not p.exists():
        return {}
    if p.is_symlink() or p.stat().st_mode & 0o077:
        raise CheckError("unsafe_local_config")
    data = json.loads(p.read_text())
    if not isinstance(data, dict) or set(data) - set(FINGERPRINTS):
        raise CheckError("invalid_local_config")
    return {role: verified_url(role, value) for role, value in data.items()}

def private_json(name, data):
    dest = ROOT / name
    temp = ROOT / (name + ".tmp")
    if dest.is_symlink() or temp.is_symlink():
        raise CheckError("unsafe_output_path")
    with temp.open("w") as f:
        os.chmod(temp, 0o600)
        json.dump(data, f, ensure_ascii=False, indent=2)
    temp.replace(dest)

def navigate_url(role, url):
    p = urlsplit(verified_url(role, url))
    # Preserve the personal access fragment; don't modify staff links.
    if role.startswith("staff"):
        return url
    return urlunsplit((p.scheme, p.netloc, p.path, "verifica=" + str(time.time_ns()), ""))

def wait_frame(page, role, timeout):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        for frame in page.frames:
            # Only inspect the Apps Script UI, not the Google login DOM.
            host = urlsplit(frame.url).hostname or ""
            if host != "script.google.com" and not host.endswith(".googleusercontent.com"):
                continue
            try:
                if frame.locator(MARKERS[role]).first.is_visible():
                    if role == "admin":
                        if not frame.get_by_text("Ambiente di prova", exact=False).first.count():
                            continue
                    elif role == "personal":
                        if not frame.locator(".simple-test").count():
                            continue
                    else:
                        who = "Sara" if role == "staff_a" else "Sonia"
                        if not re.search(r"\b" + who + r"\b", frame.locator("#headerName").inner_text(timeout=1000), re.I):
                            raise CheckError("wrong_staff_identity")
                        if not frame.get_by_text("Ambiente di prova", exact=False).first.count():
                            continue
                    return frame
            except CheckError:
                raise
            except Exception:
                pass
        time.sleep(0.25)
    raise CheckError("authenticated_test_ui_not_found")

def wait_text(frame, selector, pattern, seconds=45):
    from playwright.sync_api import expect
    expect(frame.locator(selector)).to_have_text(re.compile(pattern, re.I), timeout=seconds*1000)

def click_nav(frame, selector):
    button = frame.locator(selector)
    if not button.is_visible():
        frame.locator("#menuToggle").click()
    button.click()

def timed(report, name, action):
    start = time.monotonic()
    action()
    report["timings_ms"][name] = round((time.monotonic() - start) * 1000)
    report["checks"].append(name)

def admin_checks(f, r):
    def search():
        click_nav(f, '[data-tab="prestazioni"]')
        f.locator("#shiftSearch").wait_for(state="visible")
        wait_text(f, "#shiftFindCount", r"\d+ risultati su \d+ prestazioni")
        wait_text(f, "#status", r"\d+ prestazioni nell.archivio di prova")
    timed(r, "first_search", search)
    def adjustments():
        click_nav(f, '[data-tab="rettifiche"]')
        wait_text(f, "#shiftAdjustStatus", r"\d+ rettifiche pendenti.*\d+ concluse")
    timed(r, "adjustments", adjustments)
    timed(r, "return_search", search)
    def refresh():
        f.locator("#reload").click()
        wait_text(f, "#status", r"\d+ prestazioni nell.archivio di prova")
    timed(r, "manual_search_refresh", refresh)

def personal_checks(f, r):
    def home():
        click_nav(f, "#tabHome")
        wait_text(f, "#simpleHomeStatus", r"Dati aggiornati")
    timed(r, "home_ready", home)
    def changes():
        click_nav(f, "#tabAudit")
        wait_text(f, "#auditStatus", r"Novità mostrate:|C’è una novità|Non ci sono novità")
        f.locator("#auditRecent").wait_for(state="attached")
        if f.locator("#auditRecent .audit-entry").count() > 10:
            raise CheckError("too_many_summary_cards")
        if f.locator("#auditFullHistory").count():
            if f.locator("#auditFullHistory").get_attribute("open") is not None:
                raise CheckError("history_not_collapsed")
    timed(r, "first_changes", changes)
    if f.locator("#auditFullHistory").count():
        f.locator("#auditFullHistory summary").click()
        f.locator("#auditFullResults").wait_for(state="visible")
        f.locator("#auditFullHistory summary").click()
        f.locator("#auditFullResults").wait_for(state="hidden")
        r["checks"].append("expand_history")
    else:
        r["not_exercised"].append("expand_history_no_entries")
    timed(r, "return_home", home)
    def refresh():
        f.locator("#simpleReload").click()
        wait_text(f, "#simpleHomeStatus", r"Dati aggiornati")
    timed(r, "manual_home_refresh", refresh)
    def notifications():
        f.locator("#notifBell").click()
        f.locator("#notifDialog").wait_for(state="visible")
        wait_text(f, "#notifStatus", r"\d+ da leggere|Non ci sono notifiche")
        titles = f.locator("#notifEntries strong").all_text_contents()
        if any(re.search(r"Prestazione (rettificata|modificata|annullata)", t, re.I) for t in titles):
            raise CheckError("technical_notification_label")
        if any(re.search(r"Un lavoro è stato (aggiornato|annullato)", t, re.I) for t in titles):
            r["checks"].append("simple_correction_notification")
        else:
            r["not_exercised"].append("no_correction_notice")
        f.locator("#notifClose").click()
    timed(r, "notification_list", notifications)
    r["not_exercised"].append("notification_click_marks_read")

def staff_checks(f, r):
    def summary():
        click_nav(f, '[data-section="summary"]')
        f.locator("#summaryData").wait_for(state="visible", timeout=45000)
        wait_text(f, "#summaryStatus", r"Riepilogo aggiornato")
    timed(r, "first_summary", summary)
    def history():
        click_nav(f, '[data-section="correzioni"]')
        wait_text(f, "#staffHistoryStatus", r"Storico aggiornato|Sono disponibili altre registrazioni")
    timed(r, "history", history)
    timed(r, "return_summary", summary)
    def refresh():
        f.locator("#refresh").click()
        wait_text(f, "#summaryStatus", r"Riepilogo aggiornato")
    timed(r, "manual_summary_refresh", refresh)

def execute(mode, roles):
    from playwright.sync_api import sync_playwright
    local_dir()
    links = read_config()
    report = {"schema": 1, "mode": "authenticated_read_only_TEST", "roles": {},
              "limitations": ["no_write_tests", "no_cross_role_negative_test", "no_long_interval_benchmark",
                              "no_independent_economic_reconciliation", "no_deployment_version_api_check"]}
    with sync_playwright() as pw:
        for role in roles:
            item = {"status": "not_configured", "checks": [], "timings_ms": {}, "not_exercised": []}
            report["roles"][role] = item
            ctx = None
            try:
                if mode == "setup":
                    print("Configurazione: " + ROLE_LABELS[role], flush=True)
                    raw = getpass("Indirizzo TEST (Invio per mantenere/saltare): ")
                    if raw:
                        links[role] = verified_url(role, raw)
                    if role not in links:
                        continue
                if role not in links:
                    continue
                profile = ROOT / ("profile-" + role)
                if profile.is_symlink():
                    raise CheckError("unsafe_profile_path")
                ctx = pw.chromium.launch_persistent_context(str(profile), channel="chrome",
                    headless=False, viewport={"width": 1366, "height": 900}, accept_downloads=False)
                page = ctx.pages[0] if ctx.pages else ctx.new_page()
                start = time.monotonic()
                page.goto(navigate_url(role, links[role]), wait_until="domcontentloaded", timeout=60000)
                if mode == "setup":
                    print("Se richiesto, accedi nel browser con l'account autorizzato. Non inserire password nel terminale.", flush=True)
                frame = wait_frame(page, role, 180 if mode == "setup" else 45)
                item["timings_ms"]["entry_ready"] = round((time.monotonic()-start)*1000)
                item["checks"].append("test_ui_and_role_marker")
                if mode == "setup":
                    private_json("links.json", links)
                    item["status"] = "configured"
                else:
                    checks = admin_checks if role == "admin" else personal_checks if role == "personal" else staff_checks
                    checks(frame, item)
                    item["status"] = "pass"
            except CheckError as exc:
                item["status"] = "blocked_or_failed"
                item["reason"] = str(exc)
            except Exception:
                # Exceptions may contain URLs, tokens or page text. Never print them.
                item["status"] = "blocked_or_failed"
                item["reason"] = "browser_or_assertion_failed"
            finally:
                if ctx:
                    try:
                        ctx.close()
                    except Exception:
                        item["status"] = "blocked_or_failed"
                        item["reason"] = "browser_close_failed"
    private_json("report.json", report)
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0 if all(i["status"] in ("pass", "configured") for i in report["roles"].values()) else 1

def self_test():
    deployment = "synthetic_TEST"
    fingerprints = {r: hashlib.sha256(deployment.encode()).hexdigest() for r in FINGERPRINTS}
    base = "https://script.google.com/macros/s/" + deployment + "/exec"
    assert verified_url("admin", base + "?verifica=74", fingerprints) == base
    staff = base + "#accesso=" + "a"*64
    assert verified_url("staff_a", staff, fingerprints) == staff
    for role, url in [("admin", base.replace("https:", "http:")),
                      ("admin", base.replace("script.google.com", "example.invalid")),
                      ("admin", base.replace(deployment, "PROD")),
                      ("admin", base + "#accesso=" + "a"*64),
                      ("staff_a", base), ("staff_a", staff.replace("/exec", "/dev")),
                      ("staff_a", staff.replace("#", "?x=1#"))]:
        try:
            verified_url(role, url, fingerprints)
        except CheckError:
            pass
        else:
            raise AssertionError("invalid target accepted")
    print("URL safety self-test passed; no browser, network or authentication exercised.")

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("mode", choices=["setup", "run", "self-test"])
    parser.add_argument("--role", choices=list(FINGERPRINTS)+["all"], default="all")
    args = parser.parse_args()
    if args.mode == "self-test":
        self_test()
        return 0
    try:
        return execute(args.mode, list(FINGERPRINTS) if args.role == "all" else [args.role])
    except Exception:
        print("Esecuzione non disponibile. Controlla installazione, profili e configurazione locale; nessun dettaglio privato mostrato.", file=sys.stderr)
        return 1

if __name__ == "__main__":
    sys.exit(main())
