#!/usr/bin/env python3
"""Check, integrate and recover one commit against a recorded Git destination."""

import argparse
import fcntl
import json
import os
import re
import selectors
import shutil
import signal
import subprocess
import sys
import tempfile
import time
from contextlib import contextmanager
from pathlib import Path
from urllib.parse import urlsplit


class Refusal(Exception):
    pass


class Failed(Exception):
    pass


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=["publish", "recover"])
    parser.add_argument("--repo", required=True, type=Path)
    parser.add_argument("--remote", default="origin")
    parser.add_argument("--branch", required=True)
    parser.add_argument("--base")
    parser.add_argument("--receipt", required=True, type=Path)
    parser.add_argument("--check", action="append", type=check_argv, default=[])
    parser.add_argument("--prepare", action="append", type=check_argv, default=[])
    parser.add_argument("--timeout", type=float, default=1800)
    parser.add_argument("--reason")
    parser.add_argument("--skip-baseline", action="store_true", help="publish without first checking a fresh checkout of the base")
    parser.add_argument("--trust-push-hook", action="store_true", help="count the repo's pre-push hook as a check; --check becomes optional")
    args = parser.parse_args()
    if not 0 < args.timeout <= 7200:
        parser.error("--timeout must be greater than zero and at most 7200 seconds")
    if not args.check and not args.trust_push_hook:
        parser.error("give at least one --check, or --trust-push-hook when the pre-push hook runs the required checks")
    if args.mode == "recover" and args.skip_baseline:
        parser.error("--skip-baseline applies to publish; recovery always checks the revert")
    if args.mode == "publish" and not args.base:
        parser.error("publish requires --base")
    if args.mode == "recover" and not args.reason:
        parser.error("recover requires --reason with the actual failure evidence")
    signal.signal(signal.SIGTERM, lambda *_: interrupt())
    try:
        with Integration(args) as integration:
            integration.publish() if args.mode == "publish" else integration.recover()
            print(json.dumps({"state": integration.data["state"], "head": integration.data["head"], "recovery_head": integration.data.get("recovery_head"), "receipt": str(integration.receipt)}))
        return 0
    except Refusal as error:
        print(f"refused: {error}", file=sys.stderr)
        return 2
    except (Failed, OSError, ValueError) as error:
        print(f"failed: {error}", file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        print("interrupted; inspect the receipt and remote before resuming", file=sys.stderr)
        return 130


class Integration:
    def __init__(self, args):
        self.args = args
        self.repo = Path(git(args.repo, "rev-parse", "--show-toplevel")).resolve()
        self.common = Path(git(self.repo, "rev-parse", "--path-format=absolute", "--git-common-dir")).resolve()
        self.receipt = args.receipt.resolve()
        require(not args.receipt.is_symlink(), "receipt must be a regular file")
        require(not any(self.receipt.is_relative_to(p) for p in [self.repo, self.common]), "receipt must be outside the checkout and Git directory")
        require(args.remote in git(self.repo, "remote").splitlines(), "unknown remote")
        git(self.repo, "check-ref-format", "refs/heads/" + args.branch)
        self.url = destination(self.repo, args.remote)
        self.lock = None
        self.data = None

    def __enter__(self):
        self.lock = (self.common / "issue-to-main.lock").open("a")
        try:
            fcntl.flock(self.lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            self.load_receipt()
            return self
        except BlockingIOError:
            self.lock.close()
            raise Refusal("another integration owns this clone") from None
        except BaseException:
            self.lock.close()
            raise

    def __exit__(self, kind, error, traceback):
        if error and self.data:
            self.data["error"] = str(error)
            self.save()
        self.lock.close()

    def load_receipt(self):
        identity = {"common": str(self.common), "remote": self.args.remote, "url": self.url, "branch": self.args.branch, "checks": self.args.check, "prepare": self.args.prepare}
        if self.args.trust_push_hook:
            identity["trust_push_hook"] = True
        if self.receipt.exists():
            require(self.receipt.is_file(), "receipt is not a regular file")
            self.data = json.loads(self.receipt.read_text())
            if self.args.mode == "recover":
                # Setup may only turn out to be needed in recovery's fresh checkout.
                identity["prepare"] = self.data.get("identity", {}).get("prepare")
            require(self.data.get("version") == 1 and self.data.get("identity") == identity, "receipt belongs to a different destination or check configuration")
            sha(self.data["head"])
            sha(self.data["base"])
            if self.data.get("recovery_head"):
                sha(self.data["recovery_head"])
            if self.args.mode == "publish":
                require(self.data["head"] == git(self.repo, "rev-parse", "HEAD") and self.data["base"] == sha(self.args.base), "receipt belongs to a different slice")
            return
        require(self.args.mode == "publish", "recovery needs an existing integration receipt")
        base = sha(self.args.base)
        head = git(self.repo, "rev-parse", "HEAD")
        require(git(self.repo, "rev-list", "--parents", "-n", "1", head).split() == [head, base], "head must be one ordinary commit directly on the recorded base")
        self.clean(self.repo, head)
        self.receipt.parent.mkdir(parents=True, exist_ok=True)
        fd = os.open(self.receipt, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
        os.close(fd)
        self.data = {"version": 1, "identity": identity, "base": base, "head": head, "state": "prepared", "checks": [], "observations": []}
        self.save()

    def publish(self):
        require(self.data["state"] not in ["reverted", "recovering", "reverting", "recovery-blocked"], "this slice entered recovery; use a new slice after recovery finishes")
        current = self.fetch_main()
        if self.contains(self.data["head"], current):
            self.data["state"] = "pushed"
            self.save()
            return
        require(current == self.data["base"], "main advanced; rebuild the slice on current main with a new receipt")
        self.clean(self.repo, self.data["head"])
        if self.args.skip_baseline:
            self.data["baseline"] = "skipped"
            self.save()
        elif self.data.get("baseline_verified") != current:
            with self.checkout(current) as baseline:
                self.run_checks(baseline, "baseline")
                self.clean(baseline, current)
            self.data["baseline_verified"] = current
            self.save()
        self.run_checks(self.repo, "publish")
        self.clean(self.repo, self.data["head"])
        self.push(self.repo, self.data["head"], current, "publish")
        self.data["state"] = "pushed"
        self.save()

    def recover(self):
        current = self.fetch_main()
        previous = self.data.get("recovery_head")
        if previous and self.contains(previous, current):
            self.data["state"] = "reverted"
            self.save()
            return
        require(self.contains(self.data["head"], current), "the recorded slice is not in main; inspect history")
        self.data.update(state="recovering", reason=self.args.reason)
        self.save()
        with self.checkout(current) as checkout:
            try:
                output = git(checkout, "revert", "--no-edit", self.data["head"])
                recovery = git(checkout, "rev-parse", "HEAD")
                self.data["recovery_head"] = recovery
                self.save()
                self.run_checks(checkout, "recover")
                self.clean(checkout, recovery)
                self.push(checkout, recovery, current, "recover")
                self.data["state"] = "reverted"
                self.data["recovery_commit_output"] = output[-2000:]
                self.save()
            except (Failed, Refusal):
                self.data["state"] = "recovery-blocked"
                self.save()
                raise

    @contextmanager
    def checkout(self, head):
        with tempfile.TemporaryDirectory(prefix="issue-to-main-checkout-") as folder:
            checkout = Path(folder) / "checkout"
            git(self.repo, "worktree", "add", "--detach", str(checkout), head)
            try:
                yield checkout
            finally:
                git(self.repo, "worktree", "remove", "--force", str(checkout))

    def fetch_main(self):
        require(destination(self.repo, self.args.remote) == self.url, "push destination changed")
        ref = "refs/heads/" + self.args.branch
        listing = git(self.repo, "ls-remote", "--exit-code", self.args.remote, ref).split()
        require(len(listing) == 2 and listing[1] == ref, "remote branch is missing or ambiguous")
        head = sha(listing[0])
        git(self.repo, "fetch", "--no-tags", self.args.remote, ref)
        require(git(self.repo, "rev-parse", "FETCH_HEAD") == head, "main moved while fetching; retry after inspecting it")
        self.data["observations"].append({"at": time.time(), "remote_head": head})
        self.save()
        return head

    def push(self, checkout, head, expected, phase):
        # The push runs from the checkout that holds the pushed commit, because a hook reads its own worktree and HEAD.
        if self.args.trust_push_hook:
            require_push_hook(checkout)
        require(self.fetch_main() == expected, "main advanced during checks; rebuild on current main")
        self.data["state"] = "reverting" if phase == "recover" else "pushing"
        self.save()
        argv = ["git", "push", self.args.remote, head + ":refs/heads/" + self.args.branch]
        attempt = self.attempt(argv, checkout, phase, "push")
        current = self.fetch_main()
        if not self.contains(head, current):
            self.data["state"] = "push-failed"
            self.save()
            raise Failed(f"push exited {attempt['exit_code']} and the commit is not in remote history; log: {attempt['log']}")
        self.data["push_acknowledgement"] = "reconciled" if attempt["exit_code"] else "received"
        self.save()

    def attempt(self, argv, repo, phase, kind):
        with tempfile.NamedTemporaryFile(prefix=self.receipt.stem + "-check-", suffix=".log", dir=self.receipt.parent, delete=False) as file:
            log = Path(file.name)
        attempt = {"phase": phase, "kind": kind, "argv": argv, "log": str(log), **run_check(argv, repo, log, self.args.timeout)}
        self.data["checks"].append(attempt)
        self.save()
        return attempt

    def run_checks(self, repo, phase):
        self.data["state"] = "recovering" if phase == "recover" else "checking"
        self.save()
        for kind, argv in [("prepare", a) for a in self.args.prepare] + [("check", a) for a in self.args.check]:
            attempt = self.attempt(argv, repo, phase, kind)
            if attempt["exit_code"]:
                self.data["state"] = "recovery-blocked" if phase == "recover" else "checks-failed"
                self.save()
                raise Failed(f"{phase} check failed with exit {attempt['exit_code']}; log: {attempt['log']}")

    def clean(self, repo, head):
        require(git(repo, "rev-parse", "HEAD") == head, "HEAD changed during verification")
        require(not git(repo, "status", "--porcelain", "--untracked-files=all"), "worktree is dirty")

    def contains(self, ancestor, head):
        result = subprocess.run(["git", "-C", str(self.repo), "merge-base", "--is-ancestor", ancestor, head], capture_output=True, timeout=30)
        if result.returncode not in [0, 1]:
            raise Failed("could not establish remote ancestry")
        return result.returncode == 0

    def save(self):
        with tempfile.NamedTemporaryFile(mode="w", dir=self.receipt.parent, prefix=".receipt-", delete=False) as file:
            json.dump(self.data, file, indent=2)
            file.write("\n")
            file.flush()
            os.fsync(file.fileno())
            name = file.name
        os.replace(name, self.receipt)


def run_check(argv, repo, log, timeout):
    start = time.monotonic()
    try:
        process = subprocess.Popen(argv, cwd=repo, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, start_new_session=True)
    except OSError as error:
        log.write_text(f"cannot start check: {error}\n")
        return {"exit_code": 127 if isinstance(error, FileNotFoundError) else 126, "elapsed_seconds": round(time.monotonic() - start, 3), "output_truncated": False}
    written = 0
    timed_out = False
    with selectors.DefaultSelector() as selector, log.open("wb") as output:
        selector.register(process.stdout, selectors.EVENT_READ)
        try:
            while selector.get_map():
                if time.monotonic() - start >= timeout:
                    timed_out = True
                    break
                for key, _ in selector.select(0.05):
                    chunk = os.read(key.fd, 65536)
                    if not chunk:
                        selector.unregister(key.fileobj)
                        continue
                    keep = chunk[:max(0, 2_000_000 - written)]
                    output.write(keep)
                    written += len(chunk)
            if not timed_out:
                try:
                    process.wait(timeout=max(0.01, timeout - (time.monotonic() - start)))
                except subprocess.TimeoutExpired:
                    timed_out = True
        finally:
            try:
                os.killpg(process.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            process.wait()
            process.stdout.close()
        if written > 2_000_000:
            output.write(b"\n[output truncated at 2000000 bytes]\n")
        if timed_out:
            output.write(b"\n[check timed out; process group stopped]\n")
    return {"exit_code": 124 if timed_out else process.returncode, "elapsed_seconds": round(time.monotonic() - start, 3), "output_truncated": written > 2_000_000}


def git(repo, *args):
    try:
        result = subprocess.run(["git", "-C", str(repo), *args], capture_output=True, text=True, timeout=60)
    except subprocess.TimeoutExpired:
        raise Failed("Git command timed out; inspect the remote before retrying") from None
    if result.returncode:
        raise Failed((result.stderr or result.stdout)[-4000:].strip())
    return result.stdout.strip()


def require_push_hook(repo):
    hook = Path(git(repo, "rev-parse", "--path-format=absolute", "--git-path", "hooks/pre-push"))
    require(hook.is_file() and os.access(hook, os.X_OK), f"--trust-push-hook needs an executable pre-push hook at {hook}")
    require(os.environ.get("HUSKY") != "0", "HUSKY=0 turns hook checks off; unset it")
    # lefthook's generated hook exits 0 without running anything in each of these cases.
    if "lefthook" not in hook.read_text(errors="replace"):
        return
    require(os.environ.get("LEFTHOOK") not in ["0", "false"] and not os.environ.get("LEFTHOOK_EXCLUDE"), "LEFTHOOK or LEFTHOOK_EXCLUDE turns hook checks off; unset it")
    require(any(repo.glob("*lefthook.*")) or (repo / ".config").is_dir() and any((repo / ".config").glob("lefthook.*")), "the pre-push hook calls lefthook, but this checkout has no lefthook config")
    binary = os.environ.get("LEFTHOOK_BIN") or "lefthook"
    require(shutil.which(binary) or (repo / "node_modules").is_dir(), "the pre-push hook calls lefthook, but lefthook is not installed")


def destination(repo, remote):
    fetch = git(repo, "remote", "get-url", "--all", remote).splitlines()
    push = git(repo, "remote", "get-url", "--push", "--all", remote).splitlines()
    require(len(fetch) == 1 and fetch == push, "fetch and push must use the same single remote URL")
    url = push[0]
    parsed = urlsplit(url)
    require(not (parsed.scheme in ["http", "https"] and (parsed.username or parsed.password or parsed.query or parsed.fragment)), "remote URL must not contain credentials, query or fragment")
    return url


def check_argv(value):
    try:
        argv = json.loads(value)
    except ValueError as error:
        raise argparse.ArgumentTypeError("--check must be a JSON argv array") from error
    if not isinstance(argv, list) or not argv or any(not isinstance(v, str) or not v or "\0" in v for v in argv):
        raise argparse.ArgumentTypeError("--check must contain nonempty string arguments")
    return argv


def sha(value):
    require(isinstance(value, str) and re.fullmatch(r"[0-9a-f]{40}|[0-9a-f]{64}", value), "expected a full commit SHA")
    return value


def require(condition, message):
    if not condition:
        raise Refusal(message)


def interrupt():
    raise KeyboardInterrupt()


if __name__ == "__main__":
    sys.exit(main())
