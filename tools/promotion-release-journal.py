"""Private, append-only release checkpoints. No Apps Script or deployment access.
Transport is injected; live use is restricted to the approved journal document.
Never print source, identifiers, private records, credential values or API bodies.
"""
import base64
import hashlib
import json
import os
import re
import subprocess
import tempfile
import time
import urllib.parse
import urllib.request
import urllib.error

ROLES=("central","admin","personal","staff")
FIELDS={"backup","release","phase","project","deployment","metadata"}
PHASES={"baseline","backup_attempt","backup_verified","editor_attempt","version_attempt",
        "stage_restore_attempt","staged","publish_editor_attempt","pointer_attempt",
        "published_verified","recovery_pointer_attempt","recovery_editor_attempt","recovered_verified"}
TITLE="Marianna – registro privato di preparazione rilascio 2026-12-13"
PREFIX="MARIANNA_CHECKPOINT_V1 "

def require(ok,reason):
    if not ok: raise ValueError(reason)

def canonical(obj):
    return json.dumps(obj,sort_keys=True,separators=(",",":"),ensure_ascii=True)

def sha(s):
    return hashlib.sha256(s.encode("utf-8")).hexdigest()

def validate(journal):
    require(type(journal) is dict and set(journal)==set(ROLES),"invalid_roles")
    for row in journal.values():
        require(type(row) is dict and set(row)==FIELDS,"invalid_fields")
        require(row["phase"] in PHASES,"invalid_phase")
        for key in ("backup","release"):
            require(row[key] is None or (type(row[key]) is int and 0<row[key]<10000000),"invalid_version")
        for key in ("project","deployment","metadata"):
            require(type(row[key]) is str and re.fullmatch(r"[a-f0-9]{64}",row[key]),"invalid_fingerprint")
        require(row["release"] is None or (row["backup"] is not None and row["backup"]<row["release"]),"invalid_version_order")

class Journal:
    def __init__(self,doc_id,run_key,candidate,request,*,mode):
        require(isinstance(doc_id,str) and re.fullmatch(r"[A-Za-z0-9_-]+",doc_id),"invalid_document")
        require(isinstance(run_key,str) and re.fullmatch(r"[0-9]+-[0-9]+",run_key),"invalid_run")
        require(isinstance(candidate,str) and re.fullmatch(r"[a-f0-9]{40}",candidate),"invalid_candidate")
        require(mode in ("STAGE","PUBLISH","RECOVERY","PROBE_SYNTHETIC"),"invalid_mode")
        self.doc_id=doc_id
        self.run_key=run_key
        self.candidate=candidate
        self.mode=mode
        self.request=request
        self.seq=0
        self.previous="0"*64
        self.failed=False

    def observe(self):
        doc=self.request("GET",None)
        require(doc.get("documentId")==self.doc_id and doc.get("title")==TITLE,"wrong_journal")
        require(isinstance(doc.get("revisionId"),str) and bool(doc["revisionId"]),"missing_revision")
        body=doc["body"]["content"]
        text="".join(el.get("textRun",{}).get("content","")
                     for item in body for el in item.get("paragraph",{}).get("elements",[]))
        require("BLOCCATO PRIMA DELLE SCRITTURE" in text,"missing_baseline")
        require(type(body[-1]["endIndex"]) is int and body[-1]["endIndex"]>1,"invalid_body")
        return doc["revisionId"],body[-1]["endIndex"]-1,text

    def chain(self,text):
        previous="0"*64
        seq=0
        for line in text.splitlines():
            if not line.startswith(PREFIX): continue
            try:
                entry=json.loads(line[len(PREFIX):])
            except Exception:
                raise ValueError("malformed_checkpoint") from None
            if entry.get("run")!=self.run_key: continue
            require(set(entry)=={"run","candidate","mode","seq","previous","journal","digest"},"invalid_checkpoint_fields")
            payload={k:v for k,v in entry.items() if k!="digest"}
            require(entry["candidate"]==self.candidate and entry["mode"]==self.mode and
                    type(entry["seq"]) is int and entry["seq"]==seq+1 and entry["previous"]==previous and
                    entry["digest"]==sha(canonical(payload)),"checkpoint_chain_mismatch")
            validate(entry["journal"])
            seq+=1
            previous=entry["digest"]
        return seq,previous

    def __call__(self,journal):
        require(not self.failed,"journal_requires_reconciliation")
        # No retry after any ambiguous failure. A new run cannot resume automatically.
        try:
            validate(journal)
            revision,end,text=self.observe()
            require(self.chain(text)==(self.seq,self.previous),"unexpected_checkpoint_history")
            entry={"run":self.run_key,"candidate":self.candidate,"mode":self.mode,
                   "seq":self.seq+1,"previous":self.previous,"journal":journal}
            entry["digest"]=sha(canonical(entry))
            marker=PREFIX+canonical(entry)
            self.request("POST",{"writeControl":{"requiredRevisionId":revision},
                         "requests":[{"insertText":{"location":{"index":end},"text":"\n"+marker+"\n"}}]})
            _,_,after=self.observe()
            require(after.splitlines().count(marker)==1 and
                    self.chain(after)==(self.seq+1,entry["digest"]),"checkpoint_readback_failed")
            self.seq+=1
            self.previous=entry["digest"]
            return True
        except Exception:
            self.failed=True
            raise

