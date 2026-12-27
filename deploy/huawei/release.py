#!/usr/bin/env python3
"""Serialized local Docker releases. Run on the destination host as the deploy user."""
import argparse
import fcntl
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request

import bundle
from configure import BASE, TARGETS

ROOT = Path(__file__).resolve().parents[2]
HERE = ROOT / "deploy/huawei"
IMAGES = ("m1", "workflow", "web", "migrate")
APPS = ("m1", "workflow", "web")
SHA = re.compile(r"[0-9a-f]{40}")


def execute(*args, capture=False, env=None):
    proc = subprocess.run(args, cwd=ROOT, check=True, env=env, text=True,
                          stdout=subprocess.PIPE if capture else None)
    return proc.stdout.strip() if capture else None


def config_for(target, file):
    if file.is_symlink() or file.stat().st_uid != os.getuid() or file.stat().st_mode & 0o077:
        raise ValueError("Expected a private service.env owned by the deploy user")
    values = {}
    for line in file.read_text().splitlines():
        key, sep, value = line.partition("=")
        if not sep or key in values or not re.fullmatch(r"[A-Z0-9_]+", key):
            raise ValueError("Invalid service.env entry")
        values[key] = value
    if values.get("CAMPUS_ENV") != target or values.get("WEB_PORT") != str(TARGETS[target]):
        raise ValueError("Environment or port does not match selected target")
    for key in ("MYSQL_ROOT_PASSWORD", "M1_PASSWORD", "WORKFLOW_PASSWORD",
                "CACHE_PASSWORD", "SERVICE_TOKEN", "ADMIN_PASSWORD"):
        if not re.fullmatch(r"[A-Za-z0-9]{32,64}", values.get(key, "")):
            raise ValueError(f"Invalid {key} in service.env")
    return values


def compose(target, rev, *args, capture=False, packaged=False):
    if not SHA.fullmatch(rev):
        raise ValueError("Expected the complete Git commit ID")
    envfile = BASE / target / "service.env"
    config_for(target, envfile)
    # Shell variables take precedence over --env-file in Compose. Never inherit
    # endpoint overrides, project names, credentials or another target's settings.
    env = {k: os.environ[k] for k in ("PATH", "HOME", "LANG", "DOCKER_CONFIG") if k in os.environ}
    env["REVISION"] = rev
    env["BUILD_MODE"] = "ci" if packaged else "local"
    env["COMPOSE_DISABLE_ENV_FILE"] = "1"
    return execute("docker", "compose", "-p", "campus-hw-" + target,
                   "--env-file", str(envfile), "-f", str(HERE / "compose.yaml"),
                   "--profile", "tools", *args, env=env, capture=capture)


def read_images(target, rev):
    identities = {}
    for name in IMAGES:
        ref = f"campus-hw-{target}-{name}:{rev}"
        result = execute("docker", "image", "inspect", "--format",
                         '{{.Id}} {{index .Config.Labels "org.opencontainers.image.revision"}}',
                         ref, capture=True).split()
        if len(result) != 2 or result[1] != rev:
            raise ValueError(f"{name} image does not match the selected revision")
        identities[name] = result[0]
    return identities


def require_images(target, receipt):
    if read_images(target, receipt["commit"]) != receipt["images"]:
        raise ValueError("A retained image has changed. Refusing to continue.")


def check_http(target, rev, port=None):
    base = "http://127.0.0.1:" + str(port or TARGETS[target])
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    for path, status in (("/__delivery/version", 200), ("/login", 200),
                         ("/internal/v1/rooms", 404), ("/actuator/health", 404),
                         ("/api/v1/auth/me", 401), ("/api/v1/workflow/repairs", 401),
                         ("/api/v1/workflow/classroom-applications", 401)):
        try:
            response = opener.open(base + path, timeout=10)
        except urllib.error.HTTPError as err:
            response = err
        with response:
            if response.status != status or response.url != base + path:
                raise ValueError(f"Unexpected HTTP status for {path}: {response.status}")
            data = response.read()
            if path == "/__delivery/version" and json.loads(data).get("commit") != rev:
                raise ValueError("Wrong running version")
            if path == "/login" and b'id="app"' not in data:
                raise ValueError("SPA entry missing")
            if status == 401 and json.loads(data).get("code") != 10002:
                raise ValueError(f"Unexpected authentication response for {path}")


def activate(target, receipt):
    rev = receipt["commit"]
    require_images(target, receipt)
    compose(target, rev, "up", "-d", "--wait", "--wait-timeout", "210",
            "--no-build", "--no-deps", "--force-recreate", *APPS)
    verify_running(target, receipt)


def verify_running(target, receipt):
    rev = receipt["commit"]
    for name in APPS:
        container = compose(target, rev, "ps", "-q", name, capture=True)
        running = execute("docker", "inspect", "--format", "{{.Image}} {{.State.Health.Status}}",
                          container, capture=True)
        if running != receipt["images"][name] + " healthy":
            raise ValueError("Unexpected running image for " + name)
    check_http(target, rev)


