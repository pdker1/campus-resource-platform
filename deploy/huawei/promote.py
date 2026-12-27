#!/usr/bin/env python3
"""Pull a successful push from GitHub. Run this reviewed controller outside candidate checkouts."""
import argparse
import fcntl
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
from urllib.parse import quote
import zipfile

import bundle
from configure import BASE
from release import write_state

REPO = "pdker1/campus-resource-platform"
WORKFLOW = "campus-delivery.yml"
URL = f"https://github.com/{REPO}.git"
DEFAULT_BRANCH = "feature/huawei-cloud-deploy"
SHA256 = r"[0-9a-f]{64}"


def api(path, output=None):
    # Don't put credentials or signed download URLs in the log or command line.
    result = subprocess.run(["gh", "api", f"repos/{REPO}/{path}"], check=True, timeout=300,
                            stdout=output or subprocess.PIPE, stderr=subprocess.DEVNULL)
    if output is None:
        return json.loads(result.stdout)


def eligible(branch, pin):
    encoded = quote(branch, safe="")
    ref = api(f"branches/{encoded}")
    rev = ref["commit"]["sha"]
    if ref["name"] != branch or not bundle.SHA.fullmatch(rev):
        raise ValueError("Invalid branch response")
    if pin:
        if rev != pin:
            raise ValueError("Deployment branch moved beyond the approved commit")
    else:
        required = ref.get("protection", {}).get("required_status_checks", {})
        if (not ref["protected"] or required.get("enforcement_level", "off") == "off"
                or not {"verify", "deploy-test"}.issubset(required.get("contexts", []))):
            raise ValueError("Specify a reviewed --pin or require both checks on the branch")
    runs = api(f"actions/runs?event=push&branch={encoded}&head_sha={rev}&per_page=100")
    candidates = [r for r in runs["workflow_runs"] if r["path"] == ".github/workflows/" + WORKFLOW]
    if not candidates:
        return None
    run = max(candidates, key=lambda item: int(item["id"]))
    if (run["event"] != "push" or run["head_sha"] != rev or run["head_branch"] != branch
            or run["head_repository"]["full_name"] != REPO):
        raise ValueError("Workflow, repository or revision mismatch")
    if run["status"] != "completed":
        return None
    if run["conclusion"] != "success":
        raise ValueError("The latest push did not pass CI")
    return rev, int(run["id"]), int(run["run_attempt"])


def artifact(rev, run, attempt):
    jobs = api(f"actions/runs/{run}/attempts/{attempt}/jobs")
    if (jobs["total_count"] != 2 or {j["name"] for j in jobs["jobs"]} != {"verify", "deploy-test"}
            or any(j["conclusion"] != "success" or j["head_sha"] != rev for j in jobs["jobs"])):
        raise ValueError("Require both successful jobs for the same SHA and attempt. Rerun all jobs.")
    files = api(f"actions/runs/{run}/artifacts?per_page=100")
    prefix = f"campus-{rev}-{attempt}-"
    matches = [a for a in files["artifacts"] if a["name"].startswith(prefix)]
    if len(matches) != 1 or matches[0]["expired"]:
        raise ValueError("Missing, expired or ambiguous release bundle")
    item = matches[0]
    manifest = item["name"][len(prefix):]
    if not re.fullmatch(SHA256, manifest) or not re.fullmatch("sha256:" + SHA256, item.get("digest") or ""):
        raise ValueError("Incomplete release digests")
    return int(item["id"]), item["digest"][7:], manifest


def extract(archive, directory, expected):
    if bundle.digest(archive) != expected:
        raise ValueError("Unexpected GitHub archive digest")
    directory.mkdir()
    with zipfile.ZipFile(archive) as source:
        if sum(item.file_size for item in source.infolist()) > 256 * 1024 * 1024:
            raise ValueError("Oversized release")
        for entry in source.infolist():
            name = entry.filename
            if entry.is_dir():
                continue
            if name != "manifest.json" and not bundle.allowed(name):
                raise ValueError("Unexpected path in release archive")
            dest = directory / name
            dest.parent.mkdir(parents=True, exist_ok=True)
            with source.open(entry) as src, dest.open("xb") as dst:
                shutil.copyfileobj(src, dst)


def checkout(path, branch, rev, tag):
    if path.exists():
        return prepare(path, branch, rev, tag)
    with tempfile.TemporaryDirectory(dir=path.parent) as scratch:
        candidate = Path(scratch) / "source"
        prepare(candidate, branch, rev, tag)
        candidate.rename(path)


