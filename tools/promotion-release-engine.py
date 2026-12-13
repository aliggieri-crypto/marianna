"""Coordinated Apps Script release engine, not an enabled PROD workflow.
Only a caller with a separately approved release and a verified maintenance
window/backup may supply a live adapter. CI uses an in-memory adapter only.
No credentials, network client, data migration or flag activation in this file.
"""
from dataclasses import dataclass
from typing import Protocol
import importlib.util
from pathlib import Path
import copy
import re
import json
import urllib.error

_spec = importlib.util.spec_from_file_location("offline",Path(__file__).with_name("promotion-release-offline.py"))
offline = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(offline)
ROLES=offline.ROLES
TARGETS={
    'admin':'27900a8111a260b0e5b50ca04cc573656245fc81c74a1950f6aecb086fb1adfd',
    'personal':'aca8ab7e6a382bd7e23acb8b206f20cc9d4a2f5d061b02861beea2762dd03e5b',
    'central':'66a82a8f507b3d7fcd480cb21097cff415e23c196a6c29496fb4e45875e7596a',
    'staff':'be3a17ffe29557fbcbc73da63f26e09f54d28fae6cd8c149bf8863eb696d317d',
}

require=offline.require

@dataclass(frozen=True)
class Snapshot:
    project_fingerprint: str
    deployment_fingerprint: str
    version: int
    published: dict
    editor: dict
    deployment_metadata: dict

@dataclass(frozen=True)
class Gates:
    candidate_commit: str
    approval_ref: str
    backup_ref: str
    config_verified: bool
    schema_verified: bool
    oauth_verified: bool
    maintenance_verified: bool
    new_writes_disabled: bool
    publication_ref: str = ""
    automation_quiescent: bool = False

class Adapter(Protocol):
    def observe(self,role: str) -> Snapshot: ...
    def verify_gates(self,gates: Gates) -> bool: ...
    def verify_recovery(self,gates: Gates) -> bool: ...
    def verify_publication(self,gates: Gates,journal: dict) -> bool: ...
    def checkpoint(self,journal: dict) -> None: ...
    def create_version(self,role: str,label: str) -> int: ...
    def read_version(self,role: str,version: int) -> dict: ...
    def put_editor(self,role: str,source: dict) -> None: ...
    def point_deployment(self,role: str,version: int) -> None: ...

class StopRelease(RuntimeError):
    """Stop without retrying an ambiguous mutation or exposing API response."""

def same_target(a,b):
    return (a.project_fingerprint,a.deployment_fingerprint,a.deployment_metadata)==(
            b.project_fingerprint,b.deployment_fingerprint,b.deployment_metadata)

def expected(snapshot, baseline, version, published, editor):
    return (same_target(snapshot,baseline) and snapshot.version==version
            and snapshot.published==published and snapshot.editor==editor)

def verify_state(adapter,role,baseline,version,published,editor):
    s=adapter.observe(role)
    require(expected(s,baseline,version,published,editor),"observed_state_mismatch")
    return s

def check_gates(adapter,gates,plan,*,publication=False):
    require(gates.candidate_commit==plan["candidateSourceCommit"],"approval_candidate_mismatch")
    require(bool(gates.approval_ref and gates.backup_ref),"approval_or_backup_missing")
    require(all((gates.config_verified,gates.schema_verified,
                 gates.maintenance_verified,gates.new_writes_disabled,gates.automation_quiescent)),"gate_not_satisfied")
    require(adapter.verify_gates(gates),"gate_not_independently_verified")
    if publication:
        require(gates.oauth_verified is True,"oauth_not_verified")
        require(bool(gates.publication_ref) and gates.publication_ref!=gates.approval_ref,"separate_publication_approval_missing")

def preflight(adapter,plan,sources,gates):
    check_gates(adapter,gates,plan)
    initial={}
    candidate={}
    for role in ROLES:
        s=adapter.observe(role)
        for fingerprint in (s.project_fingerprint,s.deployment_fingerprint):
            require(bool(re.fullmatch(r"[a-f0-9]{64}",fingerprint)),"invalid_target_fingerprint")
        require(s.deployment_fingerprint==TARGETS[role],"deployment_fingerprint_mismatch")
        initial[role]=s
        candidate[role]=offline.prepare_project(role,plan["projects"][role],
                                                s.published,s.editor,s.version,sources)
    require(len({x.project_fingerprint for x in initial.values()})==4,"duplicate_project")
    require(len({x.deployment_fingerprint for x in initial.values()})==4,"duplicate_deployment")
    return initial,candidate

