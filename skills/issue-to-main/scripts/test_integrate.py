import fcntl
import json
import os
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path


SCRIPT = Path(__file__).with_name("integrate.py")
CHECK = [sys.executable, "-c", "from pathlib import Path; assert Path('value.txt').read_text() != 'broken\\n', 'broken value'"]


def git(repo, *args):
    return subprocess.check_output(["git", "-C", str(repo), *args], stderr=subprocess.STDOUT, text=True).strip()


class IntegrationTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="issue-to-main-test-")
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.remote = self.root / "origin.git"
        subprocess.run(["git", "init", "--bare", "--initial-branch=main", str(self.remote)], capture_output=True, check=True)
        self.repo = self.clone("author")
        self.commit(self.repo, "value.txt", "before\n")
        git(self.repo, "push", "origin", "HEAD:main")
        self.base = git(self.repo, "rev-parse", "HEAD")
        self.head = self.commit(self.repo, "value.txt", "after\n")
        self.receipt = self.root / "receipts" / "slice.json"

    def clone(self, name):
        path = self.root / name
        subprocess.run(["git", "clone", str(self.remote), str(path)], capture_output=True, check=True)
        git(path, "config", "user.name", "Fixture")
        git(path, "config", "user.email", "fixture@example.invalid")
        git(path, "config", "commit.gpgsign", "false")
        git(path, "config", "core.hooksPath", str(path / ".git" / "hooks"))
        return path

    def commit(self, repo, name, value):
        (repo / name).write_text(value)
        git(repo, "add", name)
        git(repo, "commit", "-m", "test: fixture change")
        return git(repo, "rev-parse", "HEAD")

    def run_helper(self, mode="publish", check=CHECK, prepare=(), flags=(), env=(), **options):
        args = [sys.executable, str(SCRIPT), mode, "--repo", str(self.repo), "--remote", "origin", "--branch", "main", "--receipt", str(self.receipt), *flags]
        args += ["--check", json.dumps(check)] if check else []
        args += ["--base", self.base] if mode == "publish" else ["--reason", "fixture CI failure"]
        for command in prepare:
            args += ["--prepare", json.dumps(command)]
        for key, value in options.items():
            args += ["--" + key.replace("_", "-"), str(value)]
        return subprocess.run(args, capture_output=True, text=True, timeout=25, env={**os.environ, **dict(env)})

    def remote_head(self):
        return git(self.remote, "rev-parse", "main")

    def receipt_data(self):
        return json.loads(self.receipt.read_text())

    def assert_ok(self, result):
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_publish_confirms_git_but_does_not_claim_ci_and_retry_is_idempotent(self):
        self.assert_ok(self.run_helper())
        self.assertEqual(self.remote_head(), self.head)
        self.assertEqual(self.receipt_data()["state"], "pushed")
        before = git(self.remote, "rev-list", "--count", "main")
        self.assert_ok(self.run_helper())
        self.assertEqual(git(self.remote, "rev-list", "--count", "main"), before)

    def test_failed_check_retains_its_output_without_pushing(self):
        check = [sys.executable, "-c", "print('independent gate failed'); raise SystemExit(7)"]
        result = self.run_helper(check=check)
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertEqual(self.remote_head(), self.base)
        receipt = self.receipt_data()
        self.assertEqual(receipt["state"], "checks-failed")
        attempt = receipt["checks"][-1]
        self.assertEqual(attempt["exit_code"], 7)
        self.assertIn("independent gate failed", Path(attempt["log"]).read_text())

    def test_check_cannot_change_the_verified_tree_before_push(self):
        check = [sys.executable, "-c", "from pathlib import Path; Path('value.txt').write_text('unchecked')"]
        result = self.run_helper(check=check)
        self.assertEqual(result.returncode, 2, result.stdout + result.stderr)
        self.assertEqual(self.remote_head(), self.base)

    def test_remote_advance_during_checks_preserves_the_competing_change(self):
        other = self.clone("competitor")
        competing = self.commit(other, "other.txt", "someone else's work\n")
        check = [sys.executable, "-c", "import subprocess; subprocess.run(['git','-C'," + repr(str(other)) + ",'push','origin','HEAD:main'],check=True)"]
        result = self.run_helper(check=check)
        self.assertEqual(result.returncode, 2, result.stdout + result.stderr)
        self.assertEqual(self.remote_head(), competing)
        self.assertEqual(git(self.remote, "show", "main:other.txt"), "someone else's work")

    def test_receipt_cannot_be_reused_with_different_checks(self):
        self.assert_ok(self.run_helper())
        result = self.run_helper(check=[sys.executable, "-c", "pass"])
        self.assertEqual(result.returncode, 2, result.stdout + result.stderr)
        self.assertEqual(self.remote_head(), self.head)

    def test_recovery_keeps_later_nonconflicting_commits(self):
        self.assert_ok(self.run_helper())
        other = self.clone("later")
        later = self.commit(other, "other.txt", "keep this\n")
        git(other, "push", "origin", "HEAD:main")
        self.assert_ok(self.run_helper("recover"))
        receipt = self.receipt_data()
        self.assertEqual(receipt["state"], "reverted")
        self.assertEqual(git(self.remote, "show", "main:value.txt"), "before")
        self.assertEqual(git(self.remote, "show", "main:other.txt"), "keep this")
        self.assertEqual(git(self.remote, "rev-parse", "main^"), later)
        self.assertEqual(self.remote_head(), receipt["recovery_head"])
        self.assertEqual(git(self.repo, "rev-parse", "HEAD"), self.head)

    def test_conflicting_recovery_keeps_remote_history_and_cleans_its_worktree(self):
        self.assert_ok(self.run_helper())
        other = self.clone("overlap")
        later = self.commit(other, "value.txt", "later overlapping work\n")
        git(other, "push", "origin", "HEAD:main")
        before = git(self.repo, "worktree", "list", "--porcelain")
        result = self.run_helper("recover")
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(self.remote_head(), later)
        self.assertEqual(git(self.remote, "show", "main:value.txt"), "later overlapping work")
        self.assertEqual(git(self.repo, "worktree", "list", "--porcelain"), before)
        self.assertEqual(self.receipt_data()["state"], "recovery-blocked")

    def test_lost_acknowledgements_reconcile_without_duplicate_commits(self):
        self.assert_ok(self.run_helper())
        data = self.receipt_data()
        data["state"] = "pushing"
        self.receipt.write_text(json.dumps(data))
        self.assert_ok(self.run_helper())
        self.assertEqual(self.remote_head(), self.head)
        self.assert_ok(self.run_helper("recover"))
        reverted = self.remote_head()
        data = self.receipt_data()
        data["state"] = "reverting"
        self.receipt.write_text(json.dumps(data))
        self.assert_ok(self.run_helper("recover"))
        self.assertEqual(self.remote_head(), reverted)

    def test_changed_push_destination_is_refused_before_recovery(self):
        self.assert_ok(self.run_helper())
        alternate = self.root / "different.git"
        subprocess.run(["git", "clone", "--bare", str(self.remote), str(alternate)], capture_output=True, check=True)
        git(self.repo, "remote", "set-url", "origin", str(alternate))
        result = self.run_helper("recover")
        self.assertEqual(result.returncode, 2, result.stdout + result.stderr)
        self.assertEqual(git(alternate, "rev-parse", "main"), self.head)
        self.assertEqual(self.remote_head(), self.head)

    def test_only_one_slice_commit_can_be_integrated(self):
        self.commit(self.repo, "second.txt", "separate slice\n")
        result = self.run_helper()
        self.assertEqual(result.returncode, 2, result.stdout + result.stderr)
        self.assertEqual(self.remote_head(), self.base)

    def test_timeout_stops_the_check_process_group(self):
        marker = self.root / "leaked-child.txt"
        child = "import time; from pathlib import Path; time.sleep(1); Path(" + repr(str(marker)) + ").write_text('leaked')"
        check = [sys.executable, "-c", "import subprocess,sys,time; subprocess.Popen([sys.executable,'-c'," + repr(child) + "]); time.sleep(10)"]
        result = self.run_helper(check=check, timeout="0.2")
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        time.sleep(1.2)
        self.assertFalse(marker.exists(), "a child of the timed-out check escaped cleanup")
        self.assertEqual(self.remote_head(), self.base)

    def test_another_local_integration_holds_the_queue(self):
        common = Path(git(self.repo, "rev-parse", "--path-format=absolute", "--git-common-dir"))
        with (common / "issue-to-main.lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            result = self.run_helper()
        self.assertEqual(result.returncode, 2, result.stdout + result.stderr)
        self.assertEqual(self.remote_head(), self.base)
        self.assertFalse(self.receipt.exists())

    def test_failed_recovery_check_leaves_main_and_retry_recovers_once(self):
        service = self.root / "service-status"
        service.write_text("green")
        check = [sys.executable, "-c", "from pathlib import Path; assert Path(" + repr(str(service)) + ").read_text()=='green', 'service red'"]
        self.assert_ok(self.run_helper(check=check))
        service.write_text("red")
        result = self.run_helper("recover", check=check)
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertEqual(self.remote_head(), self.head)
        self.assertEqual(self.receipt_data()["state"], "recovery-blocked")
        service.write_text("green")
        self.assert_ok(self.run_helper("recover", check=check))
        self.assertEqual(git(self.remote, "show", "main:value.txt"), "before")
        self.assertEqual(git(self.remote, "rev-list", "--count", "main"), "3")

    def test_missing_recovery_environment_is_found_before_publication(self):
        common = Path(git(self.repo, "rev-parse", "--path-format=absolute", "--git-common-dir"))
        (common / "info" / "exclude").write_text(".venv/\n")
        local = self.repo / ".venv/bin/python"
        local.parent.mkdir(parents=True)
        local.symlink_to(sys.executable)
        result = self.run_helper(check=[".venv/bin/python", "-c", "pass"])
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertEqual(self.remote_head(), self.base)
        attempt = self.receipt_data()["checks"][-1]
        self.assertEqual(attempt["phase"], "baseline")
        self.assertEqual(attempt["exit_code"], 127)
        self.assertIn("cannot start check", Path(attempt["log"]).read_text())

    def test_setup_recreates_checkout_local_tools_for_publication_and_recovery(self):
        common = Path(git(self.repo, "rev-parse", "--path-format=absolute", "--git-common-dir"))
        (common / "info" / "exclude").write_text(".venv/\n")
        setup = [sys.executable, "-c", "from pathlib import Path; import sys; p=Path('.venv/bin/python'); p.parent.mkdir(parents=True,exist_ok=True); p.exists() or p.symlink_to(sys.executable)"]
        check = [".venv/bin/python", "-c", "pass"]
        self.assert_ok(self.run_helper(check=check, prepare=[setup]))
        self.assert_ok(self.run_helper("recover", check=check, prepare=[setup]))
        attempts = self.receipt_data()["checks"]
        self.assertEqual([a["phase"] for a in attempts if a["kind"] == "prepare"], ["baseline", "publish", "recover"])
        self.assertEqual(git(self.remote, "show", "main:value.txt"), "before")

    def test_recovery_command_startup_failure_is_recorded_and_blocks_recovery(self):
        runner = self.root / "external-python"
        runner.symlink_to(sys.executable)
        check = [str(runner), "-c", "pass"]
        self.assert_ok(self.run_helper(check=check))
        runner.unlink()
        result = self.run_helper("recover", check=check)
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertEqual(self.remote_head(), self.head)
        data = self.receipt_data()
        self.assertEqual(data["state"], "recovery-blocked")
        attempt = data["checks"][-1]
        self.assertEqual(attempt["phase"], "recover")
        self.assertEqual(attempt["exit_code"], 127)
        self.assertIn("cannot start check", Path(attempt["log"]).read_text())

    def install_hook(self, script):
        hook = self.repo / ".git" / "hooks" / "pre-push"
        hook.write_text("#!/bin/sh\n" + script)
        hook.chmod(0o755)

    def recording(self, name):
        """A shell line that logs the commit and value the check or hook actually saw."""
        log = self.root / name
        return log, f'echo "$(git rev-parse HEAD) $(cat value.txt)" >> "{log}"\n'

    def test_checks_are_required_unless_the_push_hook_is_trusted(self):
        self.install_hook("exit 0\n")
        result = self.run_helper(check=None)
        self.assertEqual(result.returncode, 2, result.stdout + result.stderr)
        self.assertIn("--check", result.stderr)
        self.assertEqual(self.remote_head(), self.base)

    def test_trusted_hook_checks_the_candidate_once_and_the_revert_once(self):
        log, record = self.recording("hook.log")
        self.install_hook(record)
        flags = ["--trust-push-hook"]
        self.assert_ok(self.run_helper(check=None, flags=[*flags, "--skip-baseline"]))
        self.assertEqual(self.remote_head(), self.head)
        self.assertEqual(log.read_text().splitlines(), [f"{self.head} after"])
        self.assert_ok(self.run_helper("recover", check=None, flags=flags))
        self.assertEqual(log.read_text().splitlines()[1:], [f"{self.remote_head()} before"])

    def test_recovery_accepts_setup_that_publication_did_not_need(self):
        (self.repo / ".git" / "info" / "exclude").write_text("deps\n")
        (self.repo / "deps").write_text("installed")
        self.install_hook("test -f deps\n")
        self.assert_ok(self.run_helper(check=None, flags=["--trust-push-hook", "--skip-baseline"]))
        blocked = self.run_helper("recover", check=None, flags=["--trust-push-hook"])
        self.assertEqual(blocked.returncode, 1, blocked.stdout + blocked.stderr)
        self.assertEqual(self.remote_head(), self.head)
        self.assert_ok(self.run_helper("recover", check=None, flags=["--trust-push-hook"], prepare=[["touch", "deps"]]))
        self.assertEqual(git(self.remote, "show", "main:value.txt"), "before")

    def test_failing_push_hook_keeps_main_and_its_output(self):
        self.install_hook("echo 'hook found a bug'; exit 1\n")
        result = self.run_helper(check=None, flags=["--trust-push-hook"])
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertEqual(self.remote_head(), self.base)
        data = self.receipt_data()
        self.assertEqual(data["state"], "push-failed")
        self.assertIn("hook found a bug", Path(data["checks"][-1]["log"]).read_text())

    def test_push_hook_is_bounded_by_the_check_timeout(self):
        self.install_hook("sleep 8\n")
        result = self.run_helper(check=None, flags=["--trust-push-hook"], timeout=1)
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertEqual(self.receipt_data()["checks"][-1]["exit_code"], 124)
        self.assertEqual(self.remote_head(), self.base)

    def test_trusting_a_hook_that_would_run_nothing_is_refused(self):
        lefthook = "# lefthook\nexit 0\n"
        cases = [
            ("no hook", None, {}, "executable pre-push hook"),
            ("no lefthook config", lefthook, {}, "no lefthook config"),
            ("lefthook turned off", lefthook, {"LEFTHOOK": "0"}, "turns hook checks off"),
            ("husky turned off", "exit 0\n", {"HUSKY": "0"}, "turns hook checks off"),
        ]
        for name, hook, env, message in cases:
            with self.subTest(name):
                if hook:
                    self.install_hook(hook)
                result = self.run_helper(check=None, flags=["--trust-push-hook", "--skip-baseline"], env=env)
                self.assertEqual(result.returncode, 2, result.stdout + result.stderr)
                self.assertIn(message, result.stderr)
                self.assertEqual(self.remote_head(), self.base)

    def test_skip_baseline_checks_only_the_candidate_and_recovery_still_checks_the_revert(self):
        log, record = self.recording("check.log")
        check = ["sh", "-c", record]
        self.assert_ok(self.run_helper(check=check, flags=["--skip-baseline"]))
        self.assertEqual(log.read_text().splitlines(), [f"{self.head} after"])
        self.assertEqual(self.receipt_data()["baseline"], "skipped")
        self.assert_ok(self.run_helper("recover", check=check))
        self.assertEqual(log.read_text().splitlines()[1:], [f"{self.remote_head()} before"])


if __name__ == "__main__":
    unittest.main()
