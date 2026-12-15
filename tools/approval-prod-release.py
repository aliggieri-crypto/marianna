"""Approval-only PROD caller for reviewed protected release core.
No new backend, flag, manifest, archive or notification changes beyond guarded pause/resume.
Exact candidate bytes are reconstructed from the tested historical reference; hashes bind live preflight.
"""
import importlib.util,json,os,re,subprocess,sys,tempfile,unittest,copy
from pathlib import Path
from unittest.mock import patch

def load(name,path):
    spec=importlib.util.spec_from_file_location(name,Path(__file__).with_name(path))
    mod=importlib.util.module_from_spec(spec);sys.modules[name]=mod;spec.loader.exec_module(mod);return mod

p=load("approval_protected","prod-release-protected-entrypoint.py")
require=p.require
PIN="ab90509bf25a0710beb36144d97410a10fa4b7ed"
REF="9589f37b6990cd649cdd20a173b5f44bf6875485"
UNITS={"admin":("Admin","patchAdmin","backend/Admin.html","f79978616a029579f446cad8bbd032ff2892998b7a25dbe3fce4d61a4b6c5ce8"),
       "personal":("PonteMarianna","patchPersonal","backend/PonteMarianna.html","51a983e9c37657c86aeda7436b1038db416ccde4c22000d0dd930b5de42070a4")}
RESULT={"admin":"fa01669cb4b10535ca314b8b4bf7d7a0f09f42a1f5cf43927ab18e95dd4a7033","central":"a4a55394c796b67a6a4ab8ab3fd953120f262d5662f1a2b676fc46b76029423f","personal":"9ec9af11bf4aeed5aedf3925f51dcb078075ab1d1f7fba6d4e037044ff507e1e","staff":"1008f681bc030707998403002152eb484cb6b0ba3a4e68e8873b300ce8d7fd8f"}
BASE={"admin":"26185ca74df8d6af941b992c096d622f7c6e6823ca6a885cba23c9945db586cc","central":RESULT["central"],"personal":"b4a234511b075a09d24b5f72335e461d51a7d62cee4ef4880f98501539e88149","staff":RESULT["staff"]}
def unit_plan():
    return {r:[dict(name=name,type="HTML",path="promotion-candidate/"+r+"/"+name+".html",sha256=sha)] for r,(name,fn,template,sha) in UNITS.items()}
def build_sources():
    out={}
    with tempfile.TemporaryDirectory() as td:
        root=Path(td)
        for path in ("tools/approval-hotfix-candidate.cjs","backend/Admin.html","backend/PonteMarianna.html"):
            d=root/path;d.parent.mkdir(parents=True,exist_ok=True);d.write_bytes(p.git_source(PIN,path).encode())
        for r,(name,fn,template,sha) in UNITS.items():
            path=unit_plan()[r][0]["path"]
            historical=p.git_source(REF,path)
            normalized=historical.replace("\r\n","\n").rstrip("\n")
            js="""const fs=require('node:fs'),vm=require('node:vm'),C=require('./tools/approval-hotfix-candidate.cjs');const x=JSON.parse(fs.readFileSync(0,'utf8'));const y=C[x.fn](x.source,fs.readFileSync(x.template,'utf8'));for(const [,z] of y.matchAll(/<script(?:\\s[^>]*)?>([\\s\\S]*?)<\\/script>/gi))new vm.Script(z);process.stdout.write(y);"""
            candidates=set()
            # Native Apps Script can differ from Git only in line endings or
            # terminal newline. Accept the single exact preflight SHA, never
            # use normalized equality as authorization to write.
            for src in dict.fromkeys([historical,normalized,normalized+"\n",normalized+"\n\n",normalized+"\n\n\n"]):
                v=subprocess.run(["node","-e",js],cwd=root,input=json.dumps(dict(source=src,fn=fn,template=template)),text=True,capture_output=True,timeout=30)
                if v.returncode==0 and v.stdout!=src and p.b.a.inventory.hashtext(v.stdout)==sha:candidates.add(v.stdout)
            require(len(candidates)==1,"exact_preflight_html_not_reconstructed")
            out[path]=candidates.pop()
    return out

