"""Find only public Git source blobs matching already recorded fingerprints.
No Google API, credentials, private source reads, execution or deployment.
"""
import hashlib
import pathlib
import subprocess
import re
import sys
TARGETS={
 "Admin.html":"2f09a327f6c5baf157ed9618acb7183c2a26b2b12077a78753e31302963b0f2b",
 "PonteAdminClientTest.gs":"d5be029b4d9a66056a9ba86fe05d7384ab80f7a4f0a5084afb282e6478675db3",
 "ArchivioAdminMultiTest.gs":"3710303cc7dbea9bfbf541c1102ab7b9ce3d8422e447a6aa03b19e61ac71f7aa",
 "ArchivioCorrezioniTest.gs":"69a1b3baa34bd57d37f0f35c641d02ce195d448e5eb138417af5fac5c6c99273",
 "admin_extra":"a67233e02a884b95a2cdf42764247adff7fe6ae4c7cd7b742f9353dfe7b383b5",
}
RECOVERED="0733a6ab6744950bc098f8dcc275f91772e4523f"
def digest(data):
    return hashlib.sha256(data.decode("utf-8").replace("\r\n","\n").rstrip("\n").encode()).hexdigest()
def git(*args):
    return subprocess.check_output(["git",*args])
def main():
    assert digest(b"abc\n")=="ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    for name in TARGETS:
        if name=="admin_extra":continue
        assert digest(git("show",RECOVERED+":backend/"+name))==TARGETS[name]
        print("RECOVERED",name,RECOVERED,flush=True)
    found=[]
    # Enumerate reachable text blobs of all checked-out public branch histories.
    objs=git("rev-list","--all","--objects").decode("utf-8",errors="replace").splitlines()
    blobs=[]
    for row in objs:
        p=row.split(" ",1)
        if len(p)==2 and re.fullmatch(r"[a-f0-9]{40}",p[0]) and pathlib.PurePosixPath(p[1]).suffix.lower() in (".gs",".js",".html",".json",".cjs",".py",".yml",".yaml",".txt",".md"):
            blobs.append(p)
    with subprocess.Popen(["git","cat-file","--batch"],stdin=subprocess.PIPE,stdout=subprocess.PIPE) as proc:
        for sha,path in blobs:
            proc.stdin.write((sha+"\n").encode());proc.stdin.flush()
            h=proc.stdout.readline().decode().strip().split()
            if len(h)!=3 or h[1]!="blob":raise ValueError("unexpected_git_object")
            size=int(h[2])
            raw=proc.stdout.read(size)
            if proc.stdout.read(1)!=b"\n":raise ValueError("invalid_git_object")
            if size>2_000_000:continue
            try:d=digest(raw)
            except UnicodeDecodeError:continue
            if d==TARGETS["admin_extra"]:
                found.append((sha,path))
                print("EXTRA_PUBLIC_MATCH",sha,path,flush=True)
        proc.stdin.close()
        if proc.wait()!=0:raise ValueError("git_read_failed")
    print("PUBLIC_HISTORY",len(blobs),"text blobs; extra matches",len(found),flush=True)
    if not found:print("EXTRA_UNRESOLVED: preserve existing live file unchanged; no release approval.",flush=True)
    print("Four known baselines verified; no live source access.",flush=True)
if __name__=="__main__":main()
