#!/usr/bin/env python3
"""scene_hash.py: cache key for a scene = hash of its source files, style files and fixture.

Usage: python3 scripts/scene_hash.py --root <repo> --files a.tsx:12 b.css ... [--fixture fixtures/x.json]
Prints the hash. `path:line` references are reduced to the path. Missing files are hashed as "missing:<path>",
so a deleted source changes the key too.
"""
import argparse
import hashlib
from pathlib import Path


def scene_hash(root, files, fixture=None):
    h = hashlib.sha256()
    for f in sorted({f.split(":")[0] for f in files}):
        p = Path(root, f)
        h.update(f.encode())
        h.update(p.read_bytes() if p.is_file() else b"missing:" + f.encode())
    if fixture:
        p = Path(fixture)
        h.update(p.read_bytes() if p.is_file() else b"missing-fixture")
    return h.hexdigest()[:16]


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--root", required=True)
    ap.add_argument("--files", nargs="+", required=True)
    ap.add_argument("--fixture")
    a = ap.parse_args()
    print(scene_hash(a.root, a.files, a.fixture))
