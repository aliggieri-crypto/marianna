"""Dedicated TEST release journal, using a caller-supplied document transport.
No network entrypoint, credentials or production journal reuse.
One approved release per document; uncertain append is never retried.
"""
import copy
import hashlib
import json
import re

TITLE="Marianna - registro tecnico rilascio TEST"
HEADER="MARIANNA TEST RELEASE JOURNAL V1"
PREFIX="MARIANNA_TEST_CHECKPOINT_V1 "
ROLES={"central","admin","personal","staff"}
PHASES=("pause_attempt","paused_verified","publication_attempt","release_checkpoint",
        "publication_verified","resume_attempt","resumed_verified")
ROW_PHASES={"published_verified","backup_verified","editor_attempt","version_attempt","staged","pointer_attempt"}

def require(ok,code):
    if not ok: raise ValueError(code)

def canonical(value):
    return json.dumps(value,sort_keys=True,separators=(",",":"),ensure_ascii=True)

def digest(value):
    return hashlib.sha256(canonical(value).encode()).hexdigest()

def hexstr(value,n):
    return type(value) is str and re.fullmatch("[a-f0-9]{"+str(n)+"}",value) is not None

def validate(entry,request):
    require(type(entry) is dict and set(entry)=={"request","expires","sequence","phase","journal"},"invalid_entry")
    require(entry["request"]==request and hexstr(request,32),"wrong_request")
    require(type(entry["expires"]) is int and entry["expires"]>0 and type(entry["sequence"]) is int and entry["sequence"]>0,"invalid_sequence_or_expiry")
    require(entry["phase"] in PHASES,"invalid_phase")
    rows=entry["journal"]
    require(type(rows) is dict and set(rows)==ROLES,"invalid_roles")
    for row in rows.values():
        require(type(row) is dict and set(row)=={"backup","release","phase","project","deployment","metadata"},"invalid_row")
        require(row["phase"] in ROW_PHASES,"invalid_row_phase")
        require(all(hexstr(row[k],64) for k in ("project","deployment","metadata")),"invalid_fingerprint")
        require(all(row[k] is None or type(row[k]) is int and 0<row[k]<10000000 for k in ("backup","release")),"invalid_version")
        require(row["release"] is None or row["backup"] is None or row["backup"]<row["release"],"invalid_version_order")
    for key in ("project","deployment"):
        require(len({r[key] for r in rows.values()})==4,"duplicate_target")

def transition(previous,entry):
    if previous is None:
        require(entry["sequence"]==1 and entry["phase"]=="pause_attempt","invalid_first_checkpoint")
        return
    require(entry["sequence"]==previous["sequence"]+1 and entry["expires"]==previous["expires"],"checkpoint_sequence_changed")
    a,b=previous["phase"],entry["phase"]
    require((a=="release_checkpoint" and b=="release_checkpoint") or PHASES.index(b)==PHASES.index(a)+1,"invalid_transition")
    for role,old in previous["journal"].items():
        require(all(old[k]==entry["journal"][role][k] for k in ("project","deployment","metadata")),"target_changed")
    if b=="publication_verified":
        require(all(r["phase"]=="published_verified" for r in entry["journal"].values()),"publication_incomplete")

class TestJournal:
    def __init__(self,document_id,request,candidate,transport):
        require(type(document_id) is str and bool(re.fullmatch(r"[A-Za-z0-9_-]+",document_id)),"invalid_document")
        require(hexstr(request,32) and hexstr(candidate,40) and callable(transport),"invalid_binding")
        self.document_id,self.request,self.candidate,self.transport=document_id,request,candidate,transport
        self.failed=False

    def observe(self):
        doc=self.transport("GET",None)
        require(doc.get("documentId")==self.document_id and doc.get("title")==TITLE,"wrong_test_journal")
        revision=doc.get("revisionId")
        require(type(revision) is str and bool(revision),"missing_revision")
        body=doc["body"]["content"]
        require(type(body) is list and bool(body),"invalid_body")
        text="".join(e.get("textRun",{}).get("content","") for p in body for e in p.get("paragraph",{}).get("elements",[]))
        lines=[l for l in text.splitlines() if l.strip()]
        require(bool(lines) and lines[0]==HEADER,"missing_test_header")
        previous=None
        last="0"*64
        for line in lines[1:]:
            require(line.startswith(PREFIX),"unexpected_journal_text")
            record=json.loads(line[len(PREFIX):])
            require(type(record) is dict and set(record)=={"candidate","previous","entry","digest"},"invalid_record")
            require(record["candidate"]==self.candidate and record["previous"]==last,"journal_binding_changed")
            require(record["digest"]==digest({k:v for k,v in record.items() if k!="digest"}),"journal_chain_mismatch")
            entry=record["entry"]
            validate(entry,self.request)
            transition(previous,entry)
            previous,last=entry,record["digest"]
        end=body[-1]["endIndex"]
        require(type(end) is int and end>1,"invalid_end_index")
        return revision,end-1,text,previous,last

    def read(self):
        return copy.deepcopy(self.observe()[3])

    def append(self,entry):
        require(not self.failed,"journal_requires_reconciliation")
        try:
            validate(entry,self.request)
            revision,end,text,previous,last=self.observe()
            transition(previous,entry)
            record={"candidate":self.candidate,"previous":last,"entry":copy.deepcopy(entry)}
            record["digest"]=digest(record)
            line=PREFIX+canonical(record)
            self.transport("POST",{"writeControl":{"requiredRevisionId":revision},
                "requests":[{"insertText":{"location":{"index":end},"text":"\n"+line+"\n"}}]})
            _,_,after,confirmed,tail=self.observe()
            require(confirmed==entry and tail==record["digest"] and after.splitlines().count(line)==1,"checkpoint_readback_failed")
            return True
        except Exception:
            self.failed=True
            raise
