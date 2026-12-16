"""Synthetic tests of pointer-only release and recovery."""
import copy,runpy,unittest
from pathlib import Path
here=Path(__file__).parent
m=runpy.run_path(str(here/"turni-remote-pointer.py"))
F=runpy.run_path(str(here/"turni-remote-release-test.py"))["Fixture"]

class Fixture(F):
    def __init__(self):
        super().__init__()
        self.listing.append({"version":61,"description":m["MARKER"]})
        self.native[("central",61)]=copy.deepcopy(self.candidate)
        prior=m["r"]["prepare"](self.initial,self.backups,self.listing[:-1],self.candidate,self.head_candidate,m["old"]["PLAN_COMMIT"])
        # Test fixture only. Production pin stays immutable.
        m["old"]["FINGERPRINT"]=prior["fingerprint"]
        self.plan=m["prepare"](self.initial,self.backups,self.listing,self.candidate,self.head_candidate,self.native[("central",61)],self.commit)
        self.approved.update(operation=m["OP"],fingerprint=self.plan["fingerprint"])
    def pause(self,request,expires):
        super().pause(request,expires)
        return self.status()
    def point(self,source,dest):
        assert self.paused
        s=self.states["central"];assert s.version==source and s.editor==self.backups["central"]
        self.event("point_"+str(dest),"pointer_intent" if dest==61 else "rollback_intent")
        s.version=dest;s.published=copy.deepcopy(self.native[("central",dest)])
    def diagnostic(self,v):
        self.event("diagnostic","pointer_verified")
        return {"environment":"TEST","role":"central","off":True,"archive":{"width":22,"headerVerified":True},"maintenance":{"idle":True,"paused":True},"triggerCount":1,"runtime":None}
    def run(self,recovery_check=lambda p,a:True):
        return m["execute"](self,self.plan,self.initial,self.backups,self.candidate,self.head_candidate,self.approval,self,self,self.diagnostic,recovery_check=recovery_check,clock=lambda:self.now,sleep=lambda _:None)
    def recovery(self):
        self.entries=[]
        return m["recover"](self,self.plan,self.initial,self.backups,self.candidate,self.request,self.approved["expires"],self,self,permit=lambda:True)
    def put_editor(self,*a):raise AssertionError("editor mutation forbidden")
    def create_version(self,*a):raise AssertionError("native version creation forbidden")

