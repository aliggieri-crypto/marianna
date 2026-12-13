"""Validate existing TEST links without logging credentials or navigating supplied URLs."""
import re
from urllib.parse import urlsplit

def parse_link(value, base):
    value = value.strip()
    if not value:
        return "missing", None
    try:
        p, expected = urlsplit(value), urlsplit(base)
    except ValueError:
        return "malformed_url", None
    if p.scheme != "https" or p.netloc != expected.netloc:
        return "wrong_host_or_scheme", None
    if p.path != expected.path:
        return "wrong_deployment_path", None
    if not p.fragment:
        return "missing_access_fragment", None
    if not re.fullmatch(r"accesso=[a-f0-9]{64}", p.fragment):
        return "invalid_access_fragment", None
    # Never forward the supplied query or URL. Caller reconstructs the pinned TEST URL.
    return "format_ok", p.fragment[len("accesso="):]

def self_test():
    base = "https://script.google.com/macros/s/synthetic_TEST/exec"
    suffix = "#accesso=" + "a"*64
    for value, expected in [
        ("", "missing"),
        (base+suffix, "format_ok"),
        (" "+base+"?profilo=sara"+suffix+" ", "format_ok"),
        (base+"?verifica=35"+suffix, "format_ok"),
        (base.replace("synthetic_TEST","other")+suffix,"wrong_deployment_path"),
        (base.replace("https:","http:")+suffix,"wrong_host_or_scheme"),
        (base.replace("script.google.com","example.invalid")+suffix,"wrong_host_or_scheme"),
        (base,"missing_access_fragment"),
        (base+"#accesso=bad","invalid_access_fragment"),
        (base+suffix+"&x=1","invalid_access_fragment"),
        ("a"*64,"wrong_host_or_scheme"),
    ]:
        status, token = parse_link(value,base)
        assert status == expected
        assert (token == "a"*64) if expected=="format_ok" else token is None
    print("Link parser synthetic checks passed.",flush=True)

if __name__ == "__main__":
    self_test()
