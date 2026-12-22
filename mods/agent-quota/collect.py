#!/usr/bin/env python3
"""Data for the Agent Quota panel. Python 3.8+, standard library only.

  collect.py            refresh when older than 5 minutes, then print everything as JSON
  collect.py --cached   print what is saved, without contacting anything
  collect.py --claude   save Claude's limits from Claude Code's status line JSON on stdin

agent_quota.py (the agent-quota-statusline component, unchanged) reads the services.
This file adds Claude and seven days of history. Saved in ~/.cache/agent-quota:
percentages, balances and times, nothing else.
"""
import json
import os
import sys
import tempfile
import time

import agent_quota as quota

CLAUDE = quota.CACHE_DIR / "claude.json"
HISTORY = quota.CACHE_DIR / "history.json"
KEEP = 7 * 24 * 3600
EVERY = 15 * 60
SAME_WINDOW = 120


def load(path):
    try:
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def save(path, data):
    quota.CACHE_DIR.mkdir(parents=True, exist_ok=True)
    handle, temporary = tempfile.mkstemp(dir=str(quota.CACHE_DIR))
    with os.fdopen(handle, "w", encoding="utf-8") as f:
        json.dump(data, f)
    os.replace(temporary, path)


def merge_window(old, new):
    """An idle session can report older numbers: usage only grows within one window."""
    if not old or not old.get("resets_at") or not new["resets_at"]:
        return new
    if abs(new["resets_at"] - old["resets_at"]) <= SAME_WINDOW:
        return new if new["used"] >= old["used"] else old
    return new if new["resets_at"] > old["resets_at"] else old


def save_claude(status):
    limits = (status.get("rate_limits") if isinstance(status, dict) else None) or {}
    old = {r["label"]: r for r in load(CLAUDE).get("readings") or []}
    any_limit = any(quota.number((limits.get(key) or {}).get("used_percentage"))
                        for key in ("five_hour", "seven_day"))
    readings = []
    for key, label in (("five_hour", "5h"), ("seven_day", "wk")):
        window = limits.get(key) or {}
        if quota.number(window.get("used_percentage")):
            readings.append(merge_window(old.get(label), {
                "label": label, "used": window["used_percentage"],
                "resets_at": quota.epoch(window.get("resets_at"))}))
        elif any_limit and (old.get(label, {}).get("resets_at") or 0) > time.time():
            # Some updates carry only one of the two limits. The other one still counts.
            readings.append(old[label])
    if readings:
        save(CLAUDE, {"checked": time.time(), "readings": readings})


def current():
    """Every service set up here that has a reading, Claude first."""
    hidden = os.environ.get("AGENT_QUOTA_HIDE", "").lower().split(",")
    agents = quota.load_cache().get("agents") or {}
    entries = [] if "claude" in hidden else [("claude", load(CLAUDE))]
    entries += [(name, agents.get(name) or {}) for name, _ in quota.active_services()]
    return [{"name": name, "checked": entry["checked"], "readings": entry["readings"]}
            for name, entry in entries if entry.get("readings") and entry.get("checked")]


def add_point(points, now, value):
    """Keep one point per 15 minutes. The newest point moves until its slot is over."""
    points = [p for p in points if now - KEEP <= p[0] < now]
    if len(points) > 1 and points[-1][0] - points[-2][0] < EVERY:
        points.pop()
    return points + [[int(now), round(value, 2)]]


def record(services, now):
    history = load(HISTORY)
    for service in services:
        series = history.setdefault(service["name"], {})
        for reading in service["readings"]:
            if "balance" in reading:
                label, value = reading["currency"], reading["balance"]
            else:
                over = (reading.get("resets_at") or now + 1) <= now
                label, value = reading["label"], 0 if over else reading["used"]
            series[label] = add_point(series.get(label) or [], now, value)
    save(HISTORY, history)
    return history


def main():
    args = sys.argv[1:]
    if "--claude" in args:
        try:
            save_claude(json.load(sys.stdin))
        except (OSError, ValueError):
            pass
        return
    now = time.time()
    if "--cached" in args:
        services, history = current(), load(HISTORY)
    else:
        if now - (quota.load_cache().get("updated") or 0) > quota.REFRESH_AFTER:
            quota.refresh()
        now = time.time()
        services = current()
        history = record(services, now)
    print(json.dumps({"now": now, "services": services, "history": history}))


if __name__ == "__main__":
    main()
