// node --test tests/test_model.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const src = readFileSync(new URL("../mods/agent-quota/model.js", import.meta.url), "utf8");
const m = await import("data:text/javascript," + encodeURIComponent(src));
const now = 1_000_000;
const w = (label, used, inSeconds) => ({ label, used, resets_at: now + inSeconds });
const make = (name, readings, checked = now) => m.service({ name, checked, readings }, now);

test("longer window outside, countdowns and levels", () => {
  const s = make("claude", [w("5h", 95, 3600), w("wk", 52, 3 * 86400)]);
  assert.deepEqual([s.outer.label, s.inner.label, s.inner.level, s.outer.level], ["wk", "5h", "high", "ok"]);
  assert.equal(s.outer.resets, "resets in 3d");
  assert.equal(m.tooltip(s), "Claude\n5 hours (inner ring): 95% used, resets in 1h\nWeek (outer ring): 52% used, resets in 3d");
});
test("a window that has reset is an unconfirmed zero", () => {
  assert.deepEqual([make("codex", [w("5h", 80, -5)]).outer].map((l) => [l.used, l.text]), [[0, "0%?"]]);
});
test("balances have no ring and are left out of most room", () => {
  const cash = make("kimi", [{ balance: 0.62, currency: "USD" }]);
  assert.deepEqual([cash.outer, cash.balance.text, cash.balance.low], [null, "$0.62", true]);
  const a = make("codex", [w("5h", 5, 9), w("wk", 74, 99)]), b = make("grok", [w("wk", 16, 9)]);
  assert.equal(m.mostRoom([a, b, cash]).name, "grok");
  assert.equal(m.mostRoom([a, cash]), null);
});
test("old readings are marked, except Claude's", () => {
  assert.equal(make("grok", [w("wk", 1, 9)], now - 3600).stale, true);
  assert.equal(make("claude", [w("wk", 1, 9)], now - 3600).stale, false);
});
test("trend needs half an hour and stays inside the plot", () => {
  const s = make("grok", [w("wk", 16, 9)]);
  assert.equal(m.trend(s, {}, now).enough, false);
  const t = m.trend(s, { grok: { wk: [[now - 8 * 86400, 9], [now - 3600, 10], [now, 16]] } }, now);
  assert.deepEqual([t.enough, t.points.length, t.points[1].x, t.points[1].y], [true, 2, 1, 0.16]);
  assert.equal(m.nearest(t.points, 0.2).value, 10);
});
test("height follows width, count and fold", () => {
  assert.deepEqual([m.plan(377, 4, false).columns, m.plan(377, 8, false).columns], [4, 4]);
  assert.ok(m.plan(377, 8, false).height > m.plan(377, 4, false).height);
  assert.equal(m.plan(44, 4, false).rail, true);
  assert.equal(m.plan(377, 4, true).height, 28);
});
test("finds its own block in a layout", () => {
  assert.equal(m.blockId({ id: "root", children: [{ id: "a", content: { mod: "x" } }, { id: "q", content: { mod: "agent-quota" } }] }), "q");
  assert.equal(m.blockId({ id: "root" }), null);
});
test("bars: one column, as tall as the limits, no ring names", () => {
  const p = m.plan(249, 3, false, [2, 1, 0]);
  assert.deepEqual([p.columns, p.height], [1, m.HEADER + 56 + 40 + 24 + m.TREND_H + m.PAD]);
  assert.equal(m.plan(249, 3, true, [2, 1, 0]).height, 28);
  assert.equal(m.plan(44, 3, false, [2, 1, 0]).rail, true);
  assert.equal(m.tooltip(make("claude", [w("5h", 9, 3600), w("wk", 5, 86400)]), true), "Claude\n5 hours: 9% used, resets in 1h\nWeek: 5% used, resets in 1d");
});
test("colab units become hours per GPU, and the table makes the panel taller", () => {
  const colab = make("colab", [{ balance: 599.98, currency: "CU" }]);
  assert.equal(colab.balance.text, "600 CU");
  assert.deepEqual(m.gpuHours(colab).map((g) => [g.name, g.memory, g.hours])[2], ["A100", "40 GB", "~86 h"]);
  assert.equal(m.gpuHours(make("kimi", [{ balance: 5, currency: "USD" }])), null);
  for (const bars of [null, [2, 0]]) {
    assert.equal(m.plan(249, 2, false, bars, true).height - m.plan(249, 2, false, bars).height, m.GPUS_H);
  }
  assert.equal(m.plan(249, 2, true, null, true).height, 28);
});
