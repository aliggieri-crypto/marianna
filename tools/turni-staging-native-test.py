import copy
import hashlib
import json
from pathlib import Path
import runpy
import unittest
from types import SimpleNamespace

N=runpy.run_path(str(Path(__file__).with_name("turni-staging-native.py")))
roles=N["ROLES"];base=N["BASE"];backups=N["BACKUPS"];digest=N["source_digest"]
H=lambda s:hashlib.sha256(s.encode()).hexdigest()
class Reader:
    environment="TEST"
    def __init__(self):
        self.ids={r:"synthetic_"+r for r in roles}
        self.sources={r:{("appsscript","JSON"):"{}",("Codice","SERVER_JS"):"original "+r} for r in roles}
        self.candidates={r:{**self.sources[r],("Codice","SERVER_JS"):"candidate "+r} for r in roles}
        self.snapshots={r:SimpleNamespace(project_fingerprint=H(r),deployment_fingerprint=H(r+"web"),deployment_metadata={"config":r},version=base[r],published=copy.deepcopy(self.sources[r]),editor=copy.deepcopy(self.sources[r])) for r in roles}
        self.versions={r:{v:("native "+str(v),copy.deepcopy(self.sources[r])) for v in range(1,max(base[r],backups[r])+1)} for r in roles}
        self.calls=[]
        self.observations=0
        self.version_reads=[]
        self.pinned_reads=[]
    def observe_pinned(self,r,v,files):
        self.pinned_reads.append((r,v))
        if self.snapshots[r].version==v:
            assert self.snapshots[r].published==files
        return self.observe(r)
    def observe(self,r):
        self.observations+=1
        return copy.deepcopy(self.snapshots[r])
    def read_version(self,r,v):
        self.version_reads.append((r,v))
        return copy.deepcopy(self.versions[r][v][1])
    def _base(self,r):return "https://script.googleapis.com/v1/projects/"+self.ids[r]
    def _get(self,r,kind,suffix):
        assert kind=="project" and suffix.startswith("/versions")
        items=list(self.versions[r].items());offset=0 if "?" not in suffix else int(suffix.split("=")[1])
        result={"versions":[{"scriptId":self.ids[r],"versionNumber":v,"description":x[0]} for v,x in items[offset:25+offset]]}
        if offset+25<len(items):result["nextPageToken"]=str(offset+25)
        return result
    def http(self,method,url,token,body):
        r=next(r for r in roles if url.startswith(self._base(r)+"/"))
        self.calls.append((r,method,url.split("/")[-1]))
        if method=="PUT":
            self.snapshots[r].editor={(f["name"],f["type"]):f["source"] for f in body["files"]}
        elif method=="POST":
            self.versions[r][max(self.versions[r])+1]=(body["description"],copy.deepcopy(self.snapshots[r].editor))
        else:raise AssertionError(method)
class Journal:
    def __init__(self):self.entries=[]
    def read(self):return copy.deepcopy(self.entries)
    def append(self,expected,entry):
        if self.entries!=expected:return False
        self.entries.append(copy.deepcopy(entry));return True