def live_journal(candidate,*,mode):
    """Use only the dedicated Docs service identity. Never access Drive or Apps Script."""
    require(os.environ.get("GITHUB_REF")=="refs/heads/prod","wrong_branch")
    cfg=json.loads(os.environ["JOURNAL_CREDENTIALS"])
    doc_id=os.environ["JOURNAL_DOC_ID"].strip()
    require(cfg.get("type")=="service_account" and
            cfg.get("client_email")=="marianna-release@marianna-automazione-dev.iam.gserviceaccount.com" and
            cfg.get("token_uri")=="https://oauth2.googleapis.com/token","invalid_service_identity")
    def b64(b):
        return base64.urlsafe_b64encode(b).rstrip(b"=")
    def http(url,method,body=None,token=None,form=False):
        headers={"Content-Type":"application/x-www-form-urlencoded" if form else "application/json"}
        if token: headers["Authorization"]="Bearer "+token
        # Only idempotent reads are retried. Never repeat a journal append.
        for delay in ((1.2,4,10,20) if method=="GET" else (0,)):
            if delay: time.sleep(delay)
            try:
                with urllib.request.urlopen(urllib.request.Request(url,method=method,headers=headers,data=body),timeout=25) as res:
                    return json.load(res)
            except (urllib.error.URLError,TimeoutError) as exc:
                if method!="GET" or delay==20 or (isinstance(exc,urllib.error.HTTPError) and exc.code not in (429,500,502,503,504)):
                    raise

    now=int(time.time())
    claims={"iss":cfg["client_email"],"scope":"https://www.googleapis.com/auth/documents",
            "aud":"https://oauth2.googleapis.com/token","iat":now,"exp":now+600}
    signed=b".".join(b64(canonical(x).encode()) for x in ({"alg":"RS256","typ":"JWT"},claims))
    with tempfile.NamedTemporaryFile(mode="w",encoding="utf-8") as key:
        key.write(cfg["private_key"]);key.flush()
        signature=subprocess.run(["openssl","dgst","-sha256","-sign",key.name],input=signed,
                                 stdout=subprocess.PIPE,stderr=subprocess.PIPE,check=True).stdout
    assertion=(signed+b"."+b64(signature)).decode("ascii")
    response=http("https://oauth2.googleapis.com/token","POST",
        urllib.parse.urlencode({"grant_type":"urn:ietf:params:oauth:grant-type:jwt-bearer","assertion":assertion}).encode(),form=True)
    require(response.get("token_type","").lower()=="bearer","invalid_token")
    token=response["access_token"]
    base="https://docs.googleapis.com/v1/documents/"+urllib.parse.quote(doc_id,safe="")
    def request(method,body):
        require(method in ("GET","POST"),"invalid_method")
        return http(base if method=="GET" else base+":batchUpdate",method,
                    None if body is None else canonical(body).encode(),token)
    return Journal(doc_id,os.environ["GITHUB_RUN_ID"]+"-"+os.environ["GITHUB_RUN_ATTEMPT"],
                   candidate,request,mode=mode)
