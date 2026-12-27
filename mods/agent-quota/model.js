// What the panel shows, worked out from collect.py's JSON. No imports, so Node can test it.

export const SERVICES = {
  claude: { title: "Claude", icon: "icons/claude.svg" },
  codex: { title: "Codex", icon: "icons/codex.svg" },
  gemini: { title: "Gemini", icon: "icons/antigravity.svg" },
  grok: { title: "Grok", icon: "icons/grok.svg", tint: true },
  minimax: { title: "MiniMax" },
  deepseek: { title: "DeepSeek" },
  kimi: { title: "Kimi", icon: "icons/kimi.svg" },
  openrouter: { title: "OpenRouter" },
};

const WINDOW_NAMES = { "5h": "5 hours", wk: "Week", day: "Day", mo: "Month", limit: "Limit", used: "Used" };
export const windowName = (label) => WINDOW_NAMES[label] ?? label;

const STALE = 30 * 60;
const CODEX_LOG_OLD = 24 * 3600;

export function duration(seconds) {
  const m = Math.max(1, Math.round(seconds / 60));
  if (m < 60) return `${m}m`;
  if (m < 24 * 60) return `${Math.round(m / 60)}h`;
  return `${Math.round(m / 1440)}d`;
}

export function money(amount, currency) {
  const sign = { USD: "$", CNY: "\u00a5" }[currency];
  return sign ? `${sign}${amount.toFixed(2)}` : `${amount.toFixed(2)} ${currency}`;
}

// One limit, now. A window that has reset counts as 0 until the next reading.
function limit(reading, now) {
  const over = Boolean(reading.resets_at) && reading.resets_at <= now;
  const used = over ? 0 : Math.min(100, Math.max(0, reading.used));
  return {
    label: reading.label,
    used,
    text: over ? "0%?" : `${Math.round(used)}%`,
    resets: !over && reading.resets_at ? `resets in ${duration(reading.resets_at - now)}` : "",
    level: used >= 90 ? "high" : used >= 70 ? "warn" : "ok",
  };
}

export function service(entry, now) {
  const known = SERVICES[entry.name] ?? { title: entry.name };
  const limits = entry.readings.filter((r) => "used" in r).map((r) => limit(r, now));
  const balance = entry.readings.find((r) => "balance" in r);
  // Claude is only read while Claude Code runs, and does not change much while it does not.
  const stale = entry.name !== "claude" && now - entry.checked > STALE
    || entry.readings.some((r) => r.logged && now - r.logged > CODEX_LOG_OLD);
  return {
    name: entry.name, ...known, limits, stale,
    balance: balance ? { text: money(balance.balance, balance.currency), low: balance.balance < 1, currency: balance.currency } : null,
    // The longest window goes outside.
    outer: limits.at(-1) ?? null,
    inner: limits.length > 1 ? limits[0] : null,
    checked: duration(now - entry.checked),
  };
}

// The service with the most room: its fullest limit is the lowest. Balances don't compare.
export function mostRoom(services) {
  const fullest = (s) => Math.max(...s.limits.map((l) => l.used));
  const limited = services.filter((s) => s.limits.length && !s.stale);
  if (limited.length < 2) return null;
  return limited.reduce((best, s) => (fullest(s) < fullest(best) ? s : best));
}

export function tooltip(s, bars = false) {
  const ring = (l) => (s.inner && !bars ? (l === s.outer ? " (outer ring)" : l === s.inner ? " (inner ring)" : "") : "");
  const lines = s.limits.map((l) => `${windowName(l.label)}${ring(l)}: ${l.text} used${l.resets ? `, ${l.resets}` : ""}`);
  if (s.balance) lines.push(`${s.balance.text} left`);
  if (s.stale) lines.push("Old reading");
  return `${s.title}\n${lines.join("\n")}`;
}

// The trend for one service: x and y from 0 to 1 over the last seven days.
export function trend(s, history, now, days = 7) {
  const label = s.outer?.label ?? s.balance?.currency;
  const points = (history?.[s.name]?.[label] ?? []).filter(([at]) => at >= now - days * 86400);
  const top = s.outer ? 100 : Math.max(1, ...points.map((p) => p[1]));
  return {
    label, points: points.map(([at, value]) => ({
      at, value, x: 1 - (now - at) / (days * 86400), y: Math.min(1, Math.max(0, value / top)),
      text: s.outer ? `${Math.round(value)}%` : money(value, label),
    })),
    enough: points.length > 1 && points.at(-1)[0] - points[0][0] >= 1800,
  };
}

export const nearest = (points, x) => points.reduce((a, b) => (Math.abs(b.x - x) < Math.abs(a.x - x) ? b : a));

// Sizes. `rail`: a narrow sidebar, one small ring per row.
export const HEADER = 24, CELL_H = 92, CELL_W = 80, TREND_H = 74, RAIL_ROW = 36, PAD = 8;
// One service as bars: its name, then a line per limit.
export const BAR_LINE = 16, BAR_PAD = 4;
export const barsHeight = (limits) => 2 * BAR_PAD + BAR_LINE * (1 + limits);
export const limitCount = (entry) => entry.readings.filter((r) => "used" in r).length;
// `bars`: how many limits each service has, to show bars instead of rings.
export function plan(width, count, folded, bars = null) {
  if (width < 130) return { rail: true, columns: 1, height: count * RAIL_ROW + PAD };
  const columns = Math.max(1, Math.min(count || 1, Math.floor((width - 2 * PAD) / CELL_W)));
  if (folded) return { rail: false, columns, height: HEADER + 4 };
  if (bars && count) {
    const rows = bars.reduce((sum, limits) => sum + barsHeight(limits), 0);
    return { rail: false, columns: 1, height: HEADER + rows + TREND_H + PAD };
  }
  const body = count ? Math.ceil(count / columns) * CELL_H + TREND_H : 48;
  return { rail: false, columns, height: HEADER + body + PAD };
}

// The id of the layout block holding this mod, or null (a tab or a pane).
export function blockId(node, mod = "agent-quota") {
  if (!node) return null;
  if (node.content?.mod === mod) return node.id;
  for (const child of node.children ?? []) {
    const id = blockId(child, mod);
    if (id) return id;
  }
  return null;
}
