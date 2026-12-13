"""Configuration contract for the coordinated promotion.
No network, no property extraction, no writes. The configuration validator
accepts a private in-memory snapshot from a separately authorized provider.
Never persist or print a snapshot; only fixed check names and booleans.
"""
import hashlib
import importlib.util
import json
from pathlib import Path
import re
import subprocess
import sys

ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location("offline",ROOT/"tools/promotion-release-offline.py")
offline=importlib.util.module_from_spec(spec)
spec.loader.exec_module(offline)
spec=importlib.util.spec_from_file_location("inventory",ROOT/"tools/promotion-source-inventory.py")
inventory=importlib.util.module_from_spec(spec)
spec.loader.exec_module(inventory)

ROLES=("admin","personal","central","staff")
FLAGS=("STAFF_CENTRAL_WRITES_PROD","SHIFT_CORRECTIONS_ENABLED_PROD","SHIFT_CORRECTIONS_CENTRAL_VERIFIED_PROD")
PINNED_HISTORY=("0733a6ab6744950bc098f8dcc275f91772e4523f",inventory.PROD_REF)
SHEETS={"shifts":"Prestazioni","people":"Persone","payments":"Pagamenti",
        "details":"Dettaglio saldi","audit":"Audit","journal":"Registro correzioni prestazioni"}
SERVICES=("SpreadsheetApp","Sheets","DriveApp","DocumentApp","MailApp","GmailApp","UrlFetchApp",
          "CalendarApp","Session","ScriptApp","PropertiesService","LockService","CacheService",
          "Utilities","HtmlService","ContentService","Charts","LanguageApp","GroupsApp","ContactsApp",
          "FormApp","SlidesApp","Jdbc","XmlService","Utilities")
# This scan is deliberately conservative; it is not an OAuth-scope resolver.
SERVICE_RE=re.compile(r"\b("+"|".join(sorted(set(SERVICES)))+r")\s*\.")

def text(p,k):
    v=p.get(k,"")
    return v if isinstance(v,str) else ""

def sha(s):
    return hashlib.sha256(s.encode()).hexdigest()

def email(p,k):
    return text(p,k).strip().lower()

