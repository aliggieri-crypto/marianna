"""Compare the previous hotfix and reusable core on identical synthetic services."""
import copy
import hashlib
import importlib.util
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

def load(name,filename):
    spec=importlib.util.spec_from_file_location(name,Path(__file__).with_name(filename))
    module=importlib.util.module_from_spec(spec);sys.modules[name]=module;spec.loader.exec_module(module);return module

c=load("incremental_core","incremental-release-core.py")
fmod=load("incremental_hotfix_fixture","hotfix-incremental-release-test.py")
h=fmod.h
NOW=fmod.NOW

def digest(md):
    return h.o.sha(json.dumps(md,sort_keys=True,separators=(",",":")))

class Fixture:
    def __init__(self):
        self.x=fmod.Fixture();self.x.permit()
        self.f=self.x.f
        self.maintenance=True
        self.check_count=0
        self.stop_after=None
    def run(self,*,scope=None,inject=None):
        f=self.f;x=self.x
        clearance=h.Clearance(x.store,fmod.KEY,lambda:NOW)
        latest=None
        def maintenance():
            self.check_count+=1
            return self.maintenance and (self.stop_after is None or self.check_count<self.stop_after)
        def save(row):
            nonlocal latest
            if not clearance.check(gates):return False
            if x.store(copy.deepcopy(row)) is not True:return False
            latest=copy.deepcopy(row);return True
        def allow(role,action):
            phase={"editor":"editor_attempt","version":"version_attempt","pointer":"pointer_attempt"}[action]
            return bool(maintenance() and role in h.CLIENTS and latest==rows and rows[role]["phase"]==phase and clearance.check(gates))
        tokens=("read","write","deploy")
        stage=h.t.stage.StageTransport(f.ids,*tokens,write_gate=allow,request=x.x.request)
        def transport(kind,method,url,body):
            if method=="PUT" and kind=="deployment":
                targets={r:{"deployment":row["deployment"],"version":row["release"] or h.VERSIONS[r]} for r,row in rows.items()}
                return h.t.PublishTransport(f.ids,tokens,targets,operation="PUBLISH",write_gate=allow,request=x.x.request)(kind,method,url,body)
            return stage(kind,method,url,body)
        def publication_check(g,staged):
            return clearance.check(g) and set(staged)==set(rows) and all(
                staged[r]["phase"] in ("staged","published_verified","backup_verified") and
                staged[r]["backup"]==rows[r]["backup"] and staged[r]["release"]==rows[r]["release"] and
                all(staged[r][k]==clearance.prior[r][k] for k in ("project","deployment","metadata")) for r in rows)
        with patch.object(h.s.inventory,"SPECS",f.specs),patch.object(h.e,"TARGETS",f.pins),patch.object(h.s.inventory,"STAFF_PROD_PARENT",h.o.sha(f.parent)):
            gates=clearance.begin();rows=copy.deepcopy(clearance.prior)
            adapter=c.optimized_adapter(h.s.adapter_module.GoogleAdapter)("PROD",f.ids,transport,
                gate_check=clearance.check,recovery_check=lambda _:False,journal_store=save,
                publication_check=publication_check,write_enabled=True,sleep=lambda _:None)
            patches=x.patches if scope is None else {r:x.patches[r] for r in scope}
            initial,updated=h.verify_baseline(adapter,f.plan,f.sources,patches,rows)
            approved={r:set(units) for r,units in patches.items()}
            if inject:inject(adapter,initial,updated,approved,rows)
            result=c.execute(adapter,initial,updated,approved,h.e.ROLES,rows,gates,
                metadata_digest=digest,maintenance_check=maintenance,sleep=lambda _:None)
            return result,adapter.native_reads_saved

