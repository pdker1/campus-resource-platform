"""Run with python3 -B -m unittest discover -s deploy/huawei. No Docker access."""
import json
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import configure
import release as r

A, B = "a" * 40, "b" * 40


def receipt(rev):
    return {"commit": rev, "images": {n: rev + n for n in r.IMAGES}}


class ReleaseTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.file = Path(temp.name) / "release.json"
        self.initial = {"current": receipt(A), "previous": None}
        r.write_state(self.file, self.initial)

    def read(self):
        return json.loads(self.file.read_text())

    def mock(self, name, **kwargs):
        method = patch.object(r, name, **kwargs)
        self.addCleanup(method.stop)
        return method.start()

    def prepare(self):
        self.mock("confirm")
        self.mock("execute", side_effect=lambda *cmd, **kw: B if "rev-parse" in cmd else "")
        self.mock("read_images", side_effect=lambda target, rev: receipt(rev)["images"])
        self.activate = self.mock("activate")
        self.compose = self.mock("compose")

    def test_private_configuration_does_not_rotate_or_cross_targets(self):
        with patch.object(configure, "BASE", self.file.parent):
            configure.configure("test")
            path = self.file.parent / "test" / "service.env"
            old = path.read_bytes()
            self.assertEqual(path.stat().st_mode & 0o777, 0o600)
            with self.assertRaises(SystemExit):
                configure.configure("test")
            self.assertEqual(old, path.read_bytes())
            with self.assertRaises(ValueError):
                r.config_for("production", path)
            path.chmod(0o644)
            with self.assertRaises(ValueError):
                r.config_for("test", path)

    def test_production_rejects_unattended_approval(self):
        with patch.object(r.sys.stdin, "isatty", return_value=False):
            with self.assertRaisesRegex(ValueError, "interactive"):
                r.confirm("production", "deploy", B)

    def test_build_failure_does_not_stop_running_services(self):
        self.prepare()
        def fail(*args, **kwargs):
            if "build" in args:
                raise subprocess.CalledProcessError(1, "build")
        self.compose.side_effect = fail
        with self.assertRaises(subprocess.CalledProcessError):
            r.release("test", "deploy", B, self.file)
        self.assertEqual(self.read(), self.initial)
        self.assertEqual([c.args[2] for c in self.compose.call_args_list], ["config", "build"])
        self.activate.assert_not_called()

    def test_migration_stops_writers_and_blocks_rollback_after_failure(self):
        self.prepare()
        def fail(*args, **kwargs):
            if args[-1] == "deploy":
                self.assertEqual(self.read()["phase"], "migrating")
                raise ValueError("partial DDL")
        self.compose.side_effect = fail
        with self.assertRaisesRegex(ValueError, "partial"):
            r.release("test", "deploy", B, self.file)
        calls = self.compose.call_args_list
        self.assertEqual(calls[-3].args[-1], "plan")
        self.assertEqual(calls[-2].args[2:], ("stop", "web", "workflow", "m1"))
        for action in ("status", "rollback"):
            with self.assertRaises(ValueError):
                r.release("test", action, A, self.file)
        self.activate.assert_not_called()
        self.assertEqual(self.read()["current"], receipt(A))

    def test_failed_production_activation_allows_last_good_rollback(self):
        self.prepare()
        self.activate.side_effect = [ValueError("probe"), None]
        with self.assertRaisesRegex(ValueError, "probe"):
            r.release("production", "deploy", B, self.file)
        self.assertEqual(self.read()["pending"], receipt(B))
        self.assertNotIn("demo", [c.args[-1] for c in self.compose.call_args_list])
        self.compose.reset_mock()
        r.release("production", "rollback", A, self.file)
        self.assertEqual([c.args[-1] for c in self.compose.call_args_list], ["status"])
        self.assertEqual(self.read()["current"], receipt(A))
        self.assertNotIn("pending", self.read())

    def test_test_failure_restores_compatible_predecessor(self):
        self.prepare()
        self.activate.side_effect = [ValueError("probe"), None]
        with self.assertRaisesRegex(ValueError, "probe"):
            r.release("test", "deploy", B, self.file)
        self.assertEqual(self.read(), self.initial)
        self.activate.assert_called_with("test", receipt(A))

    def test_wrong_schema_prevents_activation(self):
        self.prepare()
        r.write_state(self.file, {"current": receipt(B), "previous": receipt(A)})
        self.compose.side_effect = ValueError("incompatible")
        with self.assertRaisesRegex(ValueError, "incompatible"):
            r.release("test", "rollback", A, self.file)
        self.activate.assert_not_called()
        self.assertEqual(self.read()["current"], receipt(B))

    def test_reject_mixed_running_images(self):
        self.mock("read_images", return_value=receipt(A)["images"])
        self.mock("compose", return_value="container")
        self.mock("execute", return_value=B + "m1 healthy")
        with self.assertRaisesRegex(ValueError, "running image"):
            r.release("test", "status", None, self.file)

    def test_tag_replacement_is_rejected(self):
        self.mock("read_images", return_value=receipt(B)["images"])
        with self.assertRaisesRegex(ValueError, "changed"):
            r.require_images("test", receipt(A))