def prepare(path, branch, rev, tag):
    def git(*args, capture=False):
        return subprocess.run(["git", "-c", "core.hooksPath=/dev/null", "-c", "credential.helper=",
                               "-c", "credential.helper=!gh auth git-credential", *args],
                              cwd=path, env={**os.environ, "GIT_TERMINAL_PROMPT": "0"}, check=True,
                              timeout=120, text=True, stdout=subprocess.PIPE if capture else None).stdout
    if not path.exists():
        path.mkdir(mode=0o700)
        git("init", "--template=", "--quiet")
        git("fetch", "--no-tags", "--depth=1", URL, "refs/heads/" + branch)
        # The private checkout root is 0700. The mysql and verify containers
        # nevertheless need to read the individual bind mounts as non-root.
        mask = os.umask(0o022)
        try:
            git("checkout", "--quiet", "--detach", "FETCH_HEAD")
        finally:
            os.umask(mask)
    if git("rev-parse", "HEAD", capture=True).strip() != rev or git("status", "--porcelain", capture=True):
        raise ValueError("Expected clean deployment checkout at the selected SHA")
    if tag:
        name = "refs/tags/" + tag
        git("fetch", "--no-tags", "--depth=1", URL, name + ":" + name)
        if git("rev-parse", name + "^{commit}", capture=True).strip() != rev:
            raise ValueError("Production tag does not identify the tested revision")


def promote(target, branch, pin, tag, tested=None):
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_./-]*", branch) or ".." in branch:
        raise ValueError("Invalid branch")
    if target == "production":
        if (not pin or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]*", tag or "")
                or not re.fullmatch(SHA256, tested or "") or not sys.stdin.isatty()):
            raise ValueError("Production requires --pin, --tag, --tested and interactive approval")
    elif target != "test" or tag or tested:
        raise ValueError("Only test can follow a branch automatically")
    root = BASE / target
    attempt_file = root / "last-push.json"
    with (root / "pull.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        selected = eligible(branch, pin)
        if not selected:
            print("Awaiting push verification")
            return
        rev, run, attempt = selected
        if attempt_file.exists():
            last = json.loads(attempt_file.read_text())
            if (run, attempt) <= (last["run"], last["attempt"]):
                if last.get("result") != "verified":
                    raise ValueError("Previous deployment interrupted. Investigate before rerunning all jobs.")
                print("Already processed this or a newer run")
                return
        ident, digest, manifest = artifact(*selected)
        if tested and tested != manifest:
            raise ValueError("Manifest differs from the approved test release")
        # A full rerun can produce a new JAR digest at the same commit.
        # Keep each source / bundle pair available for investigation and rollback.
        path = root / "sources" / f"{rev}-{manifest}"
        path.parent.mkdir(exist_ok=True)
        checkout(path, branch, rev, tag)
        output = path / ".run/ci-release"
        if not output.exists():
            with tempfile.TemporaryDirectory(dir=root) as tmp:
                archive = Path(tmp) / "release.zip"
                with archive.open("xb") as stream:
                    api(f"actions/artifacts/{ident}/zip", stream)
                folder = Path(tmp) / "bundle"
                extract(archive, folder, digest)
                bundle.verify(folder, rev, manifest)
                output.parent.mkdir(exist_ok=True)
                folder.rename(output)
        bundle.verify(output, rev, manifest)
        if eligible(branch, pin) != selected:
            raise ValueError("Branch or workflow changed while downloading")
        record = {"commit": rev, "branch": branch, "run": run, "attempt": attempt, "artifact": ident,
                  "manifest": manifest, "tag": tag, "result": "started"}
        print(f"Verified CI https://github.com/{REPO}/actions/runs/{run} attempt {attempt}", flush=True)
        print("Deploying", target, rev, manifest, flush=True)
        if target == "test":
            write_state(attempt_file, record)
        elif input(f"Review {tag}, {rev} and {manifest}. Type the production tag to proceed: ") != tag:
            raise ValueError("Production bundle approval declined")
        env = {k: os.environ[k] for k in ("HOME", "PATH", "LANG", "DOCKER_CONFIG") if k in os.environ}
        subprocess.run([sys.executable, "-B", "deploy/huawei/release.py", target, "deploy", rev,
                        "--manifest", manifest], cwd=path, check=True, env=env)
        write_state(attempt_file, {**record, "result": "verified"})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("target", choices=("test", "production"))
    parser.add_argument("--branch", default=DEFAULT_BRANCH)
    parser.add_argument("--pin", help="Only this exact, previously reviewed SHA may be released")
    parser.add_argument("--tag", help="Reviewed Git tag for manual production release")
    parser.add_argument("--tested", help="SHA-256 from the verified test host's release.json")
    args = parser.parse_args()
    if args.pin is not None and not bundle.SHA.fullmatch(args.pin):
        parser.error("Invalid --pin")
    os.umask(0o077)
    promote(args.target, args.branch, args.pin, args.tag, args.tested)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError, zipfile.BadZipFile) as exc:
        sys.exit(f"Promotion stopped: {exc}")
