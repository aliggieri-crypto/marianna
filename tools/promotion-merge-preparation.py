"""Offline provisional promotion merge. No Google API, no secrets, no deployment.
Only public Git blobs are inspected; unmatched live PROD files remain blocked."""
import hashlib
import pathlib
import subprocess
import tempfile
import re
import collections

DEV="e029e326cabf073aef7b922f4e4760fc2197a744"
PROD="b20f5ee447fc21236138cba4ac36cb1fd31f874b"
BASE="a05fa5d38a84ba46d2de18ec57e69571527732e8"
# Published PROD normalized source fingerprints from successful inventory 49114940430.
# Exact role/file mapping, not assumed Git HEAD. Unknown server file deliberately retained.
ROWS=[
 ("admin","Admin.html","Admin.html","2f09a327f6c5baf157ed9618acb7183c2a26b2b12077a78753e31302963b0f2b"),
 ("admin","AdminTest.gs","AdminTest.gs","3b6c289df1d35c4005b3163718f004a6444242bb7547f256c98da4dc04b1e991"),
 ("admin","PonteAdminClientTest.gs","PonteAdminClientTest.gs","d5be029b4d9a66056a9ba86fe05d7384ab80f7a4f0a5084afb282e6478675db3"),
 ("admin","unmapped_9",None,"a67233e02a884b95a2cdf42764247adff7fe6ae4c7cd7b742f9353dfe7b383b5"),
 ("personal","PonteIdentitaMariannaTest.gs","PonteIdentitaMariannaTest.gs","0ebeaf7b2ae6ba9434ea86d4214b08050572584097cc1cd16c43e5c4edec3d8b"),
 ("personal","PonteMarianna.html","PonteMarianna.html","567ea72ebad3a66669538fa3169aa54df52a86e7733b2e312637580ed4e7626c"),
 ("central","ArchivioAdminMultiTest.gs","ArchivioAdminMultiTest.gs","3710303cc7dbea9bfbf541c1102ab7b9ce3d8422e447a6aa03b19e61ac71f7aa"),
 ("central","ArchivioCorrezioniTest.gs","ArchivioCorrezioniTest.gs","69a1b3baa34bd57d37f0f35c641d02ce195d448e5eb138417af5fac5c6c99273"),
 ("central","BudgetMensilePonteTest.gs","BudgetMensilePonteTest.gs","715e7e7eef60aba2dc08d1fab46b4eca96a1153663fdda36dbb3640c723824d7"),
 ("central","PonteArchivioPrivatoTest.gs","PonteArchivioPrivatoTest.gs","81239bccbbafc846c599e08951870e8c8f9132cebe2153be1e5baebad3ba62e6"),
 ("central","NotificheComuniTest.gs","NotificheComuniTest.gs","463db702ab9330ec6de108771da9a164793a6aaadd61460223b9634efa5b02b4"),
 ("central","NotifichePonteTest.gs","NotifichePonteTest.gs","da3935f011c0921902b8ecf42ab0d43280339c070786cffa0781376b97d4f5b6"),
 ("central","PagamentiCentraliPonteTest.gs","PagamentiCentraliPonteTest.gs","81270e85c79c709048797d64da582bc75256d0a82cec07298bf0a414ae941df7"),
 ("central","PressionePonteTest.gs","PressionePonteTest.gs","d001b7b5bca5973e7be0ae406307ef3b2d530623f5769a3873590752419c75cb"),
 ("central","RegistrazionePrestazioniPonteTest.gs","RegistrazionePrestazioniPonteTest.gs","3d185ba33128d126e18cf0f11111889606ebf544279909ca5897d1f6fd3050bf"),
 ("central","ReportPrestazioniPonteTest.gs","ReportPrestazioniPonteTest.gs","9663b34ee48f735304a949f1e40ac1ad833815be5bd5746b26fa053e94ceac7d"),
 ("staff","AreaPersonale.html","AreaPersonale.html","85be756b159061fe51ae6fa0bba6d0e8252667fb5f047008612f3106169a3ba3"),
 ("staff","Prestazioni.gs","Prestazioni.gs","2d47f380ab81d6bfca46a5c986b3704598be25f4b910b2fa9bdf9922abed8fdc"),
 ("staff","NotificheComuniTest.gs","NotificheAssistentiTest.gs","463db702ab9330ec6de108771da9a164793a6aaadd61460223b9634efa5b02b4"),
 ("staff","ReportPrestazioniPonteTest.gs",None,"9663b34ee48f735304a949f1e40ac1ad833815be5bd5746b26fa053e94ceac7d"),
]
# Existing unchanged production files omitted from this change set; preserve all manifests.
ADDITIONS={"admin":["AnteprimaAssistentiTest.html","AnteprimaMariannaTest.html","AnteprimaPortaliTest.gs"],
 "central":["CorrezioniPrestazioniTest.gs","FlussoCorrezioniPrestazioniTest.gs","ArchivioCorrezioniPrestazioniTest.gs","RettificheSaldateTest.gs"]}

