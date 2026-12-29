// Company: everyone who works here, one line each, as a tree: the person, Jiyu, the managers by sector
// with their agents under them, then the terminals nobody in the company opened.
// State belongs to the `factory` command: this reads `factory who --json`.

import { View, div, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { checking, exec, home, nextCommand, run, setShared, settings, shared, terminals, theme, watchFolder } from "herdr";
import { showAgent, showTerminal } from "./where.js";

const MONO = "Geist Mono";
const ROLES = { owner: "Owner", assistant: "Assistant", manager: "Manager", planner: "Planner", worker: "Worker", reviewer: "Reviewer", session: "Session" };
// Agents that are here for one task.
const TASKED = new Set(["worker", "planner", "reviewer"]);
const LOADED = { "not running": "Not running", "cut off": "Cut off", blocked: "Needs you", resting: "Resting", working: "Working" };

function age(ms) {
  const m = Math.floor((Date.now() - ms) / 60000);
  return m < 1 ? "<1m" : m < 60 ? `${m}m` : m < 1440 ? `${Math.floor(m / 60)}h` : `${Math.floor(m / 1440)}d`;
}

// The state in words. The live status goes over the loaded one, so a change shows at once.
function stateOf(x, terminal) {
  if (!terminal) return "Not running";
  if (["blocked", "error"].includes(terminal.status)) return "Needs you";
  if (terminal.status === "working") return "Working";
  if (x.state === "cut off") return "Cut off";
  return ["done", "idle"].includes(terminal.status) ? "Resting" : LOADED[x.state];
}

function managerName({ title, project }) {
  return title.toLowerCase().includes(project.toLowerCase()) ? title : `${project[0].toUpperCase()}${project.slice(1)}'s ${title}`;
}

// The page's lines from `factory who --json`, top to bottom. `live`: address → running terminal;
// `sectors`: {id: name} in order, once known; `me`: the person's name.
export function rows(who, live, sectors, me) {
  const out = [], seen = new Set();
  const row = (x, depth) => {
    const terminal = live.get(x.terminal), state = stateOf(x, terminal), manager = x.role === "manager";
    // Ended work is on the Factory page.
    if (state === "Not running" && TASKED.has(x.role)) return null;
    return {
      key: x.name, depth, role: x.role, project: manager ? x.project : null, state, model: x.model, terminal: x.terminal,
      name: x.role === "assistant" ? "Jiyu" : manager ? managerName(x) : x.role === "session" ? terminal?.program?.name ?? x.terminal : x.name.split("/")[1],
      // At rest, a title says what was finished, unless a task gave it.
      on: TASKED.has(x.role) || !["Resting", "Not running"].includes(state) ? x.on : null,
      since: state === "Not running" ? null : x.since,
      open: manager ? "chat" : terminal ? "terminal" : null,
    };
  };
  const put = (x, depth) => {
    if (seen.has(x.name)) return;
    seen.add(x.name);
    const line = row(x, depth);
    if (line) out.push(line);
    // One left out still shows what it started, in its place.
    for (const child of who.filter((c) => c.above === x.name && c.role !== "manager")) put(child, line ? depth + 1 : depth);
  };

  const person = who.find((x) => x.role === "owner"), jiyu = who.find((x) => x.role === "assistant");
  if (person) out.push({ key: person.name, depth: 0, role: person.role, name: me });
  if (jiyu) put(jiyu, 1);
  const managers = who.filter((x) => x.role === "manager"), ids = Object.keys(sectors ?? {});
  for (const id of ids.length ? ids : [null]) {
    const own = managers.filter((x) => id === null || (ids.includes(x.sector) ? x.sector : ids[0]) === id);
    if (own.length && id !== null) out.push({ key: `sector/${id}`, header: sectors[id] });
    for (const x of own) put(x, 2);
  }
  const loose = who.filter((x) => x.role === "session" && x.above === "person");
  if (loose.length) out.push({ key: "terminals", header: "Terminals" });
  for (const x of loose) put(x, 1);
  return out;
}

export default class FactoryCompany extends View {
  init(_props, cx) {
    this.who = null; // the last `who` that loaded
    this.error = "";
    this.width = 0;
    this.loading = false;
    this.again = false; // a load was asked for during one
    this.statuses = new Map(); // a listed terminal → its status as last drawn
    this.handle = cx.focus_handle();
    if (checking()) return;
    // The page takes the keyboard when it shows, so typing doesn't reach the agent behind it.
    cx.spawn(async () => {
      for (;;) {
        const command = await nextCommand().catch(() => null);
        if (command === null) return;
        if (command === "focus") this.handle.focus();
      }
    });
    this.reload(cx);
    cx.timer.every(30000, (cx) => this.reload(cx));
    cx.timer.every(60000, (cx) => cx.notify()); // the ages
    cx.spawn(async (cx) => {
      for (;;) {
        try { await watchFolder(`${home()}/.local/state/factory`); } catch { return; }
        this.reload(cx);
      }
    });
  }

  // Never two loads at once: one asked for meanwhile runs after. The last tree stays until the next is in.
  reload(cx) {
    if (this.loading) { this.again = true; return; }
    this.loading = true;
    cx.spawn(async (cx) => {
      do {
        this.again = false;
        try {
          const r = await exec(`${home()}/.local/bin/factory`, ["who", "--json"], { timeout: 120000 });
          if (r.code !== 0) throw new Error(r.stderr || r.stdout);
          this.who = JSON.parse(r.stdout);
          this.error = "";
        } catch (e) { this.error = String(e?.message ?? e).trim(); }
        cx.notify();
      } while (this.again);
      this.loading = false;
    });
  }

  // A listed agent's status changed, so what it is on and since when may have too.
  follow(live, cx) {
    let changed = false;
    for (const { terminal } of this.who ?? []) {
      if (!terminal) continue;
      const status = live.get(terminal)?.status ?? null;
      if (this.statuses.has(terminal) && this.statuses.get(terminal) !== status) changed = true;
      this.statuses.set(terminal, status);
    }
    if (changed) this.reload(cx);
  }

  // A manager's chat is on Home; anyone else has a terminal.
  open(line) {
    if (line.open === "chat") {
      setShared("factory.chat", line.key);
      return run("factory-status.home");
    }
    showAgent(line.terminal);
    showTerminal(); // a peek would stay behind the page
  }

  // ---- elements

  header(t, { header }) {
    return h_flex().h(30).flex_none().px(8).pt(8).items_center().text_size(10.5).font_medium().text_color(t.dim).child(header.toUpperCase());
  }

  // The project's logo, else its letter in the color the sidebar gives its space.
  mark(t, project) {
    const status = shared("factory.status"), space = status?.spaceOf?.[project], logo = status?.logos?.[space], color = t[shared("space.colors")?.[space]];
    return logo ? image(logo).size(16).flex_none().rounded(4)
      : h_flex().size(16).flex_none().rounded(4).items_center().justify_center().bg(color ?? t.raised).text_size(9.5).font_bold().text_color(color ? t.solid_foreground : t.muted).child(project[0].toUpperCase());
  }

  // One line, its columns at the same places whatever the depth. A narrow page has no model and no role.
  line(t, x, wide) {
    const dot = x.state === "Working" ? div().size(6).rounded_full().bg(t.working).loop("opacity", { from: 0.35, to: 1, period: 1300 })
      : div().size(5).rounded_full().bg(x.state === "Needs you" ? t.blocked : t.input);
    return h_flex().id(`who-${x.key}`).w_full().h(30).flex_none().px(8).gap(12).items_center().rounded(7).text_size(12.8)
      .when(Boolean(x.open), (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_click(() => this.open(x)))
      .child(h_flex().w(240).flex_none().pl(x.depth * 16).gap(8).items_center()
        .child(x.role === "owner" ? image("mods/factory-sidebar/avatar.png").size(16).flex_none().rounded_full() : div().w(12).flex_none().flex().items_center().child(dot))
        .when(Boolean(x.project), (el) => el.child(this.mark(t, x.project)))
        .child(div().flex_1().min_w(0).truncate().child(x.name)))
      .when(wide, (el) => el.child(div().w(64).flex_none().text_color(t.muted).child(ROLES[x.role])))
      .child(div().id(`on-${x.key}`).flex_1().min_w(0).truncate().text_color(t.muted).when(Boolean(x.on), (el) => el.tooltip(x.on).child(x.on)))
      .when(wide, (el) => el.child(div().w(112).flex_none().truncate().font_family(MONO).text_size(10.5).text_color(t.dim).child(x.model ?? "")))
      .child(div().w(80).flex_none().text_color(x.state === "Needs you" ? t.blocked : t.dim).child(x.state ?? ""))
      .child(div().w(32).flex_none().flex().justify_end().text_size(11.5).text_color(t.dim).child(x.since ? age(x.since) : ""));
  }

  render(cx) {
    const t = theme(), live = new Map(terminals().filter((x) => x.state === "live").map((x) => [x.address, x]));
    if (!checking()) this.follow(live, cx);
    const me = home().split(/[\\/]/).filter(Boolean).pop() ?? "you", wide = this.width >= 720;
    const lines = this.who ? rows(this.who, live, shared("factory.status")?.sectors, me) : [];
    return v_flex().id("factory-company").size_full().min_h(0).p(14).gap(12).bg(t.background).text_color(t.foreground)
      .track_focus(this.handle)
      .rounded(10).border_1().border_color(t.border)
      .on_size_change((size, cx) => { this.width = size.width / settings().zoom; cx.notify(); })
      .when(Boolean(this.error), (el) => el.child(div().w_full().flex_none().whitespace_normal().text_size(12).text_color(t.blocked).child(this.error)))
      .child(v_flex().id("company-tree").flex_1().min_h(0).w_full().overflow_y_scrollbar()
        .children(lines.map((x) => (x.header ? this.header(t, x) : this.line(t, x, wide)))));
  }
}
