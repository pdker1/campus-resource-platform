#!/usr/bin/env python3
"""Linux CI. Build in one checkout, test the exact bundle in a new checkout."""
import argparse
import contextlib
import os
from pathlib import Path
import secrets
import subprocess
import sys
import tempfile

import bundle
from configure import configure
from release import check_http, execute, HERE, ROOT


def checkout(rev):
    if (not bundle.SHA.fullmatch(rev) or execute("git", "rev-parse", "HEAD", capture=True) != rev
            or execute("git", "status", "--porcelain", capture=True)):
        raise ValueError("Expected a clean checkout of the pipeline commit")


def checks():
    for script in sorted(HERE.glob("*.sh")):
        execute("bash", "-n", str(script))
    execute(sys.executable, "-B", "scripts/check-doc-links.py")
    execute(sys.executable, "-B", "scripts/check-api-coverage.py")
    execute(sys.executable, "-B", "-m", "unittest", "discover", "-s", "deploy/huawei")
    node = next(line.split()[1] for line in (HERE / "Dockerfile").read_text().splitlines()
                if line.startswith("FROM node:"))
    execute("docker", "run", "--rm", "--network=none", "--tmpfs", "/src/.run",
            "-v", f"{ROOT / 'scripts'}:/src/scripts:ro",
            "-v", f"{HERE}:/src/deploy/huawei:ro", "-w", "/src", node, "node", "--test",
            "deploy/huawei/test_migrate.cjs", "scripts/ci/tests/build-boundaries.test.cjs",
            "scripts/ci/tests/deploy-policy.test.cjs", "scripts/ci/tests/deployment-coordinator.test.cjs",
            "scripts/delivery/tests/database-control.test.cjs", "scripts/delivery/tests/manager.test.cjs")
    execute("docker", "run", "--rm", "-v", f"{ROOT / 'plugins/campus-agent'}:/plugin:ro",
            "-w", "/app", node, "sh", "-ec",
            "cp -r /plugin/. . && npm ci --ignore-scripts --no-audit --no-fund && npm test && npm run test:dsh")


def build(rev):
    checks()
    # Never mix a previous run's outputs into this upload.
    bundle.OUTPUT.mkdir(parents=True, exist_ok=False)
    for module in ("server", "workflow", "web"):
        target = "local-web" if module == "web" else "local-jar"
        execute("docker", "build", "--progress=plain", "-f", "deploy/huawei/Dockerfile",
                "--target", target, "--build-arg", "MODULE=" + module,
                "--output", f"type=local,dest={bundle.OUTPUT / module}", ".")
    digest = bundle.write(bundle.OUTPUT, rev)
    print("Application manifest SHA-256", digest)
    if os.environ.get("GITHUB_OUTPUT"):
        with open(os.environ["GITHUB_OUTPUT"], "a") as out:
            print("manifest=" + digest, file=out)
    return digest


@contextlib.contextmanager
def environment(rev):
    # Only this job's random project and volumes may be removed. Never address campus-hw-test.
    project = "campus-ci-" + secrets.token_hex(8)
    with tempfile.TemporaryDirectory() as directory:
        configure("test", Path(directory))
        file = Path(directory) / "test/service.env"
        env = {k: os.environ[k] for k in ("HOME", "PATH", "DOCKER_CONFIG") if k in os.environ}
        env.update(REVISION=rev, BUILD_MODE="ci", COMPOSE_DISABLE_ENV_FILE="1", WEB_PORT="0")

        def compose(*args, capture=False):
            return execute("docker", "compose", "-p", project, "--profile", "tools",
                           "--env-file", str(file), "-f", str(HERE / "compose.yaml"),
                           *args, env=env, capture=capture)
        try:
            yield compose
        finally:
            compose("down", "--volumes", "--rmi", "local")


def smoke(rev, manifest):
    bundle.verify(bundle.OUTPUT, rev, manifest)
    with environment(rev) as compose:
        compose("build", "m1", "workflow", "web", "migrate")
        compose("up", "-d", "--wait", "--wait-timeout", "150", "--no-build", "mysql", "redis")
        for action in ("plan", "deploy", "demo", "status"):
            compose("run", "--rm", "--no-deps", "-T", "migrate", action)
        compose("up", "-d", "--no-deps", "--wait", "--wait-timeout", "210",
                "--no-build", "m1", "workflow", "web")
        host, port = compose("port", "web", "8081", capture=True).rsplit(":", 1)
        if host != "127.0.0.1" or not 0 < int(port) <= 65535:
            raise ValueError("Invalid isolated HTTP binding")
        check_http("test", rev, int(port))
        compose("run", "--rm", "--no-deps", "-T", "verify")
    print("Isolated deployment passed", rev, manifest)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("stage", choices=("build", "smoke", "check"))
    parser.add_argument("commit")
    parser.add_argument("--manifest")
    args = parser.parse_args()
    checkout(args.commit)
    if args.stage == "build":
        build(args.commit)
    elif args.stage == "smoke":
        if not args.manifest:
            parser.error("Missing upstream manifest SHA-256")
        smoke(args.commit, args.manifest)
    else:
        checks()


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        sys.exit(f"Pipeline stopped: {error}")
