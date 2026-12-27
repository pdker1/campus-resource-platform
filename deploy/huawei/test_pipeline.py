"""Exercise real release files, with only GitHub, deployment and Docker mocked."""
from contextlib import redirect_stdout
import io
import json
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch
import zipfile

import bundle
import ci
import promote as p
import release

A, B = "a" * 40, "b" * 40
BRANCH = p.DEFAULT_BRANCH


class PipelineTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        logs = redirect_stdout(io.StringIO())
        logs.__enter__()
        self.addCleanup(logs.__exit__, None, None, None)
        self.root = Path(tmp.name)
        self.target = self.root / "test"
        self.target.mkdir()
        self.output = self.root / "files"
        for name in (*bundle.REQUIRED, "web/assets/app.js"):
            path = self.output / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text("example " + name)
        self.manifest = bundle.write(self.output, A)
        self.archive = self.root / "source.zip"
        with zipfile.ZipFile(self.archive, "w") as archive:
            for path in self.output.rglob("*"):
                if path.is_file():
                    archive.write(path, path.relative_to(self.output))
        self.run = {"head_sha": A, "id": 123, "run_attempt": 1, "head_branch": BRANCH,
                    "head_repository": {"full_name": p.REPO}, "event": "push", "status": "completed",
                    "conclusion": "success", "path": ".github/workflows/campus-delivery.yml"}
        self.jobs = [{"name": name, "head_sha": A, "conclusion": "success"}
                     for name in ("verify", "deploy-test")]
        self.file = {"id": 777, "expired": False, "name": f"campus-{A}-1-{self.manifest}",
                     "digest": "sha256:" + bundle.digest(self.archive)}
        self.ref = {"name": BRANCH, "commit": {"sha": A}, "protected": False}
        self.override(p, "BASE", self.root)
        self.override(p, "api", side_effect=self.api)
        self.override(bundle, "OUTPUT", self.output)

    def override(self, obj, field, *args, **kwargs):
        change = patch.object(obj, field, *args, **kwargs)
        self.addCleanup(change.stop)
        return change.start()

    def api(self, path, output=None):
        if path.startswith("branches/"):
            return self.ref
        if path.startswith("actions/runs?"):
            return {"workflow_runs": [self.run]}
        if path == f"actions/runs/123/attempts/{self.run['run_attempt']}/jobs":
            return {"jobs": self.jobs, "total_count": len(self.jobs)}
        if path == "actions/runs/123/artifacts?per_page=100":
            return {"artifacts": [self.file]}
        if path == "actions/artifacts/777/zip":
            output.write(self.archive.read_bytes())
            return
        self.fail("Unexpected API request " + path)

    def test_wrong_revision_and_tampering_stop_before_docker(self):
        docker = self.override(ci, "environment")
        with self.assertRaises(ValueError):
            ci.smoke(B, self.manifest)
        for path in ("server/app.jar", "workflow/app.jar", "web/index.html", "manifest.json"):
            file = self.output / path
            saved = file.read_bytes()
            file.write_bytes(saved + b"x")
            with self.assertRaises(ValueError):
                ci.smoke(A, self.manifest)
            file.write_bytes(saved)
        docker.assert_not_called()

    def test_unknown_files_and_symlinks_not_packaged(self):
        extra = self.output / "service.env"
        extra.write_text("fixture")
        with self.assertRaises(ValueError):
            bundle.inventory(self.output, A)
        extra.unlink()
        extra.symlink_to(self.output / "manifest.json")
        with self.assertRaises(ValueError):
            bundle.inventory(self.output, A)

    def test_archive_cannot_escape(self):
        with zipfile.ZipFile(self.archive, "a") as archive:
            archive.writestr("../outside", "fail")
        with self.assertRaises(ValueError):
            p.extract(self.archive, self.root / "unpack", bundle.digest(self.archive))
        self.assertFalse((self.root / "outside").exists())

    def test_failed_checks_cannot_produce_upload(self):
        self.override(ci, "checks", side_effect=ValueError("test failure"))
        build = self.override(ci, "execute")
        with self.assertRaisesRegex(ValueError, "test failure"):
            ci.build(A)
        build.assert_not_called()

    def test_invalid_checkouts_fail_closed(self):
        for head, status in ((B, ""), (A, " M modified")):
            with patch.object(ci, "execute", side_effect=[head, status]), self.assertRaises(ValueError):
                ci.checkout(A)

    def test_unprotected_branch_requires_pin_and_never_follows_main(self):
        with self.assertRaises(ValueError):
            p.eligible(BRANCH, None)
        with self.assertRaises(ValueError):
            p.eligible(BRANCH, B)
        self.assertEqual(p.eligible(BRANCH, A), (A, 123, 1))
        self.ref.update(protected=True, protection={"required_status_checks": {
            "contexts": ["verify", "deploy-test"], "enforcement_level": "everyone"}})
        self.assertEqual(p.eligible(BRANCH, None), (A, 123, 1))

    def test_never_promote_pr_failed_or_incomplete_jobs(self):
        for key, value in (("event", "pull_request"), ("head_branch", "main"), ("head_sha", B),
                           ("conclusion", "cancelled"), ("conclusion", "failure")):
            with patch.dict(self.run, {key: value}), self.assertRaises(ValueError):
                p.eligible(BRANCH, A)
        with patch.dict(self.run, status="in_progress"):
            self.assertIsNone(p.eligible(BRANCH, A))
        for key, value in (("head_sha", B), ("conclusion", "skipped"), ("conclusion", "failure")):
            with patch.dict(self.jobs[1], {key: value}), self.assertRaises(ValueError):
                p.artifact(A, 123, 1)
        self.jobs.pop()
        with self.assertRaises(ValueError):
            p.artifact(A, 123, 1)

    def test_expired_misnamed_or_wrong_download(self):
        for key, value in (("expired", True), ("name", "other"), ("digest", None)):
            with patch.dict(self.file, {key: value}), self.assertRaises(ValueError):
                p.artifact(A, 123, 1)
        with self.assertRaises(ValueError):
            p.extract(self.archive, self.root / "unpack", "0" * 64)

    def test_newer_head_while_downloading_aborts(self):
        self.override(p, "checkout", side_effect=lambda path, *_: path.mkdir())
        deploy = self.override(subprocess, "run")
        self.override(p, "eligible", side_effect=[(A, 123, 1), (B, 124, 1)])
        with self.assertRaisesRegex(ValueError, "changed"):
            p.promote("test", BRANCH, A, None)
        deploy.assert_not_called()

    def test_approved_bundle_deploys_once_and_older_attempts_are_ignored(self):
        self.override(p, "checkout", side_effect=lambda path, *_: path.mkdir())
        deploy = self.override(subprocess, "run")
        p.promote("test", BRANCH, A, None)
        p.promote("test", BRANCH, A, None)
        self.run["id"] -= 1
        p.promote("test", BRANCH, A, None)
        deploy.assert_called_once()
        self.assertEqual(deploy.call_args.args[0][-5:], ["test", "deploy", A, "--manifest", self.manifest])
        self.assertEqual(json.loads((self.target / "last-push.json").read_text())["result"], "verified")
        self.assertNotIn("GH_TOKEN", deploy.call_args.kwargs["env"])

    def test_interrupted_rollout_is_not_replayed(self):
        self.override(p, "checkout", side_effect=lambda path, *_: path.mkdir())
        deploy = self.override(subprocess, "run", side_effect=subprocess.CalledProcessError(1, "deploy"))
        with self.assertRaises(subprocess.CalledProcessError):
            p.promote("test", BRANCH, A, None)
        with self.assertRaisesRegex(ValueError, "interrupted"):
            p.promote("test", BRANCH, A, None)
        deploy.assert_called_once()

    def test_production_needs_human_tag_and_exact_test_manifest(self):
        (self.root / "production").mkdir()
        checkout = self.override(p, "checkout")
        with patch.object(p.sys.stdin, "isatty", return_value=False), self.assertRaises(ValueError):
            p.promote("production", BRANCH, A, "v1", self.manifest)
        with patch.object(p.sys.stdin, "isatty", return_value=True):
            for tag, manifest in [(None, self.manifest), ("v1", None), ("v1", "0" * 64)]:
                with self.assertRaises(ValueError):
                    p.promote("production", BRANCH, A, tag, manifest)
        checkout.assert_not_called()

    def test_production_denial_does_not_execute_candidate_code(self):
        (self.root / "production").mkdir()
        self.override(p, "checkout", side_effect=lambda path, *_: path.mkdir())
        deploy = self.override(subprocess, "run")
        with patch.object(p.sys.stdin, "isatty", return_value=True), patch("builtins.input", return_value="no"):
            with self.assertRaisesRegex(ValueError, "declined"):
                p.promote("production", BRANCH, A, "v1", self.manifest)
        deploy.assert_not_called()

    def test_failed_fetch_does_not_leave_partial_checkout(self):
        dest = self.root / "candidate"
        def fake_git(command, **kwargs):
            if "fetch" in command and not failed:
                failed.append(True)
                raise subprocess.CalledProcessError(1, "fetch")
            return subprocess.CompletedProcess(command, 0, A if "rev-parse" in command else "")
        failed = []
        self.override(subprocess, "run", side_effect=fake_git)
        with self.assertRaises(subprocess.CalledProcessError):
            p.checkout(dest, BRANCH, A, None)
        self.assertFalse(dest.exists())
        p.checkout(dest, BRANCH, A, None)
        self.assertTrue(dest.is_dir())

    def test_same_sha_retry_loads_new_verified_bundle_and_keeps_failed_attempt(self):
        checkout = self.override(p, "checkout", side_effect=lambda path, *_: path.mkdir())
        deploy = self.override(subprocess, "run", side_effect=[subprocess.CalledProcessError(1, "deploy"), None])
        with self.assertRaises(subprocess.CalledProcessError):
            p.promote("test", BRANCH, A, None)
        self.run["run_attempt"] = 2
        (self.output / "server/app.jar").write_text("rebuilt")
        (self.output / "manifest.json").unlink()
        digest = bundle.write(self.output, A)
        with zipfile.ZipFile(self.archive, "w") as archive:
            for path in self.output.rglob("*"):
                if path.is_file():
                    archive.write(path, path.relative_to(self.output))
        self.file.update(name=f"campus-{A}-2-{digest}", digest="sha256:" + bundle.digest(self.archive))
        p.promote("test", BRANCH, A, None)
        self.run["run_attempt"] = 1
        p.promote("test", BRANCH, A, None)
        self.assertEqual(deploy.call_count, 2)
        old, new = [call.args[0] / ".run/ci-release" for call in checkout.call_args_list]
        self.assertNotEqual(old, new)
        bundle.verify(old, A, self.manifest)
        bundle.verify(new, A, digest)

    def test_retained_build_cannot_be_relabelled(self):
        state = self.target / "release.json"
        release.write_state(state, {"current": {"commit": A, "manifest": "b" * 64}})
        self.override(release, "execute", side_effect=[A, ""])
        compose = self.override(release, "compose")
        with self.assertRaisesRegex(ValueError, "different build"):
            release.release("test", "deploy", A, state, self.manifest)
        self.assertEqual(compose.call_args.args[2], "config")