def independent_verify(module,env,plan,rows,budget,baseline,result,*,refresh=None,http=None):
    # Independent Google read-only transport, no reuse of writer's snapshots.
    # Each observation rereads active target before and after the content.
    b=module.b;e=module.e
    refresh=refresh or e.refresh;http=http or e.h.once
    rd=refresh(env,"READ_TOKEN",e.READ_SCOPE);dp=refresh(env,"DEPLOY_TOKEN",e.DEPLOY_SCOPE)
    ids={r:env["ID_"+r.upper()].strip() for r in module.ORDER}
    def send(method,url,token,body):
        require(method=="GET" and body is None,"verification_read_only")
        return budget.script(http)(method,url,token,body)
    adapter=b.a.GoogleAdapter("PROD",ids,b.p.stage.StageTransport(ids,rd,rd,dp,write_gate=lambda *_:False,request=send))
    for role in module.ORDER:
        observed,target=adapter._once(role)
        row=rows[role]
        require(row["phase"]=="published_verified" and observed.version==row["release"] and
                (observed.project_fingerprint,observed.deployment_fingerprint,b.metadata_digest(observed.deployment_metadata))==(row["project"],row["deployment"],row["metadata"]),"independent_target_mismatch")
        require(observed.editor==observed.published and b.i.source_digest(observed.published)==result[role],"independent_source_mismatch")
        prior=adapter.read_version(role,b.i.VERSIONS[role])
        require(b.i.source_digest(prior)==baseline[role],"independent_backup_mismatch")
        if role in plan["patches"]:
            u=plan["patches"][role][0]
            require(b.a.inventory.hashtext(observed.published[(u["name"],u["type"])])==u["sha256"] and observed.version>b.i.VERSIONS[role],"independent_html_mismatch")
        else:require(observed.version==b.i.VERSIONS[role],"unapproved_version")
    print("APPROVAL_PROD_INDEPENDENT_READBACK_OK",flush=True)
    return True

def main():
    raw=Path(sys.argv[1]).read_text()
    plan=p.parse_plan(raw)
    require(plan["candidate"]==PIN and plan["patches"]==unit_plan(),"unapproved_approval_scope")
    p.context(os.environ,plan,enabled=True)
    sources=build_sources()
    def source_reader(candidate,path):
        require(candidate==PIN and path in sources,"candidate_source_forbidden")
        return sources[path]
    result=p.execute(os.environ,raw,enabled=True,source_reader=source_reader,
        verify_live=lambda plan,rows,budget:independent_verify(p,os.environ,plan,rows,budget,BASE,RESULT))
    require(result["status"]=="RELEASE_VERIFIED_NOTIFICATIONS_RUNNING","release_not_verified")
    print("APPROVAL_PROD_PUBLISHED",json.dumps({r:v["release"] for r,v in result["journal"].items()},sort_keys=True),result["checkpoint_digest"],result["api_counts"],flush=True)

def self_test():
    require(len(build_sources())==2,"candidate_scope")
    t=load("approval_two_role_test","prod-release-protected-entrypoint-test.py")
    class TwoRoles(t.Tests):
        def test_two_role_exact_scope_and_independent_readback(self):
            f=self.f;mod=t.p;b=mod.b
            f.updated["personal"][("Codice","SERVER_JS")]="new"
            f.approved["personal"]={("Codice","SERVER_JS")}
            path="promotion-candidate/personal/"+b.a.inventory.expected_paths("personal",("Codice","SERVER_JS"))[0]
            self.plan["patches"]["personal"]=[dict(name="Codice",type="SERVER_JS",path=path,sha256=b.a.inventory.hashtext("new"))]
            f.binding=b.i.build_binding(t.CANDIDATE,dict(request=t.fmod.REQ,expires=t.fmod.EXPIRY),f.initial,f.updated,f.approved,f.order,b.metadata_digest)
            f.approval["binding"]=f.binding
            self.permit()
            result=self.run_entry(verify_live=lambda plan,rows,budget:independent_verify(mod,self.env,plan,rows,budget,
                 {r:b.i.source_digest(s.published) for r,s in f.initial.items()},{r:b.i.source_digest(s) for r,s in f.updated.items()},
                 refresh=self.refresh,http=self.http))
            self.assertEqual(result["status"],"RELEASE_VERIFIED_NOTIFICATIONS_RUNNING")
            self.assertEqual(len(f.writes()),6);self.assertEqual(f.active,{"central":8,"admin":7,"personal":5,"staff":6})
            self.assertEqual(f.commands,["pause","resume"])
            self.assertEqual(result["api_counts"]["docs_write"],16)
            print("APPROVAL_PROD_TWO_ROLE_SYNTHETIC_COUNTS",result["api_counts"],flush=True)
    suite=unittest.TestSuite([TwoRoles("test_two_role_exact_scope_and_independent_readback")])
    require(unittest.TextTestRunner(verbosity=2).run(suite).wasSuccessful(),"two_role_test_failed")
    print("APPROVAL_PROD_EXACT_CANDIDATE_AND_OFFLINE_CHECKS_OK",flush=True)

if __name__=="__main__":
    try:
        if sys.argv[1:]==["--self-test"]:self_test()
        else:main()
    except Exception as exc:
        reason=str(exc) if isinstance(exc,ValueError) and re.fullmatch(r"[a-z_]{1,80}",str(exc)) else type(exc).__name__
        print("APPROVAL_PROD_STOP",reason,"reconcile before retry",flush=True);sys.exit(1)
