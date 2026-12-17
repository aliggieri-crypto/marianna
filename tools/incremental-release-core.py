"""Reusable scoped release core; no live entrypoint or credential access.

Reuse immutable native versions within a single run, never mutable editor,
deployment pointers, authorization or maintenance status. The existing Google
adapter and independently verified private journal remain the write authority.
"""
import copy
import re
import time

def require(ok,code):
    if not ok:raise ValueError(code)

def optimized_adapter(base):
    """Subclass the existing adapter without changing its safety checks."""
    class OptimizedAdapter(base):
        def __init__(self,*args,**kwargs):
            super().__init__(*args,**kwargs)
            self._native_versions={}
            self.native_reads_saved=0
        def read_version(self,role,version):
            require(type(version) is int and version>0 and role in self.ids,"invalid_version")
            key=(self.ids[role],version)
            if key not in self._native_versions:
                # The underlying adapter validates identity and complete content.
                self._native_versions[key]=copy.deepcopy(super().read_version(role,version))
            else:
                self.native_reads_saved+=1
            return copy.deepcopy(self._native_versions[key])
        def create_version(self,role,label):
            v=super().create_version(role,label)
            # A newly allocated version must not be satisfied by an earlier read.
            self._native_versions.pop((self.ids[role],v),None)
            return v
    return OptimizedAdapter

def same_target(a,b):
    return (a.project_fingerprint,a.deployment_fingerprint,a.deployment_metadata)==(
            b.project_fingerprint,b.deployment_fingerprint,b.deployment_metadata)

def expected(snapshot,old,version,published,editor):
    return (same_target(snapshot,old) and snapshot.version==version
            and snapshot.published==published and snapshot.editor==editor)

def converge(adapter,role,old,prior,wanted,*,sleep):
    # Two stable snapshots per observation remain mandatory in GoogleAdapter.
    # An observation of the exact old state can be delayed; any other state
    # stops the release. Never repeat a PUT/POST to obtain a readback.
    for delay in (0,2,5,10,20):
        if delay:sleep(delay)
        s=adapter.observe(role)
        if expected(s,old,*wanted):return s
        require(expected(s,old,*prior),"incremental_unexpected_state")
    raise ValueError("incremental_readback_timeout")

def changed_units(a,b):
    return {k for k in a.keys()|b.keys() if a.get(k)!=b.get(k)}

def validate_source_scope(initial,updated,approved,order):
    """Common source-only contract for release and staging.
    No approval, backup, freshness, journal or mutation authority is inferred.
    Return the changed roles in dependency order, after checking every role.
    """
    roles=set(order)
    require(len(order)==len(roles) and roles and set(initial)==set(updated)==roles,"invalid_role_set")
    require(type(approved) is dict and approved and set(approved)<=roles,"empty_or_invalid_scope")
    for role in order:
        old,wanted=initial[role],updated[role]
        require(type(old) is dict and type(wanted) is dict,"invalid_source_map")
        require(all(type(k) is tuple and len(k)==2 and all(type(x) is str and x and "|" not in x for x in k) and k[1] in ("SERVER_JS","HTML","JSON") and type(v) is str for files in (old,wanted) for k,v in files.items()),"invalid_patch_unit")
        delta=changed_units(old,wanted)
        require(delta==set(approved.get(role,())) and bool(delta)==(role in approved),"unapproved_scope")
        require(("appsscript","JSON") in old and wanted.get(("appsscript","JSON"))==old[("appsscript","JSON")],"manifest_change_forbidden")
        require(set(old)<=set(wanted),"unapproved_deletion")
        require(all(k[1] in ("SERVER_JS","HTML") for k in delta),"invalid_patch_unit")
    return tuple(role for role in order if role in approved)

def validate_scope(initial,updated,approved,order,rows,*,metadata_digest):
    roles=set(order)
    require(len(order)==len(roles) and roles and set(initial)==set(updated)==set(rows)==roles,"invalid_role_set")
    require(type(approved) is dict and approved and set(approved)<=roles,"empty_or_invalid_scope")
    require(len({x.project_fingerprint for x in initial.values()})==len(roles) and len({x.deployment_fingerprint for x in initial.values()})==len(roles),"duplicate_target")
    validate_source_scope({role:s.published for role,s in initial.items()},updated,approved,order)
    for role in order:
        old=initial[role];row=rows[role]
        require(type(old.version) is int and old.version>0 and old.editor==old.published,"unreconciled_editor")
        require(row["phase"]=="published_verified" and row["release"]==old.version and row["project"]==old.project_fingerprint and row["deployment"]==old.deployment_fingerprint and row["metadata"]==metadata_digest(old.deployment_metadata),"baseline_checkpoint_mismatch")

def execute(adapter,initial,updated,approved,order,rows,gates,*,metadata_digest,maintenance_check,sleep=time.sleep):
    """Execute an exact approved patch using existing native backups.

    initial is a fresh, independently verified snapshot per dependency/role.
    rows is a previously verified full publication journal. The caller must
    bind the gate, transport and durable checkpoint store to this same rows
    object and verify the exact candidate source against its approved commit.
    This core never supplies a live gate or derives approval from test results.
    For divergent HEAD use the separate reviewed bootstrap procedure, not
    this executor. Publication order must be the approved dependency order.
    """
    validate_scope(initial,updated,approved,order,rows,metadata_digest=metadata_digest)
    require(callable(maintenance_check),"missing_maintenance_gate")
    for role in order:
        if role in approved:rows[role].update(backup=initial[role].version,release=None,phase="backup_verified")
    def gate():
        require(maintenance_check() is True,"maintenance_not_verified")
        require(adapter.verify_gates(gates),"release_approval_changed")
    def before_mutation(role,phase):
        # The base adapter independently rereads current HEAD and pointer
        # immediately before mutation; the transport rechecks its write gate.
        # No redundant full observation just before the same editor write.
        require(maintenance_check() is True,"maintenance_not_verified")
        rows[role]["phase"]=phase
        adapter.checkpoint(copy.deepcopy(rows))
        require(maintenance_check() is True,"maintenance_not_verified")
    for role in order:
        if role not in approved:continue
        old=initial[role];source=updated[role]
        gate()
        before=(old.version,old.published,old.editor)
        before_mutation(role,"editor_attempt")
        adapter.put_editor(role,source)
        edited=(old.version,old.published,source)
        converge(adapter,role,old,before,edited,sleep=sleep)
        before_mutation(role,"version_attempt")
        v=adapter.create_version(role,"reviewed candidate")
        require(type(v) is int and v>old.version and adapter.read_version(role,v)==source,"candidate_readback_failed")
        rows[role].update(release=v,phase="staged")
        adapter.checkpoint(copy.deepcopy(rows))
        require(adapter.verify_publication(gates,copy.deepcopy(rows)),"publication_not_authorized")
        before_mutation(role,"pointer_attempt")
        adapter.point_deployment(role,v)
        converge(adapter,role,old,edited,(v,source,source),sleep=sleep)
        rows[role]["phase"]="published_verified"
        adapter.checkpoint(copy.deepcopy(rows))
    # Preserve the final verification of all dependency roles, including those
    # not written. Their native content is immutable; mutable state is reread.
    for role in order:
        require(expected(adapter.observe(role),initial[role],rows[role]["release"],updated[role],updated[role]),"final_readback_failed")
    return {"status":"PUBLISHED_AWAITING_LIVE_CHECKS","journal":copy.deepcopy(rows)}
