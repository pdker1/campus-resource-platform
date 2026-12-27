"""Inventory the portable application files. Never package the checkout or service.env."""
import hashlib
import json
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[2]
OUTPUT = ROOT / ".run/ci-release"
REQUIRED = {"server/app.jar", "workflow/app.jar", "web/index.html"}
SHA = re.compile(r"[0-9a-f]{40}")


def digest(path):
    hasher = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            hasher.update(block)
    return hasher.hexdigest()


def allowed(name):
    return name in REQUIRED or bool(re.fullmatch(r"web/assets/[A-Za-z0-9_-][A-Za-z0-9._-]*", name))


def inventory(folder, rev):
    if folder.is_symlink() or not SHA.fullmatch(rev):
        raise ValueError("Expected a release directory and a full Git revision")
    files = {}
    for path in sorted(folder.rglob("*")):
        name = path.relative_to(folder).as_posix()
        if path.is_symlink():
            raise ValueError("Linked paths cannot be released")
        if path.is_dir() or name == "manifest.json":
            continue
        if not allowed(name) or not path.is_file() or not path.stat().st_size:
            raise ValueError("Unexpected or empty file in release")
        files[name] = digest(path)
    if not REQUIRED.issubset(files) or not any(k.endswith(".js") for k in files):
        raise ValueError("Missing application files")
    return {"commit": rev, "sha256": files}


def write(folder, rev):
    path = folder / "manifest.json"
    data = inventory(folder, rev)
    with path.open("x") as out:
        json.dump(data, out, indent=2, sort_keys=True)
        out.write("\n")
    return digest(path)


def verify(folder, rev, expected):
    path = folder / "manifest.json"
    if not re.fullmatch(r"[a-f0-9]{64}", expected) or digest(path) != expected:
        raise ValueError("Incorrect manifest digest")
    if inventory(folder, rev) != json.loads(path.read_text()):
        raise ValueError("Release files or source revision changed")
    print("Verified application manifest", rev, expected)
