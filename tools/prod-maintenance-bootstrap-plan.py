"""Offline single-project bootstrap and selective recovery rehearsal.
No live entrypoint, credentials or implicit authorization. Injected adapter only.
Native version 7 is the verified rollback source; manifest is preserved exactly.
"""
import copy
import importlib.util
import json
from pathlib import Path
import subprocess
import sys
import re

ROOT=Path(__file__).resolve().parents[1]
def load(name,file):
    spec=importlib.util.spec_from_file_location(name,ROOT/"tools"/file)
    m=importlib.util.module_from_spec(spec);sys.modules[name]=m;spec.loader.exec_module(m);return m
e=load("prod_boot_engine","promotion-release-engine.py")
o=e.offline
require=e.require
BASE=7
BASE_DIGEST="d1eaa462cb6da51c70585697f1e6cf24125d4a99f73fb5f7dfd216c3400e39a1"
PIN=e.TARGETS["central"]
MANIFEST=("appsscript","JSON")
REPLACE={("Codice","SERVER_JS"):"bridge",("NotifichePonteTest","SERVER_JS"):"sender"}
ADD={("ManutenzioneNotificheProd","SERVER_JS"):"gate",("ControlloManutenzioneProd","SERVER_JS"):"remote"}
def generated():
    cmd="const c=require('./tools/prod-notification-maintenance-candidate.cjs').candidate();process.stdout.write(JSON.stringify(c));"
    return json.loads(subprocess.check_output(["node","-e",cmd],cwd=ROOT))
def assemble_exact(base,c):
    require(len(base)==17 and MANIFEST in base,"unexpected_baseline_units")
    require(set(REPLACE)<=set(base) and not set(ADD)&set(base),"patch_mapping_mismatch")
    for k,n in REPLACE.items():
        require(base[k]==c["original"][n],"original_unit_mismatch")
    out=dict(base)
    for k,n in (REPLACE|ADD).items():out[k]=c[n]
    require(len(out)==19 and out[MANIFEST]==base[MANIFEST],"manifest_or_count_drift")
    require({k for k in out if base.get(k)!=out[k]}==set(REPLACE)|set(ADD),"unapproved_change")
    return out
def materialize(snapshot,native):
    require(snapshot.version==BASE and snapshot.deployment_fingerprint==PIN,"baseline_target_mismatch")
    require(snapshot.editor==snapshot.published==native and o.digest(native)==BASE_DIGEST,"baseline_source_drift")
    o.validate_manifest("central",native[MANIFEST])
    return assemble_exact(native,generated())
def exact(s,initial,version,published,editor):
    return e.expected(s,initial,version,published,editor)
def checkpoint_row(phase,initial,wanted,version):
    return {"phase":phase,"role":"central","base":BASE,"release":version,
            "project":initial.project_fingerprint,"deployment":initial.deployment_fingerprint,
            "metadata":o.sha(json.dumps(initial.deployment_metadata,sort_keys=True,separators=(",",":"))),
            "baseline":o.digest(initial.published),"candidate":o.digest(wanted)}
def guard(permit,checkpoint,row):
    require(permit(copy.deepcopy(row)) is True,"clearance_not_current")
    require(checkpoint(copy.deepcopy(row)) is True,"checkpoint_not_persisted")
    require(permit(copy.deepcopy(row)) is True,"clearance_changed_after_checkpoint")
def observed(adapter,initial,version,published,editor):
    snap=adapter.observe("central")
    require(exact(snap,initial,version,published,editor),"observed_state_mismatch")
    return snap
def install(adapter,initial,wanted,*,permit,checkpoint):
    """Three mutations only. No automatic retry or rollback on an exception.
    Adapter and permit must independently enforce scope and authorization.
    """
    base=initial.published
    require(initial.version==BASE and initial.deployment_fingerprint==PIN and initial.editor==base,"invalid_baseline")
    require(wanted==materialize(initial,adapter.read_version("central",BASE)),"candidate_mismatch")
    observed(adapter,initial,BASE,base,base)
    guard(permit,checkpoint,checkpoint_row("editor_attempt",initial,wanted,None))
    observed(adapter,initial,BASE,base,base)
    require(permit(checkpoint_row("editor_attempt",initial,wanted,None)) is True,"clearance_not_current")
    adapter.put_editor("central",wanted)
    observed(adapter,initial,BASE,base,wanted)
    guard(permit,checkpoint,checkpoint_row("version_attempt",initial,wanted,None))
    observed(adapter,initial,BASE,base,wanted)
    require(permit(checkpoint_row("version_attempt",initial,wanted,None)) is True,"clearance_not_current")
    version=adapter.create_version("central","reviewed candidate")
    require(type(version) is int and version>BASE and adapter.read_version("central",version)==wanted,"candidate_version_unverified")
    observed(adapter,initial,BASE,base,wanted)
    guard(permit,checkpoint,checkpoint_row("pointer_attempt",initial,wanted,version))
    observed(adapter,initial,BASE,base,wanted)
    require(permit(checkpoint_row("pointer_attempt",initial,wanted,version)) is True,"clearance_not_current")
    adapter.point_deployment("central",version)
    observed(adapter,initial,version,wanted,wanted)
    require(adapter.read_version("central",BASE)==base and adapter.read_version("central",version)==wanted,"native_version_drift")
    guard(permit,checkpoint,checkpoint_row("published_verified",initial,wanted,version))
    return version
def classify(initial,wanted,current,version=None):
    """Read-only classification. A lost response without known version is not replayed."""
    base=initial.published
    if exact(current,initial,BASE,base,base):return "BASELINE"
    if exact(current,initial,BASE,base,wanted):return "EDITOR_CANDIDATE"
    if type(version) is int and version>BASE and exact(current,initial,version,wanted,wanted):return "PUBLISHED_CANDIDATE"
    return "UNKNOWN_STOP"
def recover(adapter,initial,wanted,version,*,permit,checkpoint):
    """Separately authorized recovery only after actual state reconciliation.
    Restore HEAD first (trigger must be quiescent), then original web pointer.
    Do not delete the candidate native version or touch properties/trigger/data.
    """
    base=initial.published
    require(wanted==assemble_exact(base,generated()),"candidate_mismatch")
    require(adapter.read_version("central",BASE)==base,"native_backup_mismatch")
    current=adapter.observe("central")
    state=classify(initial,wanted,current,version)
    require(state in ("EDITOR_CANDIDATE","PUBLISHED_CANDIDATE"),"recovery_state_not_confirmed")
    active=current.version
    published=current.published
    if state=="PUBLISHED_CANDIDATE":
        require(adapter.read_version("central",version)==wanted,"candidate_version_unverified")
    guard(permit,checkpoint,checkpoint_row("recovery_editor_attempt",initial,wanted,version))
    observed(adapter,initial,active,published,wanted)
    require(permit(checkpoint_row("recovery_editor_attempt",initial,wanted,version)) is True,"clearance_not_current")
    adapter.put_editor("central",base)
    observed(adapter,initial,active,published,base)
    if active!=BASE:
        guard(permit,checkpoint,checkpoint_row("recovery_pointer_attempt",initial,wanted,version))
        observed(adapter,initial,active,published,base)
        require(permit(checkpoint_row("recovery_pointer_attempt",initial,wanted,version)) is True,"clearance_not_current")
        adapter.point_deployment("central",BASE)
    observed(adapter,initial,BASE,base,base)
    guard(permit,checkpoint,checkpoint_row("recovered_verified",initial,wanted,version))
    return "RECOVERED"