class Tests(unittest.TestCase):
    def test_recovery_preflight_is_mandatory_before_pause(self):
        for check in (None,lambda p,a:False,lambda p,a:{"verified":True}):
            f=Fixture()
            with self.assertRaisesRegex(ValueError,"recovery_preflight_"):f.run(check)
            self.assertEqual(f.events,[])
            self.assertEqual(f.entries,[])
    def test_recovery_preflight_binding_and_expiry(self):
        f=Fixture()
        def verify(p,a):
            self.assertEqual(p,f.plan);self.assertEqual(a,f.approved)
            self.assertEqual(f.events,[]);self.assertEqual(f.entries,[])
            f.now=a["expires"]
            return True
        with self.assertRaisesRegex(ValueError,"pointer_clearance_expired"):f.run(verify)
        self.assertEqual(f.events,[])
        self.assertEqual(f.entries,[])
    def test_recovery_preflight_failure_stops_without_pause(self):
        f=Fixture()
        def unavailable(p,a):raise TimeoutError()
        with self.assertRaises(TimeoutError):f.run(unavailable)
        self.assertEqual(f.events,[])
        self.assertEqual(f.entries,[])
    def test_only_pointer_changes(self):
        f=Fixture();out=f.run()
        self.assertEqual(out["version"],61)
        self.assertFalse(out["turniAllowed"])
        self.assertEqual(f.events,["pause","point_61","diagnostic","resume"])
        self.assertEqual([x["phase"] for x in f.entries],list(m["PHASES"]))
        self.assertEqual(f.states["central"].editor,f.initial["central"].editor)
        for role in m["ROLES"][1:]:self.assertEqual(f.states[role],f.initial[role])
    def test_drift_blocks_before_pause(self):
        for kind in ("head","native","other","inventory"):
            f=Fixture()
            if kind=="head":f.states["central"].editor[("Codice","SERVER_JS")]="drift"
            elif kind=="native":f.native[("central",61)][("Codice","SERVER_JS")]="drift"
            elif kind=="other":f.states["staff"].editor[("Codice","SERVER_JS")]="drift"
            else:f.listing.append({"version":62,"description":"unexpected"})
            with self.assertRaises(ValueError):f.run()
            self.assertEqual(f.events,[])
    def test_delayed_forward_readback_does_not_repeat_write(self):
        f=Fixture();observe=f.observe;seen=[]
        def delayed(role):
            if role=="central" and "point_61" in f.events and f.entries[-1]["phase"]=="pointer_intent":
                seen.append(1)
                if len(seen)==1:return copy.deepcopy(f.initial["central"])
                if len(seen)==2:raise ValueError("deployment_read_disagreement")
            return observe(role)
        f.observe=delayed
        self.assertEqual(f.run()["version"],61)
        self.assertEqual(len(seen),4)
        self.assertEqual(f.events.count("point_61"),1)
    def test_forward_readback_stops_on_drift(self):
        f=Fixture();observe=f.observe
        def drift(role):
            s=observe(role)
            if role=="central" and "point_61" in f.events:s.editor[("Codice","SERVER_JS")]="drift"
            return s
        f.observe=drift
        with self.assertRaisesRegex(ValueError,"unexpected_forward_readback"):f.run()
        self.assertEqual(f.events,["pause","point_61"])
        self.assertEqual(f.entries[-1]["phase"],"pointer_intent")
    def test_forward_readback_is_bounded(self):
        f=Fixture();observe=f.observe;seen=[]
        def stale(role):
            if role=="central" and "point_61" in f.events:
                seen.append(1);return copy.deepcopy(f.initial["central"])
            return observe(role)
        f.observe=stale
        with self.assertRaisesRegex(ValueError,"forward_readback_not_converged"):f.run()
        self.assertEqual(len(seen),5)
        self.assertEqual(f.events,["pause","point_61"])
    def test_forward_readback_stops_if_authorization_expires(self):
        f=Fixture();observe=f.observe
        def stale(role):
            if role=="central" and "point_61" in f.events:
                f.now=f.approved["expires"]
                return copy.deepcopy(f.initial["central"])
            return observe(role)
        f.observe=stale
        with self.assertRaisesRegex(ValueError,"pointer_clearance_expired"):f.run()
        self.assertEqual(f.events,["pause","point_61"])
    def test_forward_readback_rejects_reversion(self):
        f=Fixture();observe=f.observe;seen=[]
        def revert(role):
            if role=="central" and "point_61" in f.events:
                seen.append(1)
                if len(seen)==2:return copy.deepcopy(f.initial["central"])
            return observe(role)
        f.observe=revert
        with self.assertRaisesRegex(ValueError,"unexpected_forward_readback"):f.run()
        self.assertEqual(f.events,["pause","point_61"])
    def test_wrong_approval(self):
        for x in ({"environment":"PROD"},{"expires":1},{"request":"b"*33},{"operation":"old_release"}):
            f=Fixture();f.approved.update(x)
            with self.assertRaises(ValueError):f.run()
            self.assertEqual(f.events,[])
    def test_lost_pointer_response_no_replay(self):
        f=Fixture();orig=f.point
        def lose(a,b):orig(a,b);raise TimeoutError()
        f.point=lose
        with self.assertRaises(TimeoutError):f.run()
        self.assertEqual(f.events,["pause","point_61"])
        self.assertEqual(f.entries[-1]["phase"],"pointer_intent")
        with self.assertRaises(ValueError):f.run()
        self.assertEqual(f.events,["pause","point_61"])
        f.point=orig
        self.assertEqual(f.recovery()["version"],59)
        self.assertEqual(f.events,["pause","point_61","point_59","resume"])
    def test_failed_runtime_recover_exact_pointer(self):
        f=Fixture();orig=f.diagnostic
        f.diagnostic=lambda v:{**orig(v),"off":False}
        with self.assertRaisesRegex(ValueError,"diagnostic_not_ready"):f.run()
        self.assertTrue(f.paused)
        self.assertEqual(f.entries[-1]["phase"],"pointer_verified")
        self.assertEqual(f.recovery()["version"],59)
        self.assertFalse(f.paused)
        self.assertEqual(f.states["central"],f.initial["central"])
    def test_recover_baseline_without_pointer_write(self):
        f=Fixture();f.paused=True
        self.assertEqual(f.recovery()["version"],59)
        self.assertEqual(f.events,["resume"])
    def classify(self,f,phases):
        entries=[{"sequence":i,"phase":phase,"request":f.request,"fingerprint":f.plan["fingerprint"]} for i,phase in enumerate(phases,1)]
        before=copy.deepcopy(f.events)
        status=f.status()
        if not f.paused:status["expires"]=None
        out=m["classify_recovery_observation"](f.plan,f.initial,f.backups,f.candidate,f.observe("central"),status,f.request,f.approved["expires"],entries)
        self.assertEqual(f.events,before)
        self.assertIs(out["executionAllowed"],False)
        self.assertIs(out["replayAllowed"],False)
        return out["observation"]
    def test_classify_recovery_already_running_without_replay(self):
        f=Fixture()
        self.assertEqual(self.classify(f,[]),"BASELINE_RUNNING_UNRECORDED")
        self.assertEqual(self.classify(f,["baseline_verified","resume_intent"]),"BASELINE_RUNNING_RESUME_UNCONFIRMED")
        self.assertEqual(self.classify(f,["baseline_verified","resume_intent","resume_verified"]),"BASELINE_RUNNING_RECORDED")
    def test_classify_pending_resume(self):
        f=Fixture();f.paused=True
        self.assertEqual(self.classify(f,["baseline_verified","resume_intent"]),"RESUME_INTENT_PENDING")
        self.assertEqual(self.classify(f,["baseline_verified","resume_intent","resume_verified"]),"STATUS_JOURNAL_CONFLICT")
    def test_classify_rollback_lost_response(self):
        f=Fixture();f.paused=True
        self.assertEqual(self.classify(f,["rollback_intent"]),"ROLLBACK_OBSERVED_UNCONFIRMED")
        f.states["central"].version=61;f.states["central"].published=copy.deepcopy(f.candidate)
        self.assertEqual(self.classify(f,["rollback_intent"]),"ROLLBACK_INTENT_PENDING")
        self.assertEqual(self.classify(f,["rollback_intent","rollback_verified"]),"STATUS_JOURNAL_CONFLICT")
    def test_classify_rejects_bad_journal_or_head(self):
        f=Fixture();f.paused=True
        self.assertEqual(self.classify(f,["resume_intent"]),"INVALID_JOURNAL")
        f.states["central"].editor[("Codice","SERVER_JS")]="drift"
        self.assertEqual(self.classify(f,[]),"SOURCE_OR_POINTER_DRIFT")
    def test_classify_wrong_pause_does_not_infer_safety(self):
        f=Fixture();f.paused=True;status=f.status();status["request"]="c"*32
        f.status=lambda:status
        self.assertEqual(self.classify(f,[]),"STATUS_UNCERTAIN")
    def test_no_recovery_when_unknown_state(self):
        f=Fixture();f.paused=True;f.states["central"].editor[("Codice","SERVER_JS")]="changed"
        with self.assertRaises(ValueError):f.recovery()
        self.assertEqual(f.events,[])
if __name__=="__main__":unittest.main()