def confirm(target, action, rev):
    if target == "test":
        return
    if not sys.stdin.isatty():
        raise ValueError("Production requires interactive approval")
    tags = execute("git", "tag", "--points-at", rev, capture=True)
    if not tags:
        raise ValueError("Production needs a reviewed, tagged commit")
    print("Target tags:", tags)
    expected = f"{action} production {rev}"
    if input(f"Confirm with {expected}\n> ") != expected:
        raise ValueError("Approval declined")


def write_state(file, data):
    tmp = file.with_suffix(".new")
    tmp.write_text(json.dumps(data, indent=2) + "\n")
    tmp.replace(file)


def release(target, action, requested, state_file, manifest=None):
    state = json.loads(state_file.read_text()) if state_file.exists() else {}
    current = state.get("current")
    pending = state.get("pending")
    if action == "status":
        if pending:
            raise ValueError("Unverified deployment " + pending["commit"] + ". Retry or roll back.")
        if not current:
            raise ValueError("No verified release")
        rev = current["commit"]
        require_images(target, current)
        verify_running(target, current)
        compose(target, rev, "ps")
        print("Verified", target, rev)
        return

    if action == "rollback":
        if state.get("phase") == "migrating":
            raise ValueError("Interrupted database work. Finish the migration before switching images.")
        candidate = current if pending else state.get("previous")
        if not candidate or not current or candidate["commit"] != requested:
            raise ValueError("Rollback requires the exact last eligible verified commit")
        rev = candidate["commit"]
        confirm(target, action, rev)
        require_images(target, candidate)
        # A rollback is read-only at the database layer. Reject an incompatible
        # migration before changing any container.
        compose(target, rev, "run", "--rm", "--no-deps", "-T", "migrate", "status")
    else:
        rev = execute("git", "rev-parse", "HEAD", capture=True)
        if requested != rev or execute("git", "status", "--porcelain", capture=True):
            raise ValueError("Use a clean checkout of the requested Git revision")
        if state.get("phase") == "migrating" and pending["commit"] != rev:
            raise ValueError("Resume the interrupted migration with its original commit")
        if manifest is not None:
            bundle.verify(bundle.OUTPUT, rev, manifest)
        confirm(target, action, rev)
        compose(target, rev, "config", "--quiet")
        # Retain a verified tag even when explicitly deploying an earlier commit.
        retained = next((r for r in (current, state.get("previous")) if r and r["commit"] == rev), None)
        if retained:
            if manifest is not None and retained.get("manifest") != manifest:
                raise ValueError("A different build is already retained for this revision")
            candidate = retained
            require_images(target, candidate)
        else:
            compose(target, rev, "build", *IMAGES, packaged=manifest is not None)
            candidate = {"commit": rev, "images": read_images(target, rev)}
            if manifest is not None:
                candidate["manifest"] = manifest
        compose(target, rev, "up", "-d", "--wait", "--wait-timeout", "150",
                "--no-build", "mysql", "redis")
        compose(target, rev, "run", "--rm", "--no-deps", "-T", "migrate", "plan")
        write_state(state_file, {**state, "pending": candidate, "phase": "migrating"})
        compose(target, rev, "stop", "web", "workflow", "m1")
        compose(target, rev, "run", "--rm", "--no-deps", "-T", "migrate", "deploy")
        if target == "test":
            compose(target, rev, "run", "--rm", "--no-deps", "-T", "migrate", "demo")

    write_state(state_file, {**state, "pending": candidate, "phase": "activating"})
    try:
        activate(target, candidate)
        if target == "test" and action == "deploy":
            compose(target, rev, "run", "--rm", "--no-deps", "-T", "verify")
    except (ValueError, OSError, subprocess.CalledProcessError):
        print("Release failed. Successful release record unchanged.", file=sys.stderr)
        if target == "test" and current and current["commit"] != rev:
            require_images(target, current)
            compose(target, current["commit"], "run", "--rm", "--no-deps", "-T",
                    "migrate", "status")
            activate(target, current)
            write_state(state_file, {k: v for k, v in state.items() if k not in ("pending", "phase")})
            print("Restored last verified test images.", file=sys.stderr)
        raise
    previous = state.get("previous") if current and current["commit"] == rev else current
    write_state(state_file, {"current": candidate, "previous": previous, "verifiedAt": int(time.time())})
    print("Verified", target, action, rev)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("environment", choices=TARGETS)
    parser.add_argument("action", choices=("deploy", "rollback", "status"))
    parser.add_argument("commit", nargs="?")
    parser.add_argument("--manifest", help="Verified CI manifest SHA-256 for deploy")
    args = parser.parse_args()
    if args.manifest is not None and args.action != "deploy":
        parser.error("--manifest is for deploy only")
    if args.action != "status" and not SHA.fullmatch(args.commit or ""):
        parser.error("Specify the full commit SHA")
    os.umask(0o077)
    directory = BASE / args.environment
    config_for(args.environment, directory / "service.env")
    with (directory / "release.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        release(args.environment, args.action, args.commit, directory / "release.json", args.manifest)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, subprocess.CalledProcessError) as exc:
        sys.exit(f"Deployment stopped: {exc}")
