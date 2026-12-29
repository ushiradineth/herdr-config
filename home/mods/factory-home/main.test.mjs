import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// Record the native element tree while running Home's real methods, with no app or factory I/O.
function element(kind) {
  const node = { kind, attrs: {}, kids: [] };
  const el = new Proxy(node, { get(target, key) {
    if (key in target) return target[key];
    if (key === "child") return (child) => { node.kids.push(child); return el; };
    if (key === "children") return (children) => { node.kids.push(...children); return el; };
    if (key === "when") return (yes, draw) => yes ? draw(el) : el;
    return (...args) => { node.attrs[key] = args; return el; };
  } });
  return el;
}
const walk = (node) => typeof node === "object" && node !== null ? [node, ...(node.kids ?? []).flatMap(walk)] : [];
const text = (node) => typeof node === "string" ? node : (node?.kids ?? []).map(text).join(" ");
const id = (node, key) => walk(node).find((el) => el.attrs.id?.[0] === key);
const theme = Object.fromEntries(["muted", "dim", "working", "done", "blocked", "foreground"].map((key) => [key, key]));
const now = Date.now();
const task = (id, status = "working", rest = {}) => ({ id, status, issue: 26, manager: "manager", modelName: "Example Model", since: now - 120000, ...rest });
const project = (name, tasks, managers = []) => ({ project: name, manager: { title: "Manager" }, managers, tasks });
const issue = (rest = {}) => ({ id: 26, text: "An issue", by: "person", at: now - 600000, thread: [], status: "handed", due: null, ...rest });

function fixture(projects = []) {
  const opened = [], live = [], calls = [], jobs = [], timers = [], scrolls = [];
  let time = now;
  const source = readFileSync(new URL("./main.js", import.meta.url), "utf8")
    .replace(/^import .*;\n/gm, "").replace("export default class FactoryHome", "globalThis.FactoryHome = class FactoryHome");
  const context = vm.createContext({
    View: class {}, div: () => element("div"), h_flex: () => element("h"), v_flex: () => element("v"),
    image: () => element("image"), svg: () => element("svg"),
    TextView: { markdown: (_id, value) => element("markdown").child(value) },
    Textarea: { new: () => element("textarea") },
    home: () => "/synthetic/person", appHome: () => "/synthetic/herdr", terminals: () => live,
    focused: () => ({ tab: "synthetic-tab" }), window: () => ({ active: true }),
    Date: class extends Date { static now() { return time; } },
    showAgent: (address) => opened.push(address),
  });
  vm.runInContext(source, context);
  const view = new context.FactoryHome();
  Object.assign(view, { projects, page: { issues: [issue()], chat: [], read: {} }, open: 26, finished: new Set(), replies: new Map(), unsent: new Set(), draftsReady: true, restoredNew: true,
    prepareAnswers() {}, preview() {}, keepDrafts() {},
    hasCenter: () => true, pane: () => ({ tab: "synthetic-tab" }),
    isOn: () => false,
  });
  let y = 100, height = 200, content = 300;
  view.thread = { offset: () => ({ x: 0, y }), viewport_size: () => ({ width: 240, height }), content_size: () => ({ width: 240, height: content }), scroll_to_item: (i) => scrolls.push(i) };
  const cx = { spawn: (job) => jobs.push(job(cx)), notify() {}, timer: { after: (_ms, job) => timers.push(job) } };
  view.factory = async (args) => {
    calls.push(args);
    return { code: 0, stdout: JSON.stringify(args[0] === "status" ? view.nextProjects ?? view.projects : view.nextPage ?? view.page) };
  };
  return { view, live, opened, calls, scrolls, cx, timers, advance: (ms) => { time += ms; }, setScroll: (at, size = content) => { y = at; content = size; },
    draw: (x = view.page.issues[0]) => view.conversation(theme, x),
    flush: () => { for (const job of timers.splice(0)) job(cx); },
    reload: async () => { view.reload(cx); await Promise.all(jobs.splice(0)); assert.equal(view.loadError, ""); },
  };
}

test("no linked tasks leaves the conversation unchanged; manager chats never show issue work", () => {
  const f = fixture([project("alpha", [task("elsewhere", "working", { issue: 99 }), task("unlinked", "queued", { issue: null })])]);
  assert.equal(f.view.issueWork(theme, issue()).length, 0);
  assert.doesNotMatch(text(f.draw()), /Example Model|tasks? done/);
  assert.doesNotMatch(text(f.draw({ id: "jiyu", thread: [] })), /Example Model/);
  assert.doesNotMatch(text(f.draw({ id: "alpha/manager", manager: {}, project: f.view.projects[0], thread: [] })), /Example Model/);
});

