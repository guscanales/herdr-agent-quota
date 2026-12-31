#!/usr/bin/env python3
import json
import os
import subprocess
import sys
import tempfile
import time
import unittest

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
MOD = os.path.join(ROOT, "mods", "agent-quota")


class Collect(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.cache = os.path.join(self.tmp.name, "agent-quota")
        os.mkdir(self.cache)
        os.makedirs(self.tmp.name + "/.codex/sessions")
        self.now = time.time()
        self.env = {"PATH": "/usr/bin:/bin", "HOME": self.tmp.name, "XDG_CACHE_HOME": self.tmp.name}
        self.write("quota.json", {"updated": self.now, "agents": {"codex": {"checked": self.now, "readings": [
            {"label": "wk", "used": 20, "resets_at": self.now + 900}]}}})

    def tearDown(self):
        self.tmp.cleanup()

    def write(self, name, data):
        with open(os.path.join(self.cache, name), "w") as f:
            f.write(data if isinstance(data, str) else json.dumps(data))

    def run_it(self, *args, **kw):
        done = subprocess.run([sys.executable, "-B", MOD + "/collect.py"] + list(args), env=dict(self.env, **kw.get("env", {})),
                              input=kw.get("input", ""), stdout=subprocess.PIPE, stderr=subprocess.PIPE, encoding="utf-8")
        self.assertEqual(done.returncode, 0, done.stderr)
        return json.loads(done.stdout) if done.stdout else None

    def claude(self, used, resets_at):
        self.run_it("--claude", input=json.dumps({"rate_limits": {"five_hour": {"used_percentage": used, "resets_at": resets_at}}}))
        return self.run_it("--cached")["services"][0]["readings"][0]["used"]

    def test_idle_session_does_not_lower_claude(self):
        end = int(self.now) + 3600
        self.assertEqual(self.claude(40, end), 40)
        self.assertEqual(self.claude(30, end), 40)
        self.assertEqual(self.claude(50, end - 18000), 40)
        self.assertEqual(self.claude(2, end + 18000), 2)

    def test_update_with_one_limit_keeps_the_other(self):
        end = int(self.now) + 3600
        self.claude(40, end)
        self.run_it("--claude", input=json.dumps({"rate_limits": {"seven_day": {"used_percentage": 5, "resets_at": end}}}))
        saved = self.run_it("--cached")["services"][0]["readings"]
        self.assertEqual([(r["label"], r["used"]) for r in saved], [("5h", 40), ("wk", 5)])

    def test_bad_input_and_damaged_files(self):
        self.run_it("--claude", input="nope")
        self.run_it("--claude", input="[]")
        self.write("history.json", "{")
        self.write("claude.json", "[]")
        self.assertEqual([s["name"] for s in self.run_it()["services"]], ["codex"])

    def test_history_is_thinned_and_trimmed(self):
        old = [[self.now - 8 * 86400, 1], [self.now - 2000, 5], [self.now - 1000, 7], [self.now - 500, 9]]
        self.write("history.json", {"codex": {"wk": old}})
        points = self.run_it()["history"]["codex"]["wk"]
        self.assertEqual([p[1] for p in points], [5, 7, 20])

    def fake_colab(self, script):
        os.makedirs(self.tmp.name + "/.local/bin", exist_ok=True)
        path = self.tmp.name + "/.local/bin/colab"
        with open(path, "w") as f:
            f.write("#!/bin/sh\n" + script)
        os.chmod(path, 0o755)

    def test_colab_balance(self):
        self.fake_colab("echo 'Current balance: 1,599.98 compute units'")
        out = self.run_it()
        self.assertEqual(out["services"][-1]["readings"], [{"balance": 1599.98, "currency": "CU"}])
        self.assertEqual(out["history"]["colab"]["CU"][0][1], 1599.98)
        self.assertEqual([s["name"] for s in self.run_it(env={"AGENT_QUOTA_HIDE": "colab"})["services"]], ["codex"])

    def test_colab_failure_keeps_the_last_balance(self):
        self.write("colab.json", {"tried": 1, "checked": 1, "readings": [{"balance": 50, "currency": "CU"}]})
        self.fake_colab("exit 1")
        entry = self.run_it()["services"][-1]
        self.assertEqual((entry["checked"], entry["readings"][0]["balance"]), (1, 50))

    def test_hidden_services(self):
        self.claude(10, int(self.now) + 60)
        self.assertEqual(self.run_it("--cached", env={"AGENT_QUOTA_HIDE": "claude,codex"})["services"], [])


if __name__ == "__main__":
    unittest.main()