class Tests(unittest.TestCase):
    def test_same_release_fewer_reads_same_writes_and_checkpoints(self):
        old=fmod.Fixture();old.permit();previous=old.run()
        new=Fixture();current,saved=new.run()
        self.assertEqual(previous,current)
        self.assertEqual(old.f.mutations,new.f.mutations)
        self.assertEqual(old.store.seq,new.x.store.seq)
        self.assertEqual(old.x.active,new.x.x.active)
        self.assertEqual(old.f.editor,new.f.editor)
        old_reads=sum(m=="GET" for m,_ in old.f.calls)
        new_reads=sum(m=="GET" for m,_ in new.f.calls)
        self.assertGreater(saved,0);self.assertLess(new_reads,old_reads)
        self.assertGreaterEqual((old_reads-new_reads)/old_reads,0.15)
        print(f"MEASURED_SYNTHETIC_API_GET before={old_reads} after={new_reads} reduction={(old_reads-new_reads)/old_reads*100:.1f}% immutable_reuse={saved}; identical mutations={len(new.f.mutations)} checkpoints={new.x.store.seq}",flush=True)
    def test_only_selected_role_written_other_targets_preserved(self):
        f=Fixture();result,_=f.run(scope=["personal"])
        self.assertEqual(f.f.mutations,[("personal",a) for a in ("editor","version","pointer")])
        self.assertEqual(f.x.x.active,{"central":7,"admin":5,"personal":4,"staff":5})
        self.assertEqual(result["journal"]["central"],f.x.baseline["central"])
    def test_out_of_scope_patch_or_manifest_blocked(self):
        for kind in ("scope","manifest","deletion"):
            f=Fixture()
            def inject(adapter,initial,updated,approved,rows):
                if kind=="scope":updated["central"][("Code","SERVER_JS")]="not approved"
                elif kind=="manifest":updated["personal"][("appsscript","JSON")]="{}";approved["personal"].add(("appsscript","JSON"))
                else:del updated["personal"][("Code","SERVER_JS")]
            with self.assertRaises(ValueError):f.run(inject=inject)
            self.assertEqual(f.f.mutations,[])
    def test_editor_drift_after_preflight_detected_before_mutation(self):
        f=Fixture()
        def inject(*args):f.f.editor["admin"][("Code","SERVER_JS")]="external edit"
        with self.assertRaisesRegex(ValueError,"state_changed_before_mutation"):f.run(inject=inject)
        self.assertEqual(f.f.mutations,[])
    def test_pointer_drift_after_preflight_detected_before_mutation(self):
        f=Fixture()
        def inject(*args):f.x.x.active["admin"]=4
        with self.assertRaisesRegex(ValueError,"state_changed_before_mutation"):f.run(inject=inject)
        self.assertEqual(f.f.mutations,[])
    def test_maintenance_loss_blocks_mutation(self):
        f=Fixture();f.maintenance=False
        with self.assertRaisesRegex(ValueError,"maintenance_not_verified"):f.run()
        self.assertEqual(f.f.mutations,[])
        f=Fixture();f.stop_after=4
        with self.assertRaises(ValueError):f.run()
        self.assertEqual(f.f.mutations,[])
    def test_uncertain_pointer_never_retried(self):
        f=Fixture();f.x.x.fail=True
        with self.assertRaises(TimeoutError):f.run()
        self.assertEqual(f.f.mutations,[("admin","editor"),("admin","version"),("admin","pointer")])
        self.assertEqual(f.x.store.seq,4)
        self.assertEqual(f.x.x.active["personal"],3)
    def test_cache_returns_copy_and_is_not_shared_between_runs(self):
        class Base:
            def __init__(self):self.ids={"admin":"one"};self.reads=0
            def read_version(self,role,v):self.reads+=1;return {"source":"value"}
            def create_version(self,role,label):return 2
        cls=c.optimized_adapter(Base);a=cls();b=cls()
        a.read_version("admin",2)["source"]="local change"
        self.assertEqual(a.read_version("admin",2),{"source":"value"})
        self.assertEqual(a.reads,1)
        b.read_version("admin",2);self.assertEqual(b.reads,1)
        a.create_version("admin","reviewed candidate")
        a.read_version("admin",2);self.assertEqual(a.reads,2)

    def test_common_source_contract_orders_scope_and_checks_dependencies(self):
        manifest=("appsscript","JSON");code=("Code","SERVER_JS")
        initial={r:{manifest:"{}",code:r} for r in ("central","admin","staff")}
        updated=copy.deepcopy(initial);updated["admin"][code]="new"
        self.assertEqual(c.validate_source_scope(initial,updated,{"admin":{code}},("central","admin","staff")),("admin",))
        updated["staff"][code]="drift"
        with self.assertRaisesRegex(ValueError,"unapproved_scope"):
            c.validate_source_scope(initial,updated,{"admin":{code}},("central","admin","staff"))
    def test_common_source_contract_blocks_even_approved_manifest_and_removal(self):
        manifest=("appsscript","JSON");code=("Code","SERVER_JS")
        initial={"admin":{manifest:"{}",code:"old"}}
        for wanted,units in (({manifest:'{"x":1}',code:"old"},{manifest}),({manifest:"{}"},{code})):
            with self.assertRaises(ValueError):
                c.validate_source_scope(initial,{"admin":wanted},{"admin":units},("admin",))
if __name__=="__main__":unittest.main(verbosity=2)