def fixture(stage_role=None):
    r=Reader();initial={x:r.observe(x) for x in roles};inventories={x:N["inventory"](r,x) for x in roles}
    p={"environment":"TEST","operation":"TURNI_DISABLED_STAGE","commit":"a"*40,"request":"b"*32,"archive":H("archive"),"legacyDigest":H("legacy"),"expires":2000,
       "snapshots":{x:{**N["row"](initial[x]),"latestVersion":max(inventories[x]),"headBackup":backups[x]} for x in roles},
       "targets":{x:{"web":digest(r.candidates[x]),"units":["Codice|SERVER_JS"]} for x in roles},
       "steps":[{"role":x,"operation":op} for x in roles for op in ("STAGE_WEB_IN_EDITOR","CREATE_NATIVE_VERSION","RESTORE_ORIGINAL_HEAD","VERIFY_STAGED_ROLE")],
       "executable":False,"releaseAllowed":False,"writerAllowed":False,"requiresSeparateAuthorization":True}
    if stage_role is not None:
        p["stageRole"]=stage_role
        p["steps"]=[s for s in p["steps"] if s["role"]==stage_role]
    p["fingerprint"]=H(json.dumps(p,separators=(",",":")))
    flags=["TURNI_ENABLED_TEST","TURNI_PERFORMANCE_ENABLED_TEST","TURNI_EXTENDED_WRITE_TEST","TURNI_SYNC_ENABLED_TEST","TURNI_BELL_ENABLED_TEST","TURNI_BELL_CLIENT_TEST","TURNI_JOURNAL_EMAIL_TEST","TURNI_STAFF_JOURNAL_EMAIL_TEST","TURNI_NOTICE_EMAIL_TEST","TURNI_NOTICE_STAFF_EMAIL_TEST","TURNI_NOTICE_ANOMALIES_TEST"]
    g={"environment":"TEST","request":p["request"],"fingerprint":p["fingerprint"],"archive":p["archive"],"legacyDigest":p["legacyDigest"],"configuration":{x:{f:None for f in flags} for x in roles},"guard":{"state":"PAUSED","quiescent":True,"active":None,"request":p["request"],"expired":False,"expires":2000},"now":1000}
    native=N["Native"](r,initial,r.sources,inventories,r.candidates,p,"synthetic",r.http)
    return r,native,g
