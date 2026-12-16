"""Synthetic central-only release and no-replay tests; no Google access."""
import copy,runpy,unittest
from pathlib import Path
from types import SimpleNamespace
m=runpy.run_path(str(Path(__file__).with_name("turni-remote-release.py")))
class Fixture:
    def __init__(self):
        self.now=100000
        self.events=[]
        self.entries=[]
        self.commit="a"*40
        self.request="b"*32
        self.initial={}
        for r,v in m["BASE"].items():
            web={("appsscript","JSON"):'{"webapp":{}}',("Codice","SERVER_JS"):"// "+r}
            head=copy.deepcopy(web)
            if r=="central":
                web[("ControlloManutenzioneTest","SERVER_JS")]="// existing signed status"
                head=copy.deepcopy(web)
                head[("appsscript","JSON")]='{"executionApi":{"access":"MYSELF"}}'
                head[("PrivateOne","SERVER_JS")]="// preserve"
                head[("PrivateTwo","SERVER_JS")]="// preserve"
            self.initial[r]=SimpleNamespace(project_fingerprint=m["hashtext"](r+"p"),deployment_fingerprint=m["hashtext"](r+"d"),deployment_metadata={"config":{"role":r},"entryPoints":[]},version=v,published=web,editor=head)
        self.states=copy.deepcopy(self.initial)
        c=self.initial["central"]
        self.backups={r:s.editor for r,s in self.initial.items()}
        self.native={(r,s.version):copy.deepcopy(s.published) for r,s in self.initial.items()}
        self.native.update({(r,m["BACKUPS"][r]):copy.deepcopy(self.backups[r]) for r in m["ROLES"]})
        self.listing=[{"version":59,"description":"baseline"},{"version":60,"description":"backup"}]
        additions={("ControlloManutenzioneTest","SERVER_JS"):"// signed diagnostic",("TurniStageRemoteDiagnosticTest","SERVER_JS"):"// read only"}
        self.candidate={**c.published,**additions};self.head_candidate={**c.editor,**additions}
        self.plan=m["prepare"](self.initial,self.backups,self.listing,self.candidate,self.head_candidate,self.commit)
        self.approved={"environment":"TEST","operation":"CENTRAL_REMOTE_DIAGNOSTIC_ONLY","commit":self.commit,"fingerprint":self.plan["fingerprint"],"request":self.request,"issued":self.now-1,"expires":self.now+100000}
        self.paused=False
    def approval(self):return copy.deepcopy(self.approved)
    def read(self):return copy.deepcopy(self.entries)
    def append(self,expected,entry):
        assert self.entries==expected
        self.entries.append(copy.deepcopy(entry));return True
    def observe(self,r):return copy.deepcopy(self.states[r])
    def read_version(self,r,v):return copy.deepcopy(self.native[(r,v)])
    def versions(self):return copy.deepcopy(self.listing)
    def status(self):
        return {"state":"PAUSED" if self.paused else "RUNNING_IDLE","quiescent":self.paused,"active":None,"request":self.request if self.paused else None,"expires":self.approved["expires"] if self.paused else None,"expired":False}
    def event(self,name,phase):
        assert self.entries[-1]["phase"]==phase
        self.events.append(name)
    def pause(self,r,expires):
        self.event("pause","pause_intent");assert r==self.request;self.paused=True
    def resume(self,r):
        self.event("resume","resume_intent");assert r==self.request;self.paused=False
    def put_editor(self,source):
        phase="editor_intent" if source==self.candidate else "restore_intent"
        self.event("editor" if phase=="editor_intent" else "restore",phase)
        assert self.paused
        self.states["central"].editor=copy.deepcopy(source)
    def create_version(self,marker):
        self.event("version","version_intent");assert self.paused
        self.native[("central",61)]=copy.deepcopy(self.states["central"].editor)
        self.listing.append({"version":61,"description":marker});return 61
    def publish(self,v):
        self.event("publish","pointer_intent");assert self.paused
        s=self.states["central"];assert s.editor==self.backups["central"]
        s.version=v;s.published=copy.deepcopy(self.native[("central",v)])
    def diagnostic(self,v):
        self.event("diagnostic","pointer_verified");assert self.paused and v==61
        return {"environment":"TEST","role":"central","off":True,"archive":{"width":22,"headerVerified":True},"maintenance":{"idle":True,"paused":True},"triggerCount":1,"runtime":None}
    def run(self,recovery_check=lambda p,a:True):
        return m["execute"](self,self.initial,self.backups,self.candidate,self.head_candidate,self.plan,self.approval,self,self,self.diagnostic,recovery_check=recovery_check,clock=lambda:self.now,sleep=lambda _:None)