def coordinated_stage(adapter,plan,sources,gates):
    """Stage native backups and candidate versions, leaving all public pointers unchanged.
    Restore original editor after each snapshot to avoid leaving trigger code changed.
    Caller must verify trigger quiescence even during temporary editor changes.
    """
    initial,candidate=preflight(adapter,plan,sources,gates)
    journal={role:{"backup":None,"release":None,"phase":"baseline",
                   "project":initial[role].project_fingerprint,
                   "deployment":initial[role].deployment_fingerprint,
                   "metadata":offline.sha(json.dumps(initial[role].deployment_metadata,sort_keys=True,separators=(",",":")))}
             for role in ROLES}
    try:
        adapter.checkpoint(copy.deepcopy(journal))
        # All native backups verified before any editor or pointer update.
        for role in ROLES:
            check_gates(adapter,gates,plan)
            old=initial[role]
            verify_state(adapter,role,old,old.version,old.published,old.editor)
            journal[role]["phase"]="backup_attempt"
            adapter.checkpoint(copy.deepcopy(journal))
            v=adapter.create_version(role,"pre-release backup")
            require(type(v) is int and v>old.version,"invalid_backup_version")
            require(adapter.read_version(role,v)==old.editor,"backup_readback_failed")
            journal[role].update(backup=v,phase="backup_verified")
            adapter.checkpoint(copy.deepcopy(journal))
        # Stage all versions before switching any public deployment.
        for role in ROLES:
            check_gates(adapter,gates,plan)
            old=initial[role]
            verify_state(adapter,role,old,old.version,old.published,old.editor)
            journal[role]["phase"]="editor_attempt"
            adapter.checkpoint(copy.deepcopy(journal))
            adapter.put_editor(role,candidate[role])
            verify_state(adapter,role,old,old.version,old.published,candidate[role])
            journal[role]["phase"]="version_attempt"
            adapter.checkpoint(copy.deepcopy(journal))
            v=adapter.create_version(role,"reviewed candidate")
            require(type(v) is int and v>journal[role]["backup"],"invalid_release_version")
            require(adapter.read_version(role,v)==candidate[role],"release_readback_failed")
            journal[role].update(release=v,phase="stage_restore_attempt")
            adapter.checkpoint(copy.deepcopy(journal))
            check_gates(adapter,gates,plan)
            verify_state(adapter,role,old,old.version,old.published,candidate[role])
            require(adapter.read_version(role,journal[role]["backup"])==old.editor,"backup_unverified")
            adapter.put_editor(role,old.editor)
            verify_state(adapter,role,old,old.version,old.published,old.editor)
            journal[role]["phase"]="staged"
            adapter.checkpoint(copy.deepcopy(journal))
        for role in ROLES:
            old=initial[role]
            verify_state(adapter,role,old,old.version,old.published,old.editor)
        return {"status":"STAGED_AWAITING_PUBLICATION_APPROVAL","journal":journal}
    except Exception as exc:
        # Fixed safe categories only; no API response body, URL or traceback.
        allowed={"state_changed_before_mutation","checkpoint_identity_mismatch",
                 "live_write_not_authorized","stage_write_not_authorized",
                 "mutation_without_checkpoint","gate_not_independently_verified",
                 "observed_state_mismatch","unstable_observation",
                 "invalid_version_response","invalid_backup_version","backup_readback_failed",
                 "checkpoint_not_persisted","clearance_not_current","checkpoint_readback_failed",
                 "editor_response_mismatch","release_readback_failed","backup_unverified",
                 "deployment_read_disagreement","unexpected_checkpoint_history",
                 "redirect_blocked","project_read_not_allowed","mutation_forbidden"}
        reason=str(exc) if isinstance(exc,ValueError) and str(exc) in allowed else ""
        http_code=exc.code if isinstance(exc,urllib.error.HTTPError) and type(exc.code) is int and 400<=exc.code<=599 else None
        return {"status":"STOP_RECONCILE","journal":copy.deepcopy(journal),
                "diagnostic":{"kind":"http" if http_code else "timeout" if isinstance(exc,TimeoutError) else "validation" if isinstance(exc,ValueError) else "other",
                              "http":http_code,"reason":reason}}

