import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";
import { readFileSync } from "node:fs";
import { NODE, reads } from "./kit.mjs";

export const ROOT = new URL("../../../", import.meta.url).pathname.replace(/\/$/, "");
const here = (f) => new URL(f, import.meta.url).href;
registerHooks({
  resolve(spec, context, next) {
    if (spec === "herdr") return { url: here("./herdr.mjs"), shortCircuit: true };
    if (spec === "gpui-kit" || spec === "gpui-base") return { url: here("./kit.mjs"), shortCircuit: true };
    return next(spec, context);
  },
  load(url, context, next) {
    const out = next(url, context);
    return url.startsWith(pathToFileURL(ROOT).href) ? { ...out, format: "module" } : out;
  },
});
const FactoryHome = (await import(pathToFileURL(`${ROOT}/factory-home/main.js`).href)).default;
const FactoryStatus = (await import(pathToFileURL(`${ROOT}/factory-status/main.js`).href)).default;

export const walk = (node, fn) => { if (!node?.[NODE]) return; const n = node[NODE]; fn(n); n.children.forEach((c) => walk(c, fn)); };
export const byId = (tree, id) => { let hit = null; walk(tree, (n) => { if (n.id === id) hit = n; }); return hit; };
export const texts = (node) => node.children.flatMap((c) => (c?.[NODE] ? texts(c[NODE]) : [String(c)]));

// What stands in the center of a frame: "chat:<id>", "nothing", or "-" (dashboard only).
export function centerOf(tree) {
  let center = "-", hidden = false;
  walk(tree, (n) => {
    if (n.id === "home-nothing") center = "nothing";
    if (typeof n.id === "string" && n.id.startsWith("home-thread-")) { center = `chat:${n.id.slice(12)}`; hidden = n.styles.some(([k, a]) => k === "opacity" && a[0] === 0); }
  });
  return { center, hidden };
}

const Sidebar = (await import(pathToFileURL(`${ROOT}/factory-sidebar/main.js`).href)).default;
const Board = (await import(pathToFileURL(`${ROOT}/factory-board/main.js`).href)).default;
export const find = (n, id) => n?.id === id ? n : n?.children?.map(c => find(c, id)).find(Boolean);

const NOW = 1_800_000_000_000;
export function data() {
  const manager = (project, terminal) => ({ terminal, title: "Manager", space: `sp-${project}` });
  const project = (name, terminal, managers = []) => ({ project: name, manager: manager(name, terminal), managers, question: null, tasks: [], reports: [], measures: [], lessons: [], performance: { finished: 0, passed: 0 }, logo: null,
    chat: [{ manager: "manager", by: "manager", at: 5, text: `Hello from ${name}` }] });
  return {
    projects: [project("blog", "m-blog"), project("shop", "m-shop", [{ id: "design", title: "Designer", terminal: "m-design" }, { id: "gone", title: "Gone", terminal: "m-gone" }])],
    page: { sections: [{ id: "briefing", title: "Briefing" }, { id: "issues", title: "Issues" }], briefing: { at: NOW, text: "shop is fine." }, jiyu: "j", on: null, seen: null, picture: null, read: { jiyu: 1 },
      chat: [{ by: "jiyu", at: 1, text: "hello" }],
      issues: [7, 8].map((id) => ({ id, status: "jiyu", title: `Issue ${id}`, text: `Issue ${id}`, thread: [], due: null, at: 1 })) },
  };
}