def git(*args):
    return subprocess.check_output(["git",*args])
def norm(s): return s.replace("\r\n","\n").rstrip("\n")
def digest(s): return hashlib.sha256(norm(s).encode()).hexdigest()
def at(ref,name):
    if not name or name=="unmapped_9": return None
    r=subprocess.run(["git","show",ref+":backend/"+name],capture_output=True)
    return r.stdout.decode("utf-8") if r.returncode==0 else None

def history():
    wanted={x[3] for x in ROWS}
    found={}
    # Inspect only objects from the two pinned Git histories, not external sources.
    for line in git("rev-list","--objects",DEV,PROD,"--","backend").decode().splitlines():
        bits=line.split(" ",1)
        if len(bits)!=2 or not re.fullmatch(r"backend/[A-Za-z0-9_.-]+\.(gs|html|json)",bits[1]):continue
        sha,path=bits
        try:s=git("cat-file","blob",sha).decode("utf-8")
        except (UnicodeDecodeError,subprocess.CalledProcessError):continue
        h=digest(s)
        if h in wanted:found.setdefault(h,(s,sha,path))
    return found

def merge(old,ancestor,new,folder):
    if norm(old)==norm(new):return old,"UNCHANGED"
    if ancestor is None:return None,"NO_COMMON_FILE"
    p=[folder/x for x in ("prod","base","dev")]
    for f,s in zip(p,(old,ancestor,new)):f.write_text(s)
    r=subprocess.run(["git","merge-file","--diff3","-p",*map(str,p)],capture_output=True)
    if r.returncode!=0:return None,"MERGE_CONFLICT"
    return r.stdout.decode(),"PROVISIONAL_MERGE"

def syntax(source,name,folder):
    scripts=[source] if name.endswith(".gs") else re.findall(r"<script(?:\s[^>]*)?>([\s\S]*?)</script>",source,re.I)
    for s in scripts:
        file=folder/"check.js";file.write_text(s)
        if subprocess.run(["node","--check",str(file)],capture_output=True).returncode:return False
    return True

def main():
    if git("merge-base",DEV,PROD).decode().strip()!=BASE:raise SystemExit("Unexpected common ancestor")
    found=history()
    counts=collections.Counter()
    with tempfile.TemporaryDirectory() as d:
        folder=pathlib.Path(d)
        # Local merge tests: preserve disjoint changes and refuse overlapping edits.
        a="a\nb\nc\n";m,state=merge("A\nb\nc\n",a,"a\nb\nC\n",folder)
        assert state=="PROVISIONAL_MERGE" and m=="A\nb\nC\n"
        m,state=merge("A\nb\nc\n",a,"X\nb\nc\n",folder)
        assert m is None and state=="MERGE_CONFLICT"
        for role,name,target,h in ROWS:
            p=at(PROD,name)
            if p is not None and digest(p)==h:
                source=p;where="PROD_TIP"
            elif h in found:
                source,blob,path=found[h];where="HISTORY "+blob+" "+path
            else:
                print("BASELINE",role,name,"UNRESOLVED",flush=True)
                counts["UNRESOLVED"]+=1;continue
            print("BASELINE",role,name,where,flush=True)
            if target is None:
                counts["PRESERVE"]+=1
                print("CANDIDATE",role,name,"PRESERVE_REVIEW_DEPENDENCIES",flush=True);continue
            new=at(DEV,target)
            if new is None:raise ValueError("Pinned TEST source absent")
            m,state=merge(source,at(BASE,name),new,folder)
            if m is not None:
                if not syntax(m,target,folder):state="SYNTAX_BLOCKED"
                else:
                    # Provisional digest only. No artifact or publishable bundle.
                    print("CANDIDATE",role,name,state,"sha256",digest(m),"SEMANTIC_REVIEW_REQUIRED",flush=True)
            if m is None or state=="SYNTAX_BLOCKED":print("CANDIDATE",role,name,state,flush=True)
            counts[state]+=1
        for role,files in ADDITIONS.items():
            for name in files:
                s=at(DEV,name)
                if s is None:raise ValueError("Missing new module")
                status="ADDITION_REVIEW" if syntax(s,name,folder) else "SYNTAX_BLOCKED"
                print("CANDIDATE",role,name,status,"sha256",digest(s),flush=True)
                counts[status]+=1
    print("SUMMARY",dict(sorted(counts.items())),flush=True)
    print("PREPARATION ONLY: no complete release candidate, semantic review, manifest/configuration, integration and migration remain required.",flush=True)
if __name__=="__main__":main()