def coordinated_publish(adapter,plan,sources,gates,journal):
    """Separate invocation, after actual authorization and OAuth checks.
    Reconcile every staged version, original backup and pointer before any switch.
    No automatic continuation of a partially published journal.
    """
    check_gates(adapter,gates,plan,publication=True)
    require(set(journal)==set(ROLES),"invalid_stage_journal")
    journal=copy.deepcopy(journal)
    initial={}
    candidate={}
    for role in ROLES:
        row=journal[role]
        require(row["phase"] in ("staged","published_verified"),"stage_incomplete")
        already=row["phase"]=="published_verified"
        s=adapter.observe(role)
        p=plan["projects"][role]
        require(s.project_fingerprint==row["project"] and
                s.deployment_fingerprint==row["deployment"]==TARGETS[role] and
                offline.sha(json.dumps(s.deployment_metadata,sort_keys=True,separators=(",",":")))==row["metadata"],
                "staged_target_changed")
        require(s.version==(row["release"] if already else p["version"]),"published_version_changed")
        original=adapter.read_version(role,p["version"])
        proposed=offline.prepare_project(role,p,original,original,p["version"],sources)
        backup=row["backup"]
        release=row["release"]
        require(type(backup) is int and type(release) is int and p["version"]<backup<release,"invalid_staged_versions")
        require(adapter.read_version(role,backup)==original,"backup_unverified")
        require(adapter.read_version(role,release)==proposed,"staged_version_drift")
        expected_source=proposed if already else original
        require(s.published==expected_source and s.editor==expected_source,"staged_sources_changed")
        initial[role]=s
        candidate[role]=proposed
    require(adapter.verify_publication(gates,copy.deepcopy(journal)),"publication_not_independently_verified")
    step="before_first_mutation"
    role="central"
    try:
        # Central first, then clients. Check the separate approval before each mutation.
        for role in ROLES:
            step="check_gates"
            check_gates(adapter,gates,plan,publication=True)
            step="verify_publication"
            require(adapter.verify_publication(gates,copy.deepcopy(journal)),"publication_not_independently_verified")
            old=initial[role]
            v=journal[role]["release"]
            if journal[role]["phase"]=="published_verified":
                step="verify_reconciled_pointer"
                verify_state(adapter,role,old,v,candidate[role],candidate[role])
                continue
            step="verify_baseline"
            verify_state(adapter,role,old,old.version,old.published,old.editor)
            step="verify_candidate"
            require(adapter.read_version(role,v)==candidate[role],"staged_version_drift")
            step="checkpoint_editor"
            journal[role]["phase"]="publish_editor_attempt"
            adapter.checkpoint(copy.deepcopy(journal))
            step="write_editor"
            adapter.put_editor(role,candidate[role])
            step="verify_editor"
            verify_state(adapter,role,old,old.version,old.published,candidate[role])
            step="checkpoint_pointer"
            journal[role]["phase"]="pointer_attempt"
            adapter.checkpoint(copy.deepcopy(journal))
            step="write_pointer"
            adapter.point_deployment(role,v)
            step="verify_pointer"
            verify_state(adapter,role,old,v,candidate[role],candidate[role])
            step="checkpoint_published"
            journal[role]["phase"]="published_verified"
            adapter.checkpoint(copy.deepcopy(journal))
        step="final_verification"
        check_gates(adapter,gates,plan,publication=True)
        for role in ROLES:
            verify_state(adapter,role,initial[role],journal[role]["release"],candidate[role],candidate[role])
        return {"status":"PUBLISHED_AWAITING_LIVE_CHECKS","journal":journal}
    except Exception as exc:
        # Fixed reasons, never print source, URL, credentials or response body.
        allowed={"gate_not_independently_verified","publication_not_independently_verified",
                 "observed_state_mismatch","staged_version_drift","publication_clearance_not_current",
                 "publication_checkpoint_not_persisted","live_write_not_authorized",
                 "publication_not_authorized","checkpoint_chain_mismatch","checkpoint_readback_failed",
                 "unexpected_checkpoint_history","journal_requires_reconciliation","wrong_journal",
                 "missing_revision","invalid_body","invalid_fields","invalid_phase","invalid_version",
                 "invalid_fingerprint","invalid_roles","invalid_version_order",
                 "state_changed_before_mutation","checkpoint_identity_mismatch","editor_response_mismatch",
                 "deployment_response_mismatch","publication_target_mismatch","publication_version_mismatch",
                 "unstable_observation","deployment_read_disagreement","redirect_blocked"}
        reason=str(exc) if isinstance(exc,ValueError) and str(exc) in allowed else ""
        code=exc.code if isinstance(exc,urllib.error.HTTPError) and 400<=exc.code<=599 else None
        return {"status":"STOP_RECONCILE","journal":copy.deepcopy(journal),
                "diagnostic":{"role":role,"step":step,"reason":reason,
                              "kind":"http" if code else "timeout" if isinstance(exc,TimeoutError) else "validation" if isinstance(exc,ValueError) else "other","http":code}}