class Tests(unittest.TestCase):
    def test_complete_native_stage(self):
        r,n,g=fixture();j=Journal()
        result=N["execute"](n,j,lambda:g,lambda *_:True,lambda _:True)
        self.assertEqual(result["state"],"STAGED_VERIFIED")
        self.assertEqual(len(j.entries),32);self.assertEqual(len(r.calls),12)
        self.assertEqual(r.observations-4,68) # 4 fixture observations excluded
        for role in roles:
            self.assertEqual(r.snapshots[role].editor,r.sources[role])
            self.assertEqual(r.snapshots[role].version,base[role])
        self.assertEqual([x[1:] for x in r.calls],[("PUT","content"),("POST","versions"),("PUT","content")]*4)
    def test_readonly_verify_refreshes_when_postrestore_readback_ages(self):
        r,n,g=fixture();j=Journal();now=[0];original=j.append
        def append(expected,entry):
            result=original(expected,entry)
            if entry["operation"]=="VERIFY_STAGED_ROLE" and entry["kind"]=="INTENT":
                now[0]+=61
            return result
        j.append=append
        result=N["execute"](n,j,lambda:g,lambda *_:True,lambda _:True,clock=lambda:now[0])
        self.assertEqual(result["state"],"STAGED_VERIFIED")
        self.assertEqual(len(r.calls),12)
        self.assertEqual(r.observations-4,84)
    def test_readonly_verify_detects_drift_when_refresh_required(self):
        r,n,g=fixture();j=Journal();now=[0];original=j.append
        def append(expected,entry):
            result=original(expected,entry)
            if entry["operation"]=="VERIFY_STAGED_ROLE" and entry["kind"]=="INTENT":
                now[0]+=61
                r.snapshots["staff"].editor[("Codice","SERVER_JS")]="drift"
            return result
        j.append=append
        with self.assertRaises(ValueError):
            N["execute"](n,j,lambda:g,lambda *_:True,lambda _:True,clock=lambda:now[0])
        self.assertEqual(len(r.calls),3)
        self.assertEqual(len(j.entries),7)
    def test_immutable_version_cache_only_within_single_observation(self):
        class Base:
            def __init__(self,env,ids,request,sleep):
                self.environment=env;self.calls=[];self.fail=False
            def read_version(self,role,version):
                self.calls.append((role,version))
                if self.fail:raise OSError("read failed")
                return {"immutable":[role,version]}
            def observe(self,role):
                a=self.read_version(role,1);a["immutable"].append("local")
                b=self.read_version(role,1)
                self.assertion=(b=={"immutable":[role,1]})
                self.read_version(role,2)
                return b
        reader=N["staging_reader"](Base,{},None)
        self.assertEqual(reader.environment,"TEST")
        reader.observe("central")
        self.assertTrue(reader.assertion)
        self.assertEqual(reader.calls,[("central",1),("central",2)])
        reader.observe("central")
        reader.read_version("central",1)
        reader.observe("staff")
        self.assertEqual(reader.calls,[("central",1),("central",2),("central",1),("central",2),("central",1),("staff",1),("staff",2)])
        reader.fail=True
        with self.assertRaises(OSError):reader.observe("admin")
        self.assertIsNone(reader._stage_versions)
        reader.fail=False
        reader.observe("admin")
        self.assertEqual(reader.calls[-2:],[("admin",1),("admin",2)])
    def test_single_role_native_stage(self):
        r,n,g=fixture("admin");j=Journal()
        self.assertEqual(N["execute"](n,j,lambda:g,lambda *_:True,lambda _:True)["state"],"STAGED_VERIFIED")
        self.assertEqual(len(j.entries),8)
        self.assertEqual(r.calls,[("admin","PUT","content"),("admin","POST","versions"),("admin","PUT","content")])
        self.assertEqual(r.observations-4,23)
        for role in roles:
            self.assertEqual(r.snapshots[role].editor,r.sources[role])
            self.assertEqual(r.snapshots[role].version,base[role])
        with self.assertRaisesRegex(ValueError,"invalid_intent"):
            n.mutate({"kind":"INTENT","plan":n.plan["fingerprint"],"role":"staff","operation":"STAGE_WEB_IN_EDITOR"},{},lambda:True)
    def test_recovery_readiness_and_permission(self):
        r,n,g=fixture();j=Journal()
        with self.assertRaises(ValueError):N["execute"](n,j,lambda:g,lambda *_:True,lambda _:False)
        self.assertEqual(r.calls,[]);self.assertEqual(j.entries,[])
        with self.assertRaises(ValueError):N["execute"](n,j,lambda:g,lambda p,e:not e,lambda _:True)
        self.assertEqual(r.calls,[]);self.assertEqual(len(j.entries),1)
    def test_uncertain_write_never_replayed(self):
        r,n,g=fixture();j=Journal();original=n.http
        def uncertain(*args):
            original(*args);raise OSError("uncertain")
        n.http=uncertain
        with self.assertRaises(OSError):N["execute"](n,j,lambda:g,lambda *_:True,lambda _:True)
        self.assertEqual(len(r.calls),1);self.assertEqual(len(j.entries),1)
        with self.assertRaises(ValueError):N["execute"](n,j,lambda:g,lambda *_:True,lambda _:True)
        self.assertEqual(len(r.calls),1)
        result=N["evaluate"]("recovery",plan=n.plan,gate=g,entries=j.entries,all=n.observe())
        self.assertEqual(result["state"],"RESTORE_REVIEW_REQUIRED")
    def test_inventory_drift_blocks_before_write(self):
        r,n,g=fixture();j=Journal()
        r.versions["staff"][1]=("changed",r.sources["staff"])
        with self.assertRaises(ValueError):N["execute"](n,j,lambda:g,lambda *_:True,lambda _:True)
        self.assertEqual(r.calls,[])
    def test_expired_reuse_refreshes_before_next_intent(self):
        r,n,g=fixture()
        now=[0];j=Journal();original=j.append
        def append(expected,entry):
            result=original(expected,entry)
            if entry["kind"]=="VERIFIED" and entry["seq"]==2:
                now[0]+=61
                # Drift in a different role after a previously valid readback.
                r.snapshots["staff"].editor[("Codice","SERVER_JS")]="drift"
            return result
        j.append=append
        with self.assertRaises(ValueError):
            N["execute"](n,j,lambda:g,lambda *_:True,lambda _:True,clock=lambda:now[0])
        self.assertEqual(len(r.calls),1)
        self.assertEqual(len(j.entries),2)
    def test_expired_pending_intent_stops_before_mutation(self):
        r,n,g=fixture();j=Journal();now=[0];original=j.append
        def append(expected,entry):
            result=original(expected,entry)
            now[0]+=121
            return result
        j.append=append
        with self.assertRaisesRegex(ValueError,"prewrite_observation_expired"):
            N["execute"](n,j,lambda:g,lambda *_:True,lambda _:True,clock=lambda:now[0])
        self.assertEqual(len(j.entries),1);self.assertEqual(r.calls,[])
    def test_postwrite_cross_role_drift_stops_before_next_write(self):
        r,n,g=fixture();j=Journal();original=n.http
        def drift(*args):
            original(*args)
            r.snapshots["staff"].editor[("Codice","SERVER_JS")]="unexpected"
        n.http=drift
        with self.assertRaises(ValueError):
            N["execute"](n,j,lambda:g,lambda *_:True,lambda _:True)
        self.assertEqual(len(r.calls),1);self.assertEqual(len(j.entries),1)
    def test_pinned_observation_does_not_cache_mutable_or_other_versions(self):
        class Base:
            def __init__(self,env,ids,request,sleep):
                self.calls=[];self.version=1;self.editor="a"
            def read_version(self,role,version):
                self.calls.append((role,version))
                return {"immutable":[role,version]}
            def observe(self,role):
                a=self.read_version(role,self.version)
                a["immutable"].append("local")
                return self.read_version(role,self.version),self.editor
        r=N["staging_reader"](Base,{},None)
        seed={"immutable":["admin",1]}
        self.assertEqual(r.observe_pinned("admin",1,seed),(seed,"a"))
        self.assertEqual(r.calls,[])
        r.editor="b"
        self.assertEqual(r.observe_pinned("admin",1,seed),(seed,"b"))
        r.version=2
        self.assertEqual(r.observe_pinned("admin",1,seed),({"immutable":["admin",2]},"b"))
        self.assertEqual(r.calls,[("admin",2)])
        r.read_version("admin",1)
        self.assertEqual(r.calls[-1],("admin",1))
        self.assertIsNone(r._stage_versions)
    def test_opt_in_pinned_mode_matches_fresh_evidence_and_checks_inventory(self):
        r,n,g=fixture("admin")
        expected=n.observe()
        self.assertEqual(len(r.version_reads),4)
        r.version_reads.clear()
        n.reuse_verified_immutable=True
        self.assertEqual(n.observe(),expected)
        self.assertEqual(r.version_reads,[])
        self.assertEqual(len(r.pinned_reads),4)
        self.assertEqual(n.observe_role("admin",fresh=True),expected["admin"])
        self.assertEqual(r.version_reads,[("admin",82)])
        del r.versions["staff"][backups["staff"]]
        with self.assertRaises(ValueError):n.observe()
    def test_opt_in_candidate_readback_and_prewrite_remain_independent(self):
        r,n,g=fixture("admin")
        n.reuse_verified_immutable=True
        j=Journal()
        self.assertEqual(N["execute"](n,j,lambda:g,lambda *_:True,lambda _:True)["state"],"STAGED_VERIFIED")
        self.assertEqual(len(r.calls),3)
        self.assertEqual(r.version_reads.count(("admin",82)),3)
        self.assertGreaterEqual(r.version_reads.count(("admin",83)),3)
        self.assertEqual(r.snapshots["admin"].editor,r.sources["admin"])
    def test_opt_in_still_detects_mutable_cross_role_drift(self):
        r,n,g=fixture("admin")
        n.reuse_verified_immutable=True
        original=n.http
        def drift(*args):
            original(*args)
            r.snapshots["staff"].editor[("Codice","SERVER_JS")]="unexpected"
        n.http=drift
        with self.assertRaises(ValueError):N["execute"](n,Journal(),lambda:g,lambda *_:True,lambda _:True)
        self.assertEqual(len(r.calls),1)
    def test_compact_pointer_observation_equivalence_and_request_count(self):
        from unittest.mock import patch
        fixture_api=runpy.run_path(str(Path(__file__).with_name("promotion-google-adapter-test.py")))
        a=fixture_api["a"];api=fixture_api["Api"]()
        def request(kind,method,url,body):
            result=api.request(kind,method,url,body)
            if url.endswith("/projects/"+api.ids["admin"]):
                result["title"]=api.specs["TEST"]["admin"][0]
            return result
        with patch.object(a.inventory,"SPECS",api.specs):
            normal=N["staging_reader"](a.GoogleAdapter,api.ids,request,sleep=lambda _:None)
            compact=N["staging_reader"](a.GoogleAdapter,api.ids,request,sleep=lambda _:None,compact_pointer=True)
            verified=normal.observe("admin")
            api.calls.clear()
            first=normal.observe_pinned("admin",3,verified.published)
            normal_count=len(api.calls)
            api.calls.clear()
            second=compact.observe_pinned("admin",3,verified.published)
            self.assertEqual(second,first)
            self.assertEqual((normal_count,len(api.calls)),(10,8))
            self.assertEqual(sum("/deployments/" in u for _,_,u,_ in api.calls),2)
            self.assertEqual(sum(u.endswith("/deployments") for _,_,u,_ in api.calls),2)
            self.assertEqual(sum(u.endswith("/content") for _,_,u,_ in api.calls),2)
            self.assertTrue(all(m=="GET" for _,m,_,_ in api.calls))
            api.calls.clear()
            self.assertEqual(compact.observe("admin"),verified)
            self.assertEqual(len(api.calls),11)
            self.assertFalse(compact._stage_compact_active)
    def test_compact_pointer_rejects_disagreement_and_duplicate(self):
        from unittest.mock import patch
        fixture_api=runpy.run_path(str(Path(__file__).with_name("promotion-google-adapter-test.py")))
        a=fixture_api["a"];api=fixture_api["Api"]()
        def request(kind,method,url,body):
            result=api.request(kind,method,url,body)
            if url.endswith("/projects/"+api.ids["admin"]):
                result["title"]=api.specs["TEST"]["admin"][0]
            return result
        with patch.object(a.inventory,"SPECS",api.specs):
            compact=N["staging_reader"](a.GoogleAdapter,api.ids,request,sleep=lambda _:None,compact_pointer=True)
            verified=compact.observe("admin")
            for flag in ("duplicate","disagree","wrong_identity"):
                setattr(api,flag,True)
                with self.assertRaises(ValueError):
                    compact.observe_pinned("admin",3,verified.published)
                setattr(api,flag,False)
                self.assertFalse(compact._stage_compact_active)
                self.assertIsNone(compact._stage_versions)
            api.editor[1]["source"]="modified"
            self.assertNotEqual(compact.observe_pinned("admin",3,verified.published).editor,verified.editor)
            self.assertTrue(all(m=="GET" for _,m,_,_ in api.calls))
    def test_large_inventory_follows_all_pages_and_preserves_every_version(self):
        import urllib.parse
        class Paged:
            ids={"admin":"synthetic_admin"}
            def __init__(self,limit):
                self.limit=limit;self.calls=[];self.cycle=False
            def _get(self,role,kind,suffix):
                self.calls.append(suffix)
                q=urllib.parse.parse_qs(urllib.parse.urlsplit(suffix).query)
                offset=int(q.get("pageToken",["0"])[0])
                size=min(self.limit,int(q.get("pageSize",["50"])[0]))
                stop=min(82,offset+size)
                out={"versions":[{"scriptId":self.ids[role],"versionNumber":i+1,"description":"v"+str(i+1)} for i in range(offset,stop)]}
                if stop<82:out["nextPageToken"]="1" if self.cycle else str(stop)
                return out
        normal=Paged(100);large=Paged(100)
        expected=N["inventory"](normal,"admin")
        self.assertEqual(N["inventory"](large,"admin",large=True),expected)
        self.assertEqual(len(expected),82)
        self.assertEqual((len(normal.calls),len(large.calls)),(2,1))
        capped=Paged(50)
        self.assertEqual(N["inventory"](capped,"admin",large=True),expected)
        self.assertEqual(len(capped.calls),2)
        self.assertIn("pageSize=100",capped.calls[1])
        self.assertIn("pageToken=50",capped.calls[1])
        capped=Paged(20);capped.cycle=True
        with self.assertRaisesRegex(ValueError,"pagination_cycle|invalid_version_inventory"):N["inventory"](capped,"admin",large=True)
    def test_large_inventory_transport_is_opt_in_read_only_and_exact(self):
        S=runpy.run_path(str(Path(__file__).with_name("promotion-stage-transport.py")))
        ids={r:"synthetic_"+r for r in roles};calls=[]
        def request(*args):calls.append(args);return {}
        base=S["BASE"]+ids["admin"]
        ordinary=S["StageTransport"](ids,"read","write","deploy",write_gate=lambda *_:False,request=request)
        large=S["StageTransport"](ids,"read","write","deploy",write_gate=lambda *_:False,request=request,allow_large_inventory=True)
        with self.assertRaises(ValueError):ordinary("project","GET",base+"/versions?pageSize=100",None)
        for suffix in ("/versions?pageSize=100","/versions?pageSize=100&pageToken=next"):
            large("project","GET",base+suffix,None)
        self.assertEqual([x[2] for x in calls],["read","read"])
        for suffix in ("/versions?pageSize=99","/versions?pageSize=100&other=x","/content?pageSize=100"):
            with self.assertRaises(ValueError):large("project","GET",base+suffix,None)
        with self.assertRaises(ValueError):large("project","POST",base+"/versions?pageSize=100",{})
        self.assertEqual(len(calls),2)
    def test_slow_initial_scan_not_discarded_and_prewrite_age_preserved(self):
        r,n,g=fixture("admin");j=Journal();now=[0]
        original=r.observe
        def slow(role):
            now[0]+=16
            return original(role)
        r.observe=slow
        self.assertEqual(N["execute"](n,j,lambda:g,lambda *_:True,lambda _:True,clock=lambda:now[0])["state"],"STAGED_VERIFIED")
        self.assertEqual(len(r.calls),3)
        self.assertEqual(r.observations-4,39)
    def test_deferred_review_never_claims_final_verification(self):
        r,n,g=fixture("admin");j=Journal()
        self.assertEqual(N["execute"](n,j,lambda:g,lambda *_:True,lambda _:True,defer_final_review=True)["state"],"STAGE_CHECKPOINTS_COMPLETE")
        self.assertEqual(r.observations-4,19)
        self.assertEqual(len(j.entries),8)
        self.assertEqual(len(r.calls),3)
        self.assertEqual(N["evaluate"]("review",plan=n.plan,gate=g,entries=j.read(),all=n.observe())["state"],"STAGED_VERIFIED")
    def test_staging_uses_same_scope_contract_including_other_candidates(self):
        r,n,g=fixture("admin")
        p=copy.deepcopy(n.plan)
        p["targets"]["staff"]["units"]=["other|SERVER_JS"]
        with self.assertRaisesRegex(ValueError,"unapproved_scope"):
            N["Native"](r,n.initial,n.backups,n.inventories,n.candidates,p,"synthetic",r.http)
        self.assertEqual(r.calls,[])
    def test_staging_common_scope_rejects_manifest_even_if_declared(self):
        r,n,g=fixture("admin")
        p=copy.deepcopy(n.plan);candidate=copy.deepcopy(n.candidates)
        candidate["admin"][("appsscript","JSON")]='{"x":1}'
        p["targets"]["admin"]["units"].append("appsscript|JSON")
        p["targets"]["admin"]["web"]=digest(candidate["admin"])
        with self.assertRaisesRegex(ValueError,"manifest_change_forbidden"):
            N["Native"](r,n.initial,n.backups,n.inventories,candidate,p,"synthetic",r.http)
        self.assertEqual(r.calls,[])
if __name__=="__main__":unittest.main()
