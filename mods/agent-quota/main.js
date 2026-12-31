// Agent Quota: what is used of each AI service. Two rings per service (outer: the longer
// window, inner: 5 hours), or a bar per limit, or a balance, and a seven-day trend for the one you pick.
import { View, div, svg, image, PathBuilder } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { appHome, checking, exec, layout, props, readTextFile, run, settings, theme, window as appWindow } from "herdr";
import { HEADER, CELL_H, BAR_LINE, BAR_PAD, GPUS_H, GPU_NOTE, PAD, TREND_H, RAIL_ROW, barsHeight, blockId, gpuHours, limitCount, mostRoom, nearest, plan, service, tooltip, trend, windowName } from "./model.js";

const REFRESH_MS = 60000;
const PLOT_H = 40;

const fade = (color, alpha) => color.slice(0, 7) + Math.round(alpha * 255).toString(16).padStart(2, "0");
const levelColor = (t, level) => (level === "high" ? t.blocked : level === "warn" ? t.working : t.accent);

// An arc from the top, clockwise. `part` is 0 to 1.
function arc(size, radius, stroke, part, color) {
  const c = size / 2;
  const at = (p) => [c + radius * Math.sin(2 * Math.PI * p), c - radius * Math.cos(2 * Math.PI * p)];
  let path = PathBuilder.stroke(stroke).move_to(...at(0));
  // Two halves: one arc cannot be a full circle.
  if (part > 0.5) path = path.arc_to(radius, radius, 0, false, true, ...at(0.5));
  path = path.arc_to(radius, radius, 0, false, true, ...at(Math.min(part, 0.9999)));
  return globalThis.window.paint_path(path.build(), color).absolute().top(0).left(0).size(size);
}

function mark(t, s, size) {
  if (!s.icon) return div().text_size(size - 2).font_semibold().text_color(t.foreground).child(s.title[0]);
  return s.tint ? svg(s.icon).size(size).text_color(t.foreground) : image(s.icon).w(size).h(size);
}

function rings(t, s, size) {
  const stroke = size > 40 ? 5 : 3;
  const outer = size / 2 - stroke / 2 - 1;
  const track = fade(t.foreground, 0.12);
  const ring = (l, radius) => [
    arc(size, radius, stroke, 1, track),
    ...(l.used >= 0.5 ? [arc(size, radius, stroke, l.used / 100, levelColor(t, l.level))] : []),
  ];
  return div().relative().size(size).flex_none().flex().items_center().justify_center()
    .when(s.stale, (el) => el.opacity(0.5))
    .children(s.outer ? ring(s.outer, outer) : [arc(size, outer, 1, 1, track)])
    .children(s.inner ? ring(s.inner, outer - stroke - 2) : [])
    .child(mark(t, s, size > 40 ? 15 : 10));
}

export default class AgentQuota extends View {
  init(_props, cx) {
    this.data = null;
    this.error = null;
    this.size = { width: 0, height: 0 };
    this.folded = localStorage.getItem("folded") === "1";
    this.picked = localStorage.getItem("picked");
    this.bars = localStorage.getItem("view") === "bars";
    this.hover = null;
    if (checking()) return;
    cx.spawn(async (cx) => {
      await this.load(cx, ["--cached"]);
      await this.load(cx, []);
    });
    cx.timer.every(REFRESH_MS, (cx) => {
      if (appWindow()?.visible !== false) cx.spawn((cx) => this.load(cx, []));
    });
  }

  async load(cx, args) {
    if (this.loading) return;
    this.loading = true;
    try {
      // For previews and tests: a file with the same JSON, instead of this computer's usage.
      const sample = props()?.sample;
      const r = sample ? { code: 0, stdout: await readTextFile(sample) } : await exec("python3", [`${appHome()}/mods/agent-quota/collect.py`, ...args], { timeout: 90000 });
      if (r.code !== 0) throw new Error(r.stderr.trim().split("\n").at(-1) || "collect.py failed");
      this.data = JSON.parse(r.stdout);
      this.error = null;
    } catch (e) {
      this.error = String(e?.message ?? e);
    } finally {
      this.loading = false;
    }
    this.fit();
    cx.notify();
  }

  // In a layout, the block stays as tall as its content. Called from events, not from render.
  fit() {
    const zoom = settings().zoom || 1;
    const { width, height } = this.size;
    if (!this.data || !width) return;
    const wanted = plan(width / zoom, this.data.services.length, this.folded, this.barCounts(), this.gpusOpen()).height;
    if (Math.abs(height / zoom - wanted) <= 1) return;
    const id = blockId(layout());
    if (id) run("layout.resize", { id, px: wanted });
  }

  gpusOpen() {
    const services = this.data?.services ?? [];
    return (services.find((s) => s.name === this.picked) ?? services[0])?.name === "colab";
  }

  barCounts() {
    return this.bars ? (this.data?.services ?? []).map(limitCount) : null;
  }

  pick(s, cx) {
    this.picked = s.name;
    this.hover = null;
    localStorage.setItem("picked", s.name);
    this.fit();
    cx.notify();
  }