def coordinated_recovery(adapter,plan,sources,gates,journal):
    """Explicit second operation. Must independently confirm absence of new
    business writes, preserved configuration and a maintenance window.
    All snapshots are classified before restoring anything. Unknown content,
    unknown pointers, unverified native backups or uncertain gates stop recovery.
    """
    check_gates(adapter,gates,plan)
    require(adapter.verify_recovery(gates),"recovery_not_independently_verified")
    journal=copy.deepcopy(journal)
    require(set(journal)==set(ROLES),"invalid_recovery_journal")
    observed={}
    originals={}
    for role in ROLES:
        row=journal[role]
        s=adapter.observe(role)
        require(s.project_fingerprint==row["project"] and
                s.deployment_fingerprint==row["deployment"]==TARGETS[role] and
                offline.sha(json.dumps(s.deployment_metadata,sort_keys=True,separators=(",",":")))==row["metadata"],
                "recovery_target_changed")
        p=plan["projects"][role]
        old=adapter.read_version(role,p["version"])
        expected_candidate=offline.prepare_project(role,p,old,old,p["version"],sources)
        backup=row["backup"]
        release=row["release"]
        if backup is not None:
            require(adapter.read_version(role,backup)==old,"backup_unverified")
        if release is not None:
            require(adapter.read_version(role,release)==expected_candidate,"release_unverified")
        require(s.editor in (old,expected_candidate),"unknown_editor")
        require((s.version==p["version"] and s.published==old) or
                (release is not None and s.version==release and s.published==expected_candidate),
                "unknown_deployment")
        if s.editor!=old or s.version!=p["version"]:
            require(backup is not None,"backup_missing")
        observed[role]=s
        originals[role]=old
    try:
        for role in reversed(ROLES):
            check_gates(adapter,gates,plan)
            require(adapter.verify_recovery(gates),"recovery_not_independently_verified")
            s=observed[role]
            old=originals[role]
            ver=plan["projects"][role]["version"]
            verify_state(adapter,role,s,s.version,s.published,s.editor)
            if s.version!=ver:
                journal[role]["phase"]="recovery_pointer_attempt"
                adapter.checkpoint(copy.deepcopy(journal))
                adapter.point_deployment(role,ver)
                verify_state(adapter,role,s,ver,old,s.editor)
            if s.editor!=old:
                journal[role]["phase"]="recovery_editor_attempt"
                adapter.checkpoint(copy.deepcopy(journal))
                adapter.put_editor(role,old)
            verify_state(adapter,role,s,ver,old,old)
            journal[role]["phase"]="recovered_verified"
            adapter.checkpoint(copy.deepcopy(journal))
        return "RECOVERED_AWAITING_LIVE_CHECKS"
    except Exception:
        return "STOP_RECONCILE"