export async function world({ carry = true, store = {}, files = [], load = "ok", dashboard = true } = {}) {
  const W = globalThis.W = {
    layout: JSON.parse(readFileSync(new URL("../../../../layouts/herdr-factory.json", import.meta.url))), part: {}, boardMounts: 0, boardCloses: 0, calls: [], time: NOW, timers: [], pending: [], shared: new Map(Object.entries(store)), files: new Map(files), watchers: [], notes: [], frames: [], load, listener: null, drawing: false, keyboard: null,
    stack: "work", data: data(), carry, commands: [],
    terminals: ["j", "m-blog", "m-shop", "m-design"].map((address) => ({ address, state: "live", status: "idle", argv: ["agent"], cwd: "/scratch/x" })).concat({ address: "l", state: "live", status: "idle", argv: ["/etc/profiles/per-user/home/bin/life"], cwd: "/scratch/life" }),
    tabs: { home: { space: "sp-jiyu", panes: [{ pane: "J", terminal: "j" }, ...(dashboard ? [{ pane: "D", mod: "factory-home" }] : [])], focus: "J", zoomed: null }, life: { space: "sp-jiyu", panes: [{ pane: "L", terminal: "l" }], focus: "L", zoomed: null }, proj: { space: "sp-shop", panes: [{ pane: "P", terminal: "m-shop" }], focus: "P", zoomed: null } },
    active: { space: "sp-shop" }, tabIn: { "sp-jiyu": "home", "sp-shop": "proj" },
    home: null, status: null,
  };
  Object.defineProperty(W, "stack", { get: () => find(W.layout, "main-stack").active, set: (v) => { find(W.layout, "main-stack").active = v; }, configurable: true });
  W.tabs.blog = {space:"sp-blog", panes:[{pane:"B", terminal:"m-blog"},{pane:"BB", mod:"factory-board"}], focus:"B", zoomed:null};
  W.tabs.design = {space:"sp-shop", panes:[{pane:"H", terminal:"m-design"}], focus:"H", zoomed:null};
  W.tabs.proj.panes.push({pane:"PB", mod:"factory-board"});
  W.tabIn["sp-blog"] = "blog";
  W.terminals.forEach(t => {
    if(t.address.startsWith("m-")) t.argv = ["/scratch/home/.local/bin/factory", "manager", t.address === "m-blog" ? "blog" : "shop", t.address === "m-design" ? "design" : "manager"];
    if(t.address === "j") t.argv = ["/scratch/home/.local/bin/factory", "jiyu", "run"];
  });
  Date.now = () => W.time;
  W.files.set("/scratch/home/.local/state/factory/jiyu.json", JSON.stringify({ terminal: "j", space: "sp-jiyu" }));
  W.syncFiles = () => W.files.set("/scratch/home/.local/state/factory/home.json", JSON.stringify(W.data.page));
  W.syncFiles();
  const tabOf = () => W.tabIn[W.active.space];
  W.panes = () => Object.entries(W.tabs).flatMap(([tab, t]) => t.panes.map((p) => ({ pane: p.pane, mod: p.mod, terminal: p.terminal ?? null, tab, zoomed: t.zoomed === p.pane, focused: !W.blockFocus && t.focus === p.pane, cwd: "/scratch/x" })));
  W.focused = () => { const tab = tabOf(), t = W.tabs[tab]; if (W.blockFocus) return {space:W.active.space,tab,pane:null,terminal:W.agentChoice,shown:null,agent:W.agentChoice,cwd:"/scratch/x"}; const p = t.panes.find((p) => p.pane === t.focus); return { space: W.active.space, tab, pane: t.focus, terminal: p?.terminal ?? null, shown: null, agent: W.agentChoice ?? null, cwd: "/scratch/x" }; };
  W.spaces = () => Object.entries(W.tabs).map(([id, t]) => ({ id: t.space, active: t.space === W.active.space, name: t.space, tabs: Object.entries(W.tabs).filter(([, o]) => o.space === t.space).map(([x]) => ({ id: x, name: x, active: W.tabIn[t.space] === x })) })).filter((s, i, all) => all.findIndex((o) => o.id === s.id) === i);
  W.exec = (cmd, args) => {
    W.calls.push([cmd, args]);
    const ok = (stdout = "") => Promise.resolve({ code: 0, stdout, stderr: "" });
    if (cmd.endsWith("/factory")) {
      const [verb, rest] = args;
      if (verb === "status" || verb === "home" && !rest) {
        if (W.load === "hang") return new Promise(() => {});
        if (W.load === "fail") return Promise.resolve({ code: 1, stdout: "", stderr: "factory broke" });
        return ok(JSON.stringify(verb === "status" ? W.data.projects : W.data.page));
      }
      return ok(verb === "config" ? "{}" : verb === "approval" ? "null" : "");
    }
    if (cmd === "git") return Promise.resolve({ code: 1, stdout: "", stderr: "fatal: not a git repository" });
    if (cmd === "/usr/bin/python3") return ok('{"stamp":""}\n');
    if (cmd === "/bin/sh" && args[1].includes("drafts")) { W.files.set(args[3], args[4]); return ok(); }
    return ok();
  };
  // The focused agent is the one in the tab now on show.
  const follow = () => {
    W.blockFocus = null;
    const t = W.tabs[tabOf()], terminal = t?.panes.find((p) => p.pane === t.focus)?.terminal;
    if (terminal) W.agentChoice = terminal;
  };
  const apply = ([name, args = {}]) => {
    W.commands.push(name);
    W.commandArgs ??= []; W.commandArgs.push([name, structuredClone(args)]);
    const all = () => Object.entries(W.tabs);
    const paneTarget = () => { for (const [id, t] of all()) { const p = t.panes.find((p) => (args.pane ? p.pane === args.pane : p.terminal === args.terminal)); if (p) return [id, t, p]; } throw new Error(`no pane ${JSON.stringify(args)}`); };
    if (name === "space.select") { W.active.space = args.id; follow(); }
    else if (name === "tab.select") { W.active.space = W.tabs[args.id].space; W.tabIn[W.active.space] = args.id; follow(); }
    else if (name === "layout.select") { find(W.layout, args.stack).active = args.child; }
    else if (name === "layout.set") throw new Error("navigation must never save a layout");
    else if (name === "agent.focus") {
      const t = W.terminals.find(t => t.address === args.terminal && t.state === "live" && t.status);
      if (!t || W.refuseAgentFocus) return;
      W.agentChoice = t.address;
      // As in the real app, this also brings the agent's tab back.
      const at = all().find(([, x]) => x.panes.some((p) => p.terminal === t.address));
      if (at) { W.active.space = at[1].space; W.tabIn[at[1].space] = at[0]; }
    }
    else if (name === "pane.focus" && args.terminal && W.stack === "project" && find(W.layout, "project-mode").active === "project-terminal") {
      W.blockFocus = args.terminal;
    }
    else if (name === "pane.focus") { W.blockFocus = null; const [, t, p] = paneTarget(); const [id] = paneTarget(); W.active.space = t.space; W.tabIn[t.space] = id; t.focus = p.pane; if (t.zoomed && W.carry) t.zoomed = p.pane; }
    else if (name === "pane.zoom") { const [, t, p] = paneTarget(); if (t.panes.length < 2) return; if (t.zoomed === p.pane) t.zoomed = null; else { t.zoomed = p.pane; t.focus = p.pane; } }
    else if (name === "pane.split") { const [, t] = paneTarget(); t.panes.push({ pane: "D", mod: args.mod }); t.focus = "D"; t.zoomed = null; W.mountHome(); }
    else if (name.startsWith("factory-status.")) { const c = name.slice(15), resolve = W.listener; if (!resolve) throw new Error("nobody listens"); W.listener = null; resolve(c); }
    else if (name === "layout.show" || name === "layout.hide") { const node = find(W.layout, args.id); if (node) node.hidden = name === "layout.hide"; }
    else if (name === "layout.resize") { find(W.layout, args.id).size = {px:args.px}; }
    else if (!["terminal.show", "terminal.peek", "layout.show", "layout.hide", "factory-board.focus", "factory-changes.focus"].includes(name)) throw new Error(`unknown command ${name}`);
  };
  // The real app can move the focus during the call itself: the bottom line sees that, and runs, before the
  // mod's next line. A test turns this on with W.eager.
  W.during = (name, args) => {
    if (!W.eager || W.syncing || !["space.select", "tab.select"].includes(name)) return false;
    W.commands.push(name);
    apply([name, args]);
    W.commands.pop();
    W.syncing = true;
    try { as(W.status, () => W.status.sync(W.status.cx)); } finally { W.syncing = false; }
    return true;
  };
  // What the person sees of the Home pane, or null while it is not on screen.
  W.visible = () => tabOf() === "home" && W.stack === "work" && W.tabs.home.panes.some((p) => p.pane === "D") && [null, "D"].includes(W.tabs.home.zoomed);
  // Every render goes through here, so that a write inside one fails.
  W.drawn = (render) => {
    const before = W.drawing;
    W.drawing = true;
    try { return render(); } finally { W.drawing = before; }
  };
  // Each copy of a mod reads its own layout props, and only from props().
  const as = (view, run) => {
    const before = W.part;
    W.part = view.part;
    try { return run(); } finally { W.part = before; }
  };
  const drawOne = (view) => view && as(view, () => view.render(view.cx));
  W.draw = () => {
    if (W.drawing) return;
    W.drawn(() => {
      drawOne(W.status);
      W.boardTree = drawOne(W.board);
      W.chatTree = drawOne(W.conversation);
      W.headerTree = drawOne(W.header);
      if (W.home) { W.tree = drawOne(W.home); if (W.visible()) W.frames.push(centerOf(W.tree)); }
    });
  };
  // Herdr makes a selection later than the call, so a tick of a mod can still see what was there. What is
  // run after a selection waits behind it, in order.
  const LATE = ["space.select", "tab.select", "layout.select"];
  W.late = [];
  const land = () => { for (const command of W.late.splice(0)) { apply(command); W.draw(); } };
  const flush = async () => {
    for (let i = 0; i < 50; i++) {
      await new Promise((r) => setImmediate(r));
      if (!W.pending.length) return;
      const next = W.pending.shift();
      if (W.late.length || LATE.includes(next[0])) {
        // A tick of the bottom line, every 100 ms, comes first.
        if (!W.late.length) W.timers.push({ at: W.time + 101, fn: land, cx: {} });
        W.late.push(next);
      } else apply(next);
      W.draw();
    }
    throw new Error("commands never stop");
  };
  W.turn = async (fn) => { fn(); W.draw(); await flush(); W.draw(); };
  const context = () => {
    const cx = { dead: false, notify: () => { reads("cx.notify"); W.draw(); }, spawn: (fn) => { reads("cx.spawn"); const p = Promise.resolve(fn(cx)); p.catch((e) => { throw e; }); return p; }, sleep: () => Promise.resolve(), open_url() {}, write_to_clipboard() {}, focus_handle: () => ({focus(){}}), stop_propagation() {} };
    cx.timer = { after: (ms, fn) => { reads("cx.timer.after"); W.timers.push({ at: W.time + ms, fn, cx }); }, every: (ms, fn) => { reads("cx.timer.every"); W.timers.push({ at: W.time + ms, fn, cx, every: ms }); } };
    return cx;
  };
  const mount = (Class, props = {}) => {
    const view = new Class();
    view.part = props;
    view.cx = context();
    as(view, () => view.init({}, view.cx));
    return view;
  };
  W.mount = mount;
  W.sidebar = new Sidebar();
  W.mountHome = () => { W.home = mount(FactoryHome); };
  W.unmountHome = async () => { const view = W.home; view.cx.dead = true; await view.close(); W.home = null; };
  W.advance = async (ms) => {
    const end = W.time + ms;
    for (;;) {
      const next = W.timers.filter((t) => !t.cx.dead && t.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      W.timers.splice(W.timers.indexOf(next), 1);
      W.time = next.at;
      if (next.every) W.timers.push({ ...next, at: next.at + next.every });
      await W.turn(() => next.fn(next.cx));
    }
    W.time = end;
  };
  W.status = mount(FactoryStatus);
  if (dashboard) W.mountHome();
  W.conversation = mount(FactoryHome, {conversation:true});
  W.header = mount(FactoryHome, {header:true});
  W.board = mount(Board, {follow:true}); W.boardMounts++;
  W.dashboard = mount(FactoryHome, {dashboard:true});
  await flush();
  await W.advance(2000);
  return W;
}
export const settle = (ms = 2500) => globalThis.W.advance(ms);
export const click = async (id) => { const W = globalThis.W, n = byId(W.tree, id); if (!n?.handlers.on_click) throw new Error(`nothing to click: ${id}`); await W.turn(() => n.handlers.on_click({}, W.home.cx)); };
export const command = async (name) => { const W = globalThis.W; await W.turn(() => W.pending.push([`factory-status.${name}`])); };
export const touch = async () => { const W = globalThis.W; W.syncFiles(); await W.turn(() => W.watchers.splice(0).forEach((r) => r([]))); };