test("one task follows the last message, precedes the typing dots, and has no manager heading", () => {
  const f = fixture([project("alpha", [task("build")])]);
  f.view.isOn = () => true;
  f.view.face = () => element("face");
  const tree = f.draw(issue({ thread: [{ by: "jiyu", text: "Last message", at: now }] }));
  assert.match(text(tree), /Last message.*build · Example Model · working · 2m ago/);
  assert.doesNotMatch(text(tree), /Alpha's Manager/);
  const work = id(tree, "home-work-26-alpha/manager/build");
  assert.equal(tree.kids.at(-2), work);
  assert.equal(tree.kids.at(-1).kids[0].kind, "face");
  assert.equal(work.attrs.text_color[0], "muted");
  assert.equal(work.attrs.text_size[0], 11.5);
});

test("every stored state has one plain label, and usage limit replaces the ordinary state", () => {
  const states = { queued: "waiting", working: "working", submitted: "in review", review: "in review", changes: "sent back", approved: "approved", stopped: "stopped" };
  const tasks = Object.keys(states).map((s) => task(s, s));
  tasks.push(task("limited", "working", { usageLimit: { at: now - 60000 } }));
  const f = fixture([project("alpha", tasks)]), tree = f.draw();
  for (const [state, label] of Object.entries(states)) assert.match(text(id(tree, `home-work-26-alpha/manager/${state}`)), new RegExp(` · ${label} · 2m ago$`));
  assert.match(text(id(tree, "home-work-26-alpha/manager/limited")), / · usage limit · 1m ago$/);
  assert.equal(walk(tree).filter((el) => el.attrs.id?.[0].startsWith("home-work-26-")).length, tasks.length);
});

test("tasks in every project group by manager, including repeated manager ids", () => {
  const f = fixture([
    project("alpha", [task("one"), task("two", "queued", { manager: "design" })], [{ id: "design", title: "Designer" }]),
    project("beta", [task("one", "approved", { issue: "26" })]),
  ]);
  const tree = f.draw();
  assert.match(text(tree), /Alpha's Manager.*one.*Alpha's Designer.*two.*Beta's Manager.*one/);
  assert.ok(id(tree, "home-work-26-alpha/manager/one"));
  assert.ok(id(tree, "home-work-26-beta/manager/one"));
});

test("finished fold counts archived done tasks, excludes other archived tasks and toggles without commands", () => {
  const f = fixture([project("alpha", [task("done", "done"), task("archived-done", "done", { archived: now }), task("dropped", "stopped", { archived: now }), task("archived-working", "working", { archived: now })])]);
  let tree = f.draw();
  assert.match(text(tree), /2 tasks done/);
  assert.equal(walk(tree).filter((el) => el.attrs.id?.[0].startsWith("home-work-26-")).length, 0);
  id(tree, "home-work-done-26").attrs.on_click[0]({}, f.cx);
  tree = f.draw();
  assert.ok(id(tree, "home-work-26-alpha/manager/archived-done"));
  assert.doesNotMatch(text(tree), /dropped|archived-working/);
  id(tree, "home-work-done-26").attrs.on_click[0]({}, f.cx);
  assert.equal(id(f.draw(), "home-work-26-alpha/manager/done"), undefined);
  assert.equal(f.calls.length, 0);
  assert.equal(f.view.page.issues[0].thread.length, 0);
  const one = fixture([project("alpha", [task("done", "done")])]);
  assert.match(text(one.draw()), /1 task done/);
});

test("a complete issue shows only the finished fold even if unfinished tasks remain", () => {
  const f = fixture([project("alpha", [task("unfinished"), task("done", "done")])]);
  const tree = f.draw(issue({ status: "complete" }));
  assert.match(text(tree), /1 task done/);
  assert.doesNotMatch(text(tree), /unfinished/);
});

test("old records omit unknown elapsed time and identify an unknown model", () => {
  const f = fixture([project("alpha", [task("old", "queued", { since: null, modelName: null, model: undefined, manager: undefined })])]);
  const tree = f.draw();
  assert.match(text(tree), /old · Unknown model · waiting$/);
  assert.doesNotMatch(text(tree), /NaN|undefined|null|ago/);
});

test("only live terminals have click affordances; review uses the reviewer, resting tasks can open their worker", () => {
  const tasks = [task("live", "working", { liveTerminal: "t1" }), task("dead", "working", { liveTerminal: "t2" }),
    task("review", "review", { terminal: "t1", reviewer: "t3" }), task("approved", "approved", { terminal: "t1" })];
  const f = fixture([project("alpha", tasks)]);
  f.live.push({ address: "t1", state: "live" }, { address: "t2", state: "exited" }, { address: "t3", state: "live" });
  const tree = f.draw();
  for (const name of ["live", "review", "approved"]) {
    const row = id(tree, `home-work-26-alpha/manager/${name}`);
    assert.ok(row.attrs.cursor_pointer);
    row.attrs.on_click[0]();
  }
  const dead = id(tree, "home-work-26-alpha/manager/dead");
  assert.equal(dead.attrs.on_click, undefined);
  assert.equal(dead.attrs.cursor_pointer, undefined);
  assert.equal(dead.attrs.hover, undefined);
  assert.deepEqual(f.opened, ["t1", "t3", "t1"]);
});

test("long ids share a shrinkable, truncated label with a full tooltip in the scroll area", () => {
  const long = "a-long-task-id-".repeat(30), f = fixture([project("alpha", Array.from({ length: 100 }, (_, i) => task(`${long}${i}`)))]);
  const tree = f.draw(), row = id(tree, `home-work-26-alpha/manager/${long}0`), label = row.kids.at(-1);
  assert.equal(row.attrs.min_w[0], 0);
  assert.equal(label.attrs.min_w[0], 0);
  assert.ok(label.attrs.truncate);
  assert.equal(label.attrs.tooltip[0], text(label));
  assert.ok(tree.attrs.overflow_y_scroll);
  assert.equal(tree.attrs.min_h[0], 0);
  assert.ok(row.attrs.flex_none);
  f.view.replies.set(26, {});
  const chat = f.view.chat(theme, issue()), thread = id(chat, "home-thread-26");
  assert.equal(chat.attrs.min_h[0], 0);
  assert.ok(chat.attrs.h_full);
  assert.ok(thread.attrs.flex_1);
  assert.ok(chat.kids.at(-1).attrs.flex_none);
  assert.equal(walk(chat.kids.at(-1)).filter((el) => el.kind === "textarea").length, 1);
});

test("task-only reloads replace rows, preserve message ordering and never invoke toNewest or factory writes", async () => {
  const f = fixture([project("alpha", [task("build")])]);
  f.view.page.issues.push(issue({ id: 27, status: "review" }), issue({ id: 28, status: "complete" }));
  let newest = 0;
  f.view.toNewest = () => newest++;
  const before = JSON.stringify(f.view.page), order = Array.from(f.view.list(), (x) => x.id), standing = Array.from(f.view.standing(theme, issue()));
  f.draw();
  f.view.nextProjects = [project("alpha", [task("build", "changes", { since: now - 60000 })])];
  await f.reload();
  const tree = f.draw();
  assert.match(text(tree), /sent back · 1m ago/);
  assert.equal(walk(tree).filter((el) => el.attrs.id?.[0] === "home-work-26-alpha/manager/build").length, 1);
  assert.equal(newest, 0);
  assert.equal(JSON.stringify(f.view.page), before);
  assert.deepEqual(Array.from(f.view.list(), (x) => x.id), order);
  assert.deepEqual(Array.from(f.view.standing(theme, issue())), standing);
  assert.deepEqual(f.calls.map((args) => Array.from(args)), [["status", "--all"], ["home"]]);
  f.flush();
  assert.deepEqual(f.scrolls, [tree.kids.length - 1]);
  f.view.nextProjects[0].tasks.push(task("another"));
  f.setScroll(20);
  await f.reload();
  f.draw(); f.flush();
  assert.equal(f.scrolls.length, 1);
});

test("bottom following handles insertion/removal and folding, and cancels after user scrolling or changing chat", async () => {
  for (const change of ["insert", "remove", "fold"]) {
    const f = fixture([project("alpha", [task("one"), task("done", "done")])]);
    f.draw();
    if (change === "fold") id(f.draw(), "home-work-done-26").attrs.on_click[0]({}, f.cx);
    else {
      f.view.nextProjects = [project("alpha", change === "insert" ? [task("one"), task("two")] : [])];
      await f.reload();
    }
    const tree = f.draw(); f.flush();
    assert.deepEqual(f.scrolls, [tree.kids.length - 1], change);
  }
  for (const cancel of ["scroll", "chat"]) {
    const f = fixture([project("alpha", [task("one")])]);
    await f.reload(); f.draw();
    if (cancel === "scroll") f.setScroll(20); else f.view.open = "jiyu";
    f.flush();
    assert.deepEqual(f.scrolls, []);
  }
  const up = fixture([project("alpha", [task("done", "done")])]);
  up.setScroll(20);
  id(up.draw(), "home-work-done-26").attrs.on_click[0]({}, up.cx);
  up.draw(); up.flush();
  assert.deepEqual(up.scrolls, []);
});

test("elapsed time refreshes from stored since and messages retain the existing toNewest trigger", async () => {
  const f = fixture([project("alpha", [task("one")])]);
  const first = text(f.draw());
  f.advance(60000);
  await f.reload();
  assert.notEqual(text(f.draw()), first);
  assert.match(text(f.draw()), /3m ago/);
  let newest = 0;
  f.view.toNewest = () => newest++;
  f.view.nextPage = { ...f.view.page, issues: [issue({ thread: [{ by: "jiyu", text: "A new message", at: now }] })] };
  await f.reload();
  assert.equal(newest, 1);
});
