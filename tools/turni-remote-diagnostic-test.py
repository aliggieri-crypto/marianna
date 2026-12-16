"""Synthetic tests only, no Google access or secrets."""
import copy,json,runpy,unittest
from pathlib import Path
m=runpy.run_path(str(Path(__file__).with_name("turni-remote-diagnostic.py")))
key="a"*64;ts=123456;nonce="b"*32
class Fixture:
    def __init__(self):
        self.proof={"environment":"TEST","role":"central","flags":dict.fromkeys(m["FLAGS"],None),"off":True,"archive":{"width":22,"rows":1000,"headerVerified":True,"legacyDigest":"c"*64,"structure":dict.fromkeys(m["STRUCTURE"],0)},"maintenance":{"idle":True,"paused":False},"triggerCount":1,"runtime":None}
        self.calls=[]
        self.now=ts
    def transport(self,r):
        self.calls.append(r)
        assert r["action"]=="maintenanceNotificationsV1" and r["command"]=={"action":"diagnostic"}
        assert r["signature"]==m["mac"](key,[m["PROTOCOL"],"TEST",ts,nonce,"diagnostic","",""])
        payload=json.dumps(self.proof,separators=(",",":"))
        return {"ok":True,"protocol":m["PROTOCOL"],"environment":"TEST","nonce":nonce,"payload":payload,"signature":m["mac"](key,[m["PROTOCOL"],"TEST",nonce,ts,payload])}
    def read(self,t=None):
        return m["Diagnostic"](key,t or self.transport,clock=lambda:self.now,nonce=lambda:nonce).read()
class Tests(unittest.TestCase):
    def test_exact_signed_response(self):
        f=Fixture();p=f.read()
        self.assertEqual(p,f.proof);self.assertEqual(len(f.calls),1)
        self.assertEqual(m["readiness"](p),{"centralReady":True,"blockers":[],"executable":False,"otherRolesVerified":False})
        self.assertEqual(m["readiness"](p,require_runtime=True)["blockers"],["RUNTIME_UNVERIFIED"])
    def test_authentication_and_freshness(self):
        f=Fixture()
        with self.assertRaisesRegex(ValueError,"diagnostic_signature_invalid"):f.read(lambda r:{**f.transport(r),"signature":"d"*64})
        with self.assertRaisesRegex(ValueError,"invalid_diagnostic_response"):f.read(lambda r:{**f.transport(r),"nonce":"d"*32})
        def stale(r):
            v=f.transport(r);f.now+=120001;return v
        with self.assertRaisesRegex(ValueError,"diagnostic_response_stale"):f.read(stale)
    def test_unexpected_values_and_schema(self):
        f=Fixture();f.proof["flags"]["TURNI_ENABLED_TEST"]="private-value"
        with self.assertRaisesRegex(ValueError,"invalid_diagnostic_flags"):f.read()
        f=Fixture();f.proof["flags"]["TURNI_ENABLED_TEST"]="NOT_OFF"
        with self.assertRaisesRegex(ValueError,"inconsistent_diagnostic_flags"):f.read()
        f.proof["off"]=False;self.assertEqual(m["readiness"](f.read())["blockers"],["FLAGS_NOT_OFF"])
        f=Fixture();f.proof["archive"]["width"]=24
        with self.assertRaisesRegex(ValueError,"invalid_archive_proof"):f.read()
    def test_signed_failure_is_not_proof(self):
        f=Fixture();f.proof={"diagnosticError":"PROBE_METADATA"}
        with self.assertRaisesRegex(ValueError,"diagnostic_probe_probe_metadata"):f.read()
        f=Fixture();f.proof={"diagnosticError":"private-value"}
        with self.assertRaisesRegex(ValueError,"invalid_diagnostic_failure"):f.read()
        f=Fixture();f.proof={"diagnosticError":"PROBE_RUNTIME"}
        with self.assertRaisesRegex(ValueError,"diagnostic_signature_invalid"):f.read(lambda r:{**f.transport(r),"signature":"d"*64})
    def test_specific_service_failures_are_signed_and_never_readiness_proof(self):
        for code in ("PROBE_IDENTITY_ACCESS","PROBE_SHEETS_SERVICE","PROBE_METADATA_ACCESS","PROBE_GRID_ACCESS","PROBE_TRIGGER_ACCESS"):
            with self.subTest(code=code):
                f=Fixture();f.proof={"diagnosticError":code}
                with self.assertRaisesRegex(ValueError,"diagnostic_probe_"+code.lower()):
                    f.read()
                self.assertEqual(len(f.calls),1)
                f=Fixture();f.proof={"diagnosticError":code}
                with self.assertRaisesRegex(ValueError,"diagnostic_signature_invalid"):
                    f.read(lambda req:{**f.transport(req),"signature":"d"*64})
    def test_generic_router_rejection_is_not_authenticated_diagnostic_evidence(self):
        f=Fixture()
        with self.assertRaisesRegex(ValueError,"invalid_diagnostic_response"):
            f.read(lambda req:{"ok":False,"error":"Richiesta non autorizzata o non valida."})
    def test_no_retry(self):
        f=Fixture()
        def fail(r):f.transport(r);raise TimeoutError()
        with self.assertRaises(TimeoutError):f.read(fail)
        self.assertEqual(len(f.calls),1)
if __name__=="__main__":unittest.main()