def valid_email(s):
    return bool(re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+",s))

def extra(p):
    return {s.strip().lower() for s in text(p,"ADMIN_EXTRA_EMAILS").split(",") if s.strip()}

def url_matches(value,role):
    m=re.fullmatch(r"https://script\.google\.com/macros/s/([A-Za-z0-9_-]+)/exec",value.strip())
    return bool(m and sha(m.group(1))==inventory.SPECS["PROD"][role][2])

def key_ok(s):
    return len(s)>=64 and s==s.strip()

def inspect_configuration(properties,stage="initial"):
    """Read-only pure validator. initial: flags closed, new staff pair may be absent.
    staged: flags still closed, new staff pair must be configured and equal.
    Returns only check IDs and bools; no values, URLs, hashes or identities.
    """
    if stage not in ("initial","staged") or set(properties)!=set(ROLES):
        raise ValueError("configuration_input_invalid")
    if not all(isinstance(properties[r],dict) for r in ROLES):
        raise ValueError("configuration_input_invalid")
    a,p,c,s=(properties[r] for r in ROLES)
    archive=text(c,"PROD_ARCHIVE_ID")
    admin_owner=email(a,"ADMIN_EMAIL")
    portal=email(p,"PORTAL_USER_EMAIL")
    admin_key=text(a,"ADMIN_BRIDGE_SECRET")
    bridge_key=text(c,"BRIDGE_SECRET")
    staff_key=text(s,"STAFF_CENTRAL_SECRET_PROD")
    central_staff_key=text(c,"STAFF_CENTRAL_SECRET_PROD")
    staff_url=text(s,"STAFF_CENTRAL_URL_PROD")
    new_config_absent=not (staff_key or central_staff_key or staff_url)
    new_config_valid=(key_ok(staff_key) and staff_key==central_staff_key
                      and staff_key!=bridge_key and staff_key!=text(s,"BRIDGE_SECRET")
                      and url_matches(staff_url,"central"))
    digest_a=text(s,"STAFF_LINK_SARA")
    digest_b=text(s,"STAFF_LINK_SONIA")
    # These are observed pre-existing values: no rotation or activation here.
    out={
        "all_roles_prod":all(text(properties[r],"ENVIRONMENT")=="PROD" for r in ROLES),
        "archive_matches_bound_parent":bool(archive and sha(archive)==inventory.STAFF_PROD_PARENT),
        "archive_ids_agree":bool(archive and archive==text(c,"SPREADSHEET_ID")==text(s,"SPREADSHEET_ID")==text(s,"PROD_ARCHIVE_ID")),
        "admin_owner_consistent":valid_email(admin_owner) and admin_owner==email(c,"ADMIN_EMAIL"),
        "admin_allowlist_consistent":extra(a)==extra(c) and all(valid_email(x) for x in extra(a)),
        "portal_identity_consistent":valid_email(portal) and portal==email(c,"PORTAL_USER_EMAIL"),
        "bridge_urls_pinned":url_matches(text(a,"ADMIN_BRIDGE_URL"),"central") and url_matches(text(p,"BRIDGE_URL"),"central"),
        "bridge_keys_consistent":key_ok(bridge_key) and admin_key==bridge_key==text(p,"BRIDGE_SECRET"),
        "staff_url_pinned":url_matches(text(s,"STAFF_URL"),"staff"),
        "staff_links_distinct":len(text(s,"STAFF_LINK_SALT"))>=32 and bool(re.fullmatch(r"[a-f0-9]{64}",digest_a)) and bool(re.fullmatch(r"[a-f0-9]{64}",digest_b)) and digest_a!=digest_b,
        "new_write_flags_closed":all(properties[r].get(k) in (None,"false") for r in ("central","staff") for k in FLAGS),
        "no_uncertain_correction":all(not properties[r].get("SHIFT_CORRECTIONS_UNCERTAIN_PROD") for r in ("central","staff")),
        "new_staff_pair_consistent":new_config_valid or (stage=="initial" and new_config_absent),
    }
    return out

def schema_from_candidate():
    # Extract the literal header arrays from the pinned candidate source only.
    path=ROOT/"promotion-candidate/central/ArchivioCorrezioniPrestazioniTest.gs"
    raw=path.read_text(encoding="utf-8").split("function leggiRegistroPrestazioniTest_",1)[0]
    found={}
    for key,name in SHEETS.items():
        m=re.search(r"\b"+key+r"\s*:\s*(\[[^\]]*\])",raw)
        if not m:raise ValueError("schema_literal_missing")
        # Header literals are simple single-quoted strings. Reject other syntax.
        literal=m.group(1)
        if not re.fullmatch(r"\[\s*'[^']*'(?:\s*,\s*'[^']*')*\s*\]",literal):
            raise ValueError("schema_literal_invalid")
        found[name]=re.findall(r"'([^']*)'",literal)
    return found

def inspect_headers(headers,stage="initial"):
    if stage not in ("initial","staged"):raise ValueError("configuration_input_invalid")
    expected=schema_from_candidate()
    return {name:(name in headers and headers[name]==wanted) or
            (name=="Registro correzioni prestazioni" and stage=="initial" and name not in headers)
            for name,wanted in expected.items()}

def services(source):
    return set(SERVICE_RE.findall(source))

def git(*args):
    return subprocess.check_output(["git",*args],cwd=ROOT)

def historical_sources():
    out={}
    for ref in PINNED_HISTORY:
        for path in git("ls-tree","-r","--name-only",ref,"--","backend").decode().splitlines():
            if not re.fullmatch(r"backend/[A-Za-z0-9_.-]+\.(gs|html|json)",path):continue
            raw=git("show",ref+":"+path).decode("utf-8")
            out[sha(offline.norm(raw))]=raw
    # Exact historical blob already identified and verified in run 49115868170.
    raw=git("cat-file","blob","acafa80bf85f402720f904ced32db6a5e9745d77").decode("utf-8")
    out[sha(offline.norm(raw))]=raw
    return out

def compare_service_references(plan):
    sources,_=offline.inspect_plan(plan)
    historical=historical_sources()
    results={}
    for role in ROLES:
        old=set()
        new=set()
        unmatched=0
        count=0
        for op in plan["projects"][role]["operations"]:
            if op["type"]!="SERVER_JS":continue
            k=(op["name"],op["type"])
            if op["action"]!="add_if_absent":
                digest=op["baselineSha256"]
                prior=historical.get(digest)
                if prior is None and op.get("referencePath"):
                    candidate=(ROOT/op["referencePath"]).read_text(encoding="utf-8")
                    if sha(offline.norm(candidate))==digest:prior=candidate
                if prior is None:
                    # An unchanged candidate may itself match the live fingerprint.
                    candidate=sources.get((role,k))
                    if candidate is not None and sha(offline.norm(candidate))==digest:prior=candidate
                if prior is None:unmatched+=1
                else:
                    count+=1
                    old|=services(prior)
            if op["action"]=="preserve_exact":
                if prior is not None:new|=services(prior)
            else:new|=services(sources[(role,k)])
        results[role]={"matched_baseline_server_units":count,"unmatched_baseline_server_units":unmatched,
                       "candidate_services":sorted(new),"new_service_references":sorted(new-old)}
    return results

if __name__=="__main__":
    if sys.argv[1:]!=["--static"]:sys.exit(2)
    try:
        plan=json.loads((ROOT/"promotion-release-plan.json").read_text())
        result=compare_service_references(plan)
        for role,info in result.items():
            print("SERVICE_SCAN",role,json.dumps(info,sort_keys=True),flush=True)
        print("SCHEMA",json.dumps({k:len(v) for k,v in schema_from_candidate().items()},ensure_ascii=False),flush=True)
        print("STATIC ONLY: no private property snapshot, no Google authorization proof, no live writes.",flush=True)
    except Exception as exc:
        print("Static verification blocked:",type(exc).__name__,flush=True)
        sys.exit(1)
