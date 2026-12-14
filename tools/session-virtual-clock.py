"""Synthetic Chromium regression on the actual DEV browser session rules.

Virtual time exercises deterministic client-side behavior only. No private
sessions, TEST network calls, real server expiries or performance claims.
"""
from datetime import datetime
from pathlib import Path
import os
import time
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
MINS = (1, 5, 15, 30)


def slice_between(source, start, end):
    a = source.find(start)
    assert a >= 0, f"missing source anchor {start!r}"
    b = source.find(end, a + len(start))
    assert b > a, f"missing end anchor {end!r}"
    return source[a:b]


def assert_js(page, expression, expected=True):
    observed = page.evaluate(expression)
    assert observed == expected, f"{expression}: expected {expected!r}, got {observed!r}"


def install(page, source, prefix=""):
    page.evaluate("code => { (0, eval)(code); }", prefix + source)


def clock_page(browser):
    context = browser.new_context(timezone_id="Europe/Rome", locale="it-IT")
    page = context.new_page()
    page.goto("about:blank")
    page.clock.install(time=datetime.fromisoformat("2026-12-12T10:00:00+01:00"))
    page.evaluate("""() => {
      window.monteToday = () => new Intl.DateTimeFormat('sv-SE', {timeZone:'Europe/Rome'}).format(new Date());
      window.__fields = new Map();
      window.$ = id => {
        if (!window.__fields.has(id)) window.__fields.set(id, {
          value: id === '#start' ? '2026-12-01' : '2026-12-31',
          hidden:false, disabled:false, replaceChildren(){}, textContent:''
        });
        return window.__fields.get(id);
      };
      window.saldoPreview = null;
      window.saldoSequence = 0;
      window.saldoWriting = false;
      window.statusSaldo = () => {};
      window.movInvalidate = () => {};
    }""")
    return context, page


def advance_check(page, expression):
    previous = 0
    for minutes in MINS:
        page.clock.fast_forward((minutes - previous) * 60000)
        assert_js(page, expression)
        previous = minutes
    assert_js(page, "Math.round((Date.now() - new Date('2026-12-12T09:00:00.000Z').getTime())/60000)", 30)


def admin(browser):
    src = (ROOT / 'backend/Admin.html').read_text(encoding='utf-8')
    excerpt = slice_between(src, 'const adminSessionReads_=new Map();', 'function adminEconomicNavigate_(')
    context, page = clock_page(browser)
    try:
        install(page, excerpt, 'let scrittureVisteEconomicheAdmin_=0;\n')
        page.evaluate("""() => {
          window.__ticket = adminReadStart_('prestazioni',adminReadKey_(['a']));
        }""")
        assert_js(page, "adminCanReuse_('prestazioni',adminReadKey_(['a']))")
        assert_js(page, "adminReadFinish_('prestazioni',window.__ticket,true)")
        advance_check(page, "adminCanReuse_('prestazioni',adminReadKey_(['a']))")
        assert_js(page, "adminCanReuse_('prestazioni',adminReadKey_(['b']))", False)
        page.evaluate("adminInvalidateSession_()")
        assert_js(page, "adminCanReuse_('prestazioni',adminReadKey_(['a']))", False)
        page.evaluate("window.__ticket=adminReadStart_('prestazioni',adminReadKey_(['a']))")
        assert_js(page, "adminReadFinish_('prestazioni',window.__ticket,false)", False)
        assert_js(page, "adminCanReuse_('prestazioni',adminReadKey_(['a']))", False)
        page.evaluate("window.__ticket=adminReadStart_('prestazioni',adminReadKey_(['a']));adminReadFinish_('prestazioni',window.__ticket,true)")
        page.clock.fast_forward(24 * 3600000)
        assert_js(page, "adminCanReuse_('prestazioni',adminReadKey_(['a']))", False)
        print('admin: virtual 1/5/15/30 min, pending, filters, failure, write, next day PASS', flush=True)
    finally:
        context.close()


