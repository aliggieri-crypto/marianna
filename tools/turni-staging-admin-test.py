import copy
import json
from pathlib import Path
import runpy
import unittest
A=runpy.run_path(str(Path(__file__).with_name("turni-staging-admin-live.py")))
F=runpy.run_path(str(Path(__file__).with_name("turni-staging-binding-test.py")))
class Tests(unittest.TestCase):
    def test_owner_attestation_scope_and_expiry(self):
        rr,n,j,d,ctl,ev=F["fixture"]("admin")
        v={"environment":"TEST","stageRole":"admin","commit":n.plan["commit"],"request":n.plan["request"],"issued":900,"expires":2000,"exclusiveUse":True,"recovery":"owner_available_native_admin82_and_resume",**ev}
        self.assertEqual(A["owner_review"](v,n.plan["commit"],1000),ev)
        for key,value in (("exclusiveUse",False),("stageRole","staff"),("recovery","unknown"),("expires",999)):
            t={**v,key:value}
            with self.assertRaises(ValueError):A["owner_review"](t,n.plan["commit"],1000)
        t=copy.deepcopy(v);t["configuration"]["staff"][A["FLAGS"][0]]="true"
        with self.assertRaises(ValueError):A["owner_review"](t,n.plan["commit"],1000)
    def test_private_record_immutable_in_journal(self):
        rr,n,j,d,ctl,ev=F["fixture"]("admin")
        prefix=["OWNER_REVIEW {}","EXECUTION {}"]
        d.lines="\n".join(prefix)+"\n"+d.lines
        J=F["B"]["Journal"]
        k=J("synthetic_doc","t.stage","Staging turni TEST synthetic","synthetic",d.http,n.plan,j.approved,"1",clock=lambda:1000,owner_prefix=prefix)
        self.assertTrue(k.fresh())
        d.lines=d.lines.replace("OWNER_REVIEW {}","OWNER_REVIEW {\"changed\":true}")
        with self.assertRaises(ValueError):k.read()
    def test_writer_exact_three_actions_and_no_replay(self):
        rr,n,j,d,ctl,ev=F["fixture"]("admin")
        calls=[]
        w=A["AdminWriter"]("base","token",n.plan,n.candidates["admin"],n.backups["admin"],lambda *args:calls.append(args) or {})
        with self.assertRaises(ValueError):w("PUT","base/deployments/x","token",{})
        for method,url,body in w.steps:w(method,url,"token",body)
        self.assertEqual(len(calls),3)
        with self.assertRaises(ValueError):w(*w.steps[0][:2],"token",w.steps[0][2])
    def test_lost_response_latches_writer(self):
        rr,n,j,d,ctl,ev=F["fixture"]("admin")
        def fail(*args):raise OSError("uncertain")
        w=A["AdminWriter"]("base","token",n.plan,n.candidates["admin"],n.backups["admin"],fail)
        m,u,b=w.steps[0]
        with self.assertRaises(OSError):w(m,u,"token",b)
        with self.assertRaises(ValueError):w(m,u,"token",b)
        m,u,b=w.steps[1]
        with self.assertRaises(ValueError):w(m,u,"token",b)
    def test_pacing_deadline_and_one_attempt(self):
        ticks=[0];calls=[]
        def sleep(s):ticks[0]+=s
        def send(*args):calls.append(ticks[0]);return {}
        p=A["Paced"](deadline=100000,clock=lambda:ticks[0],sleep=sleep,wall=lambda:int(ticks[0]*1000),send=send)
        for _ in range(3):p("GET","https://script.googleapis.com/v1/projects/x","token",None)
        self.assertEqual(calls,[0,1.5,3])
        ticks[0]=71
        with self.assertRaises(ValueError):p("GET","https://script.googleapis.com/v1/projects/x","token",None)
        self.assertEqual(len(calls),3)
    def test_docs_transport_only_exact_append(self):
        calls=[]
        d=A["docs_route"]("base","url","tab","token",lambda *a:calls.append(a) or {})
        body={"writeControl":{"requiredRevisionId":"r"},"requests":[{"insertText":{"endOfSegmentLocation":{"tabId":"tab"},"text":"\nEVENT {}\n"}}]}
        d("POST","base:batchUpdate","token",body)
        for bad in ({"writeControl":{},"requests":body["requests"]},{**body,"requests":[{"insertText":{"endOfSegmentLocation":{"tabId":"other"},"text":"\nEVENT {}\n"}}]},{**body,"requests":[{"insertText":{"endOfSegmentLocation":{"tabId":"tab"},"text":"\nCLEARANCE {}\n"}}]}):
            with self.assertRaises(ValueError):d("POST","base:batchUpdate","token",bad)
        self.assertEqual(len(calls),1)
if __name__=="__main__":unittest.main()
