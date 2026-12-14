"""Assemble distinct TEST deployment and HEAD candidates without exporting live sources.
Pure planning only: no API, credentials, or deployment entrypoint.
"""
import subprocess
import json
import hashlib

BASE_REF="e029e326cabf073aef7b922f4e4760fc2197a744"
PATCH_REF="f1da2a0db1e3fbb886fab6edbbc8e1fafb60de11"
BASE_DIGEST="5f01c93663520bcbd61eca145f934a4d21c2c4a205a97f3a478dce224e85c7ae"
MANIFEST=("appsscript","JSON")
REPLACE={
 ("Codice","SERVER_JS"):"backend/PonteArchivioPrivatoTest.gs",
 ("NotifichePonteTest","SERVER_JS"):"backend/NotifichePonteTest.gs",
}
ADD={
 ("ManutenzioneNotificheTest","SERVER_JS"):"backend/ManutenzioneNotificheTest.gs",
 ("ControlloManutenzioneTest","SERVER_JS"):"backend/ControlloManutenzioneTest.gs",
}

def require(ok,code):
    if not ok:raise ValueError(code)

def norm(source):
    return source.replace("\r\n","\n").rstrip("\n")

def digest(files):
    return hashlib.sha256(json.dumps(sorted((n,t,s) for (n,t),s in files.items()),ensure_ascii=False,separators=(",",":")).encode()).hexdigest()

def changes(a,b):
    return {k for k in a.keys()|b.keys() if a.get(k)!=b.get(k)}

def source(ref,path):
    return subprocess.check_output(["git","show",ref+":"+path]).decode("utf-8")

def assemble(published,editor,*,read=source,expected_digest=BASE_DIGEST):
    require(digest(published)==expected_digest,"published_baseline_mismatch")
    require(MANIFEST in published and MANIFEST in editor,"manifest_missing")
    json.loads(published[MANIFEST]);json.loads(editor[MANIFEST])
    delta=changes(published,editor)
    require(len(delta)==3 and MANIFEST in delta and all(k[1]=="SERVER_JS" for k in delta-{MANIFEST}),"unreviewed_editor_delta_changed")
    require(not(delta & (REPLACE.keys()|ADD.keys())),"maintenance_unit_drift")
    patch={}
    for k,path in REPLACE.items():
        require(k in published and k in editor and published[k]==editor[k],"maintenance_unit_drift")
        require(norm(published[k])==norm(read(BASE_REF,path)),"source_reference_mismatch")
        patch[k]=read(PATCH_REF,path)
    for k,path in ADD.items():
        require(k not in published and k not in editor,"new_unit_collision")
        patch[k]=read(PATCH_REF,path)
    candidate={**published,**patch}
    head_candidate={**editor,**patch}
    require(changes(published,candidate)==set(patch) and changes(editor,head_candidate)==set(patch),"unexpected_patch_diff")
    require(changes(candidate,head_candidate)==delta,"editor_changes_not_preserved")
    require(candidate[MANIFEST]==published[MANIFEST] and head_candidate[MANIFEST]==editor[MANIFEST],"manifest_not_preserved")
    # Keep both variants private. Never publish head_candidate as the web version.
    # This is not permission to write HEAD or install the bootstrap.
    return candidate,head_candidate