class Tests(unittest.TestCase):
    def test_recovery_readiness_blocks_before_maintenance(self):
        for check in (None,lambda p,a:False,lambda p,a:{"verified":True}):
            f=Fixture()
            with self.assertRaisesRegex(ValueError,"recovery_preflight_"):f.run(check)
            self.assertEqual(f.events,[])
            self.assertEqual(f.entries,[])
    def test_recovery_readiness_expired_after_check(self):
        f=Fixture()
        def verify(p,a):
            self.assertEqual(p,f.plan);self.assertEqual(a,f.approved)
            self.assertEqual(f.events,[]);self.assertEqual(f.entries,[])
            f.now=a["expires"]
            return True
        with self.assertRaisesRegex(ValueError,"clearance_expired"):f.run(verify)
        self.assertEqual(f.events,[])
        self.assertEqual(f.entries,[])
    def test_recovery_check_unavailable(self):
        f=Fixture()
        def unavailable(p,a):raise TimeoutError()
        with self.assertRaises(TimeoutError):f.run(unavailable)
        self.assertEqual(f.events,[])
        self.assertEqual(f.entries,[])
    def test_release_preserves_head_and_other_roles(self):
        f=Fixture();r=f.run()
        self.assertEqual(r,{"version":61,"status":"CENTRAL_DIAGNOSTIC_VERIFIED","turniAllowed":False,"otherRolesRuntimeVerified":False})
        self.assertEqual(f.events,["pause","editor","version","restore","publish","diagnostic","resume"])
        self.assertEqual([x["phase"] for x in f.entries],list(m["PHASES"]))
        self.assertFalse(f.paused)
        self.assertEqual(f.states["central"].editor,f.initial["central"].editor)
        for role in m["ROLES"][1:]:self.assertEqual(f.states[role],f.initial[role])
    def test_wrong_or_expired_clearance_never_mutates(self):
        for changed in ({"environment":"PROD"},{"fingerprint":"f"*64},{"expires":1},{"operation":"TEMPORARY_OWNER_DIAGNOSTIC"}):
            f=Fixture();f.approved.update(changed)
            with self.assertRaises(ValueError):f.run()
            self.assertEqual(f.events,[])
    def test_lost_version_response_stops_without_replay(self):
        f=Fixture();original=f.create_version
        def lose(marker):original(marker);raise TimeoutError()
        f.create_version=lose
        with self.assertRaises(TimeoutError):f.run()
        self.assertEqual(f.events,["pause","editor","version"]);self.assertTrue(f.paused)
        self.assertEqual(f.entries[-1]["phase"],"version_intent")
        with self.assertRaises(ValueError):f.run()
        self.assertEqual(f.events,["pause","editor","version"])
    def test_delayed_version_listing_no_replay(self):
        f=Fixture();listing=f.versions;baseline=listing();seen=[]
        def delayed():
            if "version" in f.events and f.entries[-1]["phase"]=="version_intent":
                seen.append(1)
                if len(seen)<=2:return copy.deepcopy(baseline)
            return listing()
        f.versions=delayed
        self.assertEqual(f.run()["version"],61)
        self.assertEqual(len(seen),3)
        self.assertEqual(f.events.count("version"),1)
    def test_version_listing_timeout_is_bounded(self):
        f=Fixture();listing=f.versions;baseline=listing();seen=[]
        def stale():
            if "version" in f.events:
                seen.append(1);return copy.deepcopy(baseline)
            return listing()
        f.versions=stale
        with self.assertRaisesRegex(ValueError,"candidate_version_visibility_timeout"):f.run()
        self.assertEqual(len(seen),5)
        self.assertEqual(f.events,["pause","editor","version"])
        self.assertEqual(f.entries[-1]["phase"],"version_intent")
    def test_version_listing_unexpected_drift_is_not_retried(self):
        f=Fixture();listing=f.versions;seen=[]
        def drift():
            rows=listing()
            if "version" in f.events:
                seen.append(1);rows.append({"version":62,"description":"unexpected"})
            return rows
        f.versions=drift
        with self.assertRaisesRegex(ValueError,"version_inventory_changed"):f.run()
        self.assertEqual(len(seen),1)
        self.assertEqual(f.events,["pause","editor","version"])
    def test_version_visibility_does_not_override_source_verification(self):
        f=Fixture();original=f.create_version
        def drift(marker):
            v=original(marker)
            f.native[("central",v)][("Codice","SERVER_JS")]="changed"
            return v
        f.create_version=drift
        with self.assertRaisesRegex(ValueError,"candidate_source_drift"):f.run()
        self.assertEqual(f.events,["pause","editor","version"])
    def test_version_visibility_stops_on_expired_clearance(self):
        f=Fixture();listing=f.versions;baseline=listing()
        def stale():
            if "version" in f.events:
                f.now=f.approved["expires"]
                return copy.deepcopy(baseline)
            return listing()
        f.versions=stale
        with self.assertRaisesRegex(ValueError,"clearance_expired"):f.run()
        self.assertEqual(f.events,["pause","editor","version"])
    def test_private_delta_and_scope_cannot_change(self):
        f=Fixture()
        f.head_candidate[("PrivateOne","SERVER_JS")]="changed"
        with self.assertRaises(ValueError):f.run()
        self.assertEqual(f.events,[])
    def test_other_role_drift_and_lost_quiescence_block(self):
        f=Fixture();f.states["staff"].editor[("Codice","SERVER_JS")]="changed"
        with self.assertRaisesRegex(ValueError,"other_role_drift"):f.run()
        self.assertEqual(f.events,[])
        f=Fixture();orig=f.status
        def drift():
            s=orig()
            if "editor" in f.events:s["quiescent"]=False
            return s
        f.status=drift
        with self.assertRaisesRegex(ValueError,"maintenance_not_quiescent"):f.run()
        self.assertEqual(f.events,["pause","editor"])
    def test_failed_runtime_does_not_resume_or_rollback_blindly(self):
        f=Fixture();orig=f.diagnostic
        f.diagnostic=lambda v:{**orig(v),"off":False}
        with self.assertRaisesRegex(ValueError,"diagnostic_not_ready"):f.run()
        self.assertTrue(f.paused);self.assertEqual(f.events,["pause","editor","version","restore","publish","diagnostic"])
        self.assertEqual(f.entries[-1]["phase"],"pointer_verified")
        self.assertEqual(f.states["central"].editor,f.initial["central"].editor)
if __name__=="__main__":unittest.main()