  barRow(t, s, picked, width) {
    const track = Math.max(20, width - 2 * PAD - 2 * 6 - 24 - 34 - 2 * 6);
    const line = (l) => h_flex().h(BAR_LINE).gap(6).items_center().text_size(11)
      .child(div().w(24).flex_none().text_color(t.muted).child(l.label))
      .child(div().w(track).h(4).flex_none().rounded(2).overflow_hidden().bg(fade(t.foreground, 0.12))
        .when(l.used >= 0.5, (el) => el.child(div().h(4).rounded(2).w(Math.max(3, track * l.used / 100)).bg(levelColor(t, l.level)))))
      .child(div().w(34).flex_none().flex().justify_end().font_medium().text_color(l.level === "high" ? t.blocked : t.foreground).child(l.text));
    return v_flex().id(`quota-${s.name}`).h(barsHeight(s.limits.length)).flex_none().px(6).py(BAR_PAD).rounded(6)
      .cursor_pointer()
      .when(picked, (el) => el.bg(fade(t.foreground, 0.06)))
      .hover((el) => el.bg(fade(t.foreground, 0.09)))
      .tooltip(tooltip(s, true))
      .on_click((_e, cx) => this.pick(s, cx))
      .child(h_flex().h(BAR_LINE).gap(6).items_center()
        .child(div().w(14).flex_none().flex().justify_center().child(mark(t, s, 13)))
        .child(div().flex_1().min_w(0).truncate().font_medium().child(s.title))
        .when(Boolean(s.balance), (el) => el.child(div().flex_none().text_size(11).font_medium()
          .text_color(s.balance.low ? t.blocked : t.foreground).child(s.balance.text))))
      .child(v_flex().when(s.stale, (el) => el.opacity(0.5)).children(s.limits.map(line)));
  }

  cell(t, s, picked) {
    const value = (l) => h_flex().h(14).gap(4).items_center().justify_center().text_size(11)
      .child(div().text_color(t.muted).child(l.label))
      .child(div().font_medium().text_color(l.level === "high" ? t.blocked : t.foreground).child(l.text));
    return v_flex().id(`quota-${s.name}`).flex_1().min_w(0).h(CELL_H).pt(6).gap(3).items_center().rounded(6)
      .cursor_pointer()
      .when(picked, (el) => el.bg(fade(t.foreground, 0.06)))
      .hover((el) => el.bg(fade(t.foreground, 0.09)))
      .tooltip(tooltip(s))
      .on_click((_e, cx) => this.pick(s, cx))
      .child(rings(t, s, 50))
      .children([s.inner, s.outer].filter(Boolean).map(value))
      .when(Boolean(s.balance), (el) => el.child(div().text_size(12).font_medium()
        .text_color(s.balance.low ? t.blocked : t.foreground).child(s.balance.text)));
  }

  gpuTable(t, rows) {
    const line = (name, memory, hours) => h_flex().h(BAR_LINE).gap(6).items_center()
      .child(div().flex_1().min_w(0).truncate().child(name))
      .child(div().w(48).flex_none().flex().justify_end().child(memory))
      .child(div().w(52).flex_none().flex().justify_end().child(hours));
    return v_flex().id("quota-gpus").h(GPUS_H).flex_none().px(PAD + 6).pt(8).text_size(11).tooltip(GPU_NOTE)
      .child(line("GPU", "Memory", "Hours left").text_color(t.muted))
      .children(rows.map((r) => line(r.name, r.memory, r.hours)));
  }

  trendView(t, s, now) {
    const { points, enough, label } = trend(s, this.data.history, now);
    const width = Math.max(40, this.size.width / (settings().zoom || 1) - 2 * PAD);
    const at = this.hover === null || !enough ? null : nearest(points, this.hover);
    const x = (p) => p.x * width;
    const y = (p) => 1 + (1 - p.y) * (PLOT_H - 2);
    const caption = at
      ? `${at.text}, ${new Date(at.at * 1000).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}`
      : s.outer?.resets ?? "";
    const plot = div().id("quota-plot").relative().w(width).h(PLOT_H).border_b(1).border_color(fade(t.foreground, 0.15));
    if (enough) {
      let line = PathBuilder.stroke(1.5).move_to(x(points[0]), y(points[0]));
      for (const p of points.slice(1)) line = line.line_to(x(p), y(p));
      const last = points.at(-1);
      const area = PathBuilder.fill().add_polygon([[x(points[0]), PLOT_H], ...points.map((p) => [x(p), y(p)]), [x(last), PLOT_H]]);
      const layer = (path, color) => globalThis.window.paint_path(path.build(), color).absolute().top(0).left(0).w(width).h(PLOT_H);
      const point = at ?? last;
      plot.child(layer(area, fade(t.accent, 0.14))).child(layer(line, t.accent))
        .when(Boolean(at), (el) => el.child(div().absolute().top(0).left(x(point)).w(1).h(PLOT_H).bg(fade(t.foreground, 0.3))))
        .child(div().absolute().left(Math.min(width - 6, x(point) - 3)).top(Math.max(0, y(point) - 3)).size(6).rounded_full().bg(t.accent))
        .on_mouse_move((e, cx) => {
          if (!e.local_position) return;
          this.hover = e.local_position.x / (this.size.width - 2 * PAD * (settings().zoom || 1));
          cx.notify();
        })
        .on_hover((inside, cx) => {
          if (!inside) { this.hover = null; cx.notify(); }
        });
    } else {
      plot.flex().items_center().justify_center().text_size(11).text_color(t.muted).child("The trend starts after 30 minutes");
    }
    return v_flex().h(TREND_H).px(PAD).pt(8).gap(4)
      .child(h_flex().justify_between().text_size(11).text_color(t.muted)
        .child(div().truncate().child(`${s.title}, ${s.outer ? label === "wk" ? "weekly limit" : `${windowName(label).toLowerCase()} limit` : "balance"}, last 7 days`))
        .child(div().flex_none().child(caption)))
      .child(plot);
  }