def personal(browser):
    src = (ROOT / 'backend/PonteMarianna.html').read_text(encoding='utf-8')
    excerpt = slice_between(src, 'let mariannaReadEpoch=0', '/** Finestra interna')
    context, page = clock_page(browser)
    try:
        install(page, excerpt + "\nwindow.__mEpoch=()=>mariannaReadEpoch;")
        page.evaluate("mariannaRemember_('home',mariannaReadKey_('home'),window.__mEpoch())")
        page.evaluate("mariannaRemember_('budget',mariannaReadKey_('budget'),window.__mEpoch())")
        advance_check(page, "mariannaCanReuse_('home') && mariannaCanReuse_('budget')")
        page.evaluate("window.__fields.get('#start').value='2026-11-01'")
        assert_js(page, "mariannaCanReuse_('budget')", False)
        assert_js(page, "mariannaCanReuse_('home')")
        page.evaluate("mariannaInvalidateReads_()")
        assert_js(page, "mariannaCanReuse_('home')", False)
        page.evaluate("mariannaRemember_('home',mariannaReadKey_('home'),window.__mEpoch())")
        page.clock.fast_forward(24 * 3600000)
        assert_js(page, "mariannaCanReuse_('home')", False)
        print('personal: virtual 1/5/15/30 min, period, write invalidation, next day PASS', flush=True)
    finally:
        context.close()


def staff(browser):
    src = (ROOT / 'backend/AreaPersonale.html').read_text(encoding='utf-8')
    excerpt = slice_between(src, 'function reuseSectionRead_(', '\nconst euro=')
    context, page = clock_page(browser)
    try:
        install(page, "var token='a',person='Sara';\n" + excerpt)
        page.evaluate("window.__read={token:'a',person:'Sara',from:'2026-12-01',to:'2026-12-31',pending:true}")
        advance_check(page, "reuseSectionRead_(window.__read,'2026-12-01','2026-12-31')")
        page.evaluate("window.__read.pending=false")
        assert_js(page, "reuseSectionRead_(window.__read,'2026-12-01','2026-12-31')")
        assert_js(page, "reuseSectionRead_(window.__read,'2026-11-01','2026-12-31')", False)
        page.evaluate("token='b'")
        assert_js(page, "reuseSectionRead_(window.__read,'2026-12-01','2026-12-31')", False)
        page.evaluate("token='a';person='Sonia'")
        assert_js(page, "reuseSectionRead_(window.__read,'2026-12-01','2026-12-31')", False)
        print('staff: virtual 1/5/15/30 min, pending, identity and period isolation PASS', flush=True)
    finally:
        context.close()


def pressure(browser):
    src = (ROOT / 'backend/PonteMarianna.html').read_text(encoding='utf-8')
    excerpt = slice_between(src, "var pressReadDay='", 'function pressEl(')
    now = slice_between(src, 'function pressNow(){', 'function pressUuid(')
    context, page = clock_page(browser)
    try:
        install(page, excerpt + now)
        assert_js(page, 'pressCanReuse_()', False)
        page.evaluate('pressReadDay=pressNow().date;pressReadPending=true')
        advance_check(page, 'pressCanReuse_()')
        page.evaluate('pressReadPending=false;pressReadReady=true')
        assert_js(page, 'pressCanReuse_()')
        page.clock.fast_forward(24 * 3600000)
        assert_js(page, 'pressCanReuse_()', False)
        page.evaluate('pressReadDay=pressNow().date;pressReadReady=false;pressReadPending=false')
        assert_js(page, 'pressCanReuse_()', False)
        print('pressure: virtual 1/5/15/30 min, pending, ready, next day PASS', flush=True)
    finally:
        context.close()


def real_timer_smoke(browser):
    # A short, separate real-time smoke; not a latency or authenticated service benchmark.
    context = browser.new_context()
    try:
        page = context.new_page()
        page.goto('about:blank')
        start = time.monotonic()
        assert_js(page, 'new Promise(resolve=>setTimeout(()=>resolve(true),25))')
        assert time.monotonic() - start >= 0.015, 'real clock did not advance'
        print('real-time browser timer smoke PASS', flush=True)
    finally:
        context.close()


def main():
    start = time.monotonic()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, executable_path=os.environ.get("CHROMIUM_EXECUTABLE"))
        try:
            admin(browser)
            personal(browser)
            staff(browser)
            pressure(browser)
            real_timer_smoke(browser)
        finally:
            browser.close()
    print(f'VIRTUAL_CLOCK_SUCCESS: 5 scenarios, real elapsed {time.monotonic()-start:.3f}s (not application latency)', flush=True)


if __name__ == '__main__':
    main()
