"""Counts the fields of listing.md against Google Play's limits: python3 store-listing/check.py"""
import pathlib
import re
import sys

LIMITS = {
    "App name": 30,
    "Short description": 80,
    "Full description": 4000,
    "en-GB": 500,
}

text = (pathlib.Path(__file__).parent / "listing.md").read_text(encoding="utf-8")
ok = True
for name, limit in LIMITS.items():
    m = re.search(rf"^#+ {re.escape(name)}[^\n]*\n(.*?)(?=\n#|\Z)", text, re.S | re.M)
    if not m:
        print(f"{name}: not found")
        ok = False
        continue
    # The value is the first paragraph block; notes in parentheses after a blank line are not part of it.
    body = m.group(1).strip()
    if name in ("App name", "Short description"):
        body = body.split("\n\n")[0].strip()
    n = len(body)
    flag = "OK" if n <= limit else "TOO LONG"
    ok &= n <= limit
    print(f"{name}: {n}/{limit} {flag}")
sys.exit(0 if ok else 1)