  render() {
    const t = theme();
    // The clock moves on between readings, so countdowns and resets stay right.
    const now = props()?.sample ? this.data?.now ?? 0 : Date.now() / 1000;
    const list = (this.data?.services ?? []).map((s) => service(s, now));
    const width = this.size.width / (settings().zoom || 1);
    const p = plan(width, list.length, this.folded, this.barCounts());
    const root = v_flex().id("quota").size_full().min_h(0).overflow_hidden().text_size(12).text_color(t.foreground)
      .on_size_change((size, cx) => {
        const before = this.size;
        this.size = size;
        // A new width can change the number of rows. Heights are only corrected on new data, so
        // a sidebar too short for the panel cannot start a loop.
        if (before.width !== size.width) this.fit();
        cx.notify();
      });
    if (!width) return root;
    if (p.rail) {
      return root.items_center().children(list.map((s) => div().id(`quota-${s.name}`).h(RAIL_ROW).flex().items_center()
        .tooltip(tooltip(s)).child(rings(t, s, 28))));
    }

    const picked = list.find((s) => s.name === this.picked) ?? list[0];
    const best = mostRoom(list);
    const gpus = gpuHours(picked);
    const table = (el) => el.child(this.gpuTable(t, gpus));
    root.child(h_flex().h(HEADER).px(PAD).flex_none().items_center().justify_between().text_size(11).text_color(t.muted)
      .child(h_flex().id("quota-fold").gap(4).items_center().cursor_pointer().font_semibold()
        .hover((el) => el.text_color(t.foreground))
        .on_click((_e, cx) => {
          this.folded = !this.folded;
          localStorage.setItem("folded", this.folded ? "1" : "0");
          this.fit();
          cx.notify();
        })
        .child(svg(`mods/workspace-chrome/chevron-${this.folded ? "right" : "down"}.svg`).size(11).flex_none())
        .child("Quota"))
      .child(h_flex().gap(4).min_w(0).items_center()
        .child(div().id("quota-note").min_w(0).truncate()
          .when(Boolean(this.error && this.data), (el) => el.tooltip(this.error))
          .child(this.error && this.data ? "Could not refresh" : best ? `Most room: ${best.title}` : ""))
        .when(!this.folded && list.length > 0, (el) => el.child(div().id("quota-view").size(20).flex_none().flex().items_center().justify_center()
          .rounded(4).cursor_pointer().hover((s) => s.bg(fade(t.foreground, 0.09)).text_color(t.foreground))
          .tooltip(this.bars ? "Show circles" : "Show bars")
          .on_click((_e, cx) => {
            this.bars = !this.bars;
            localStorage.setItem("view", this.bars ? "bars" : "circles");
            this.fit();
            cx.notify();
          })
          .child(svg(`mods/agent-quota/${this.bars ? "circles" : "bars"}.svg`).size(13))))));
    if (this.folded) return root;
    if (!list.length) {
      return root.child(div().px(PAD).text_size(11).text_color(t.muted)
        .child(this.error ? `Could not read usage: ${this.error}` : this.data ? "No AI service found on this computer" : "Reading usage\u2026"));
    }
    if (this.bars) {
      return root
        .child(v_flex().px(PAD).flex_none().children(list.map((s) => this.barRow(t, s, s === picked, width))))
        .when(Boolean(gpus), table)
        .child(this.trendView(t, picked, now));
    }
    const rows = [];
    for (let i = 0; i < list.length; i += p.columns) rows.push(list.slice(i, i + p.columns));
    return root
      .child(v_flex().px(PAD).flex_none().children(rows.map((row) => h_flex().gap(4)
        .children(row.map((s) => this.cell(t, s, s === picked)))
        // Keeps the last row's cells as wide as the others.
        .children(Array.from({ length: p.columns - row.length }, () => div().flex_1())))))
      .when(Boolean(gpus), table)
      .child(this.trendView(t, picked, now));
  }
}
