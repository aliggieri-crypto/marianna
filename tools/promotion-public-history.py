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
    reference=pathlib.Path("promotion-candidate/admin/ValidazioneEconomica.gs")
    assert digest(reference.read_bytes())==TARGETS["admin_extra"]
    print("RECOVERED ValidazioneEconomica.gs; owner supplied source matches recorded fingerprint",flush=True)
    print("All five previously unmapped baselines verified; no live source access.",flush=True)
if __name__=="__main__":main()
