// The bottom line: the shown agent's branch, a terminal in its folder, its pull
// request and the side panels. Quiet enough to read as a footnote. It also reads
// the factory's state for the sidebar (shared "factory.status").

import { View, div, image, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { checking, spaces, panes, theme, run, layout, readTextFile, writeTextFile, layoutOptions, nextCommand, terminals, shared, setShared, exec, home, notify, watchFolder, focused, window, machines, props } from "herdr";
import { here, track, docs, closeDoc, showTerminal, leave, managersOf, terminalInFront, terminalChat, chatInFront } from "./where.js";
import { prButton } from "./lib/remote.js";
import { ACCENTS, withAccent } from "./lib/accent.js";
import { chosen, elsewhere, leftAt, noted, restore, shownTab, stillThere } from "./history.js";

const I = (name) => `mods/workspace-chrome/${name}.svg`;

function plain(text) {
  const code = [];
  text = text.replace(/(`+)([\s\S]*?)\1/g, (_all, _ticks, words) => `\0${code.push(words) - 1}\0`)
    .replace(/^\s{0,3}#{1,6}\s+(.+?)(?:\s+#+\s*)?$/gm, "$1")
    .replace(/^\s*(?:[-+*]|\d+[.)])\s+/gm, "")
    .replace(/!?\[([^\]\n]+)\](?:\((?:[^()\n]|\([^()\n]*\))*\)|\[[^\]\n]*\])/g, "$1").replace(/\s+/g, " ");
  let before;
  do { before = text; text = text.replace(/(?<![\w/\\])(\*\*|__|\*|_)(?=\S)(.+?\S|\S)\1(?![\w/\\])/g, "$2"); } while (text !== before);
  return text.replace(/\0(\d+)\0/g, (_all, n) => code[n]).replace(/\s+/g, " ").trim();
}

// A card that still waits for the person, as on Home.
const openCard = (messages) => messages?.findLast((m) => m.questions && !m.answeredAt && !m.closedAt);

function questionText(m) {
  if (!m.questions?.length) return plain(m.text).slice(0, 200);
  const more = m.questions.length > 1 ? ` and ${m.questions.length - 1} more` : "";
  return plain(m.questions[0].question).slice(0, 200 - more.length) + more;
}

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

export default class FactoryStatus extends View {
  init(_props, cx) {
    if (checking()) return;
    if (props()?.part === "conversation-header") return;
    this.history = [];
    this.homeSession = `${Date.now()}/${Math.random()}`;
    setShared("factory.home.session", this.homeSession);
    this.sync(cx);
    cx.timer.every(100, (cx) => this.sync(cx));
    this.loadFactory(cx);
    cx.timer.every(10000, (cx) => this.loadRepo(cx));
    cx.timer.every(30000, (cx) => this.loadFactory(cx));
    cx.spawn(async (cx) => {
      for (;;) {
        try { await watchFolder(`${home()}/.local/state/factory`); } catch { return; }
        this.loadFactory(cx);
      }
    });
    // Herdr delivers commands only to visible mods, so listen outside the sidebar.
    cx.spawn(async () => {
      for (;;) {
        const command = await nextCommand().catch(() => null);
        if (command === null) return;
        try {
          // Cmd-W closes the front view; managers return to their chat.
          if (command === "close") {
            this.closeFront();
          }
          if (command === "files" || command === "changes") this.togglePanel(command);
          if (command === "terminal") this.openTerminal();
          if (command === "home") this.openHome();
          if (command === "life") this.openHome("life");
          if (command.startsWith("home/issue/")) this.openHome(Number(command.slice(11)));
          if (command.startsWith("home/chat/")) {
            const id = command.slice(10);
            if (id.includes("/")) this.openProject(id);
            else this.openHome(id);
          }
          if (command.startsWith("contact/")) this.openHome(command.slice(8));
          if (command.startsWith("project/")) this.openProject(command.slice(8));
          if (command.startsWith("code/")) this.openProject(command.slice(5), "project-terminal");
          if (command === "factory") {
            if (find(layout(), "main-stack")?.active === "factory") showTerminal();
            else run("layout.select", { stack: "main-stack", child: "factory" });
          }
          if (command !== "toggle-sidebar") continue;
          if (find(layout(), "sidebar")?.hidden) {
            run("layout.show", { id: "sidebar" });
          } else {
            run("factory-sidebar.toggle");
          }
        } catch (e) {
          notify({ title: "Couldn't run command", body: String(e?.message ?? e).trim().slice(0, 200), level: "warning" });
        }
      }
    });
  }

  closeFront() {
    const shows = find(layout(), "main-stack")?.active, f = focused();
    if (shows === "viewer") return closeDoc();
    if (shows === "project") {
      const chat = shared("factory.project");
      if (chat?.chat === "jiyu") return this.openHome("jiyu");
      return run("layout.select", { stack: "project-mode", child: "project-chat" });
    }
    if (shows !== "work") return showTerminal();
    const dashboard = panes().find((p) => p.mod === "factory-home" && p.tab === f?.tab);
    if (dashboard && (dashboard.zoomed || panes().filter((p) => p.tab === dashboard.tab).length === 1)) {
      setShared("factory.home.chat", { tab: dashboard.tab, close: true });
      return;
    }
    if (f?.shown) return leave();
    const chat = terminalInFront();
    if (chat) return this.openHome(chat.chat);
    this.closeTab();
  }

  openProject(id, mode = "project-chat") {
    const project = this.projects?.find((p) => managersOf(p).some((m) => `${p.project}/${m.id}` === id));
    const manager = project && managersOf(project).find((m) => `${project.project}/${m.id}` === id);
    const jiyu = id === "jiyu";
    if (!manager && !jiyu) return;
    const terminal = jiyu ? shared("factory.status")?.jiyu?.terminal : manager.terminal;
    const live = terminals().some((t) => t.address === terminal && t.state === "live");
    const pane = panes().find((p) => p.terminal === terminal);
    const space = jiyu ? shared("factory.status")?.jiyu?.space : project.manager.space;
    if (space && spaces().some((s) => s.id === space)) run("space.select", { id: space });
    if (pane) run("tab.select", { id: pane.tab });
    this.projectTab = pane?.tab ?? spaces().find((s) => s.id === space)?.tabs.find((t) => t.active)?.id;
    const title = manager?.title ?? "Manager", name = jiyu ? "Jiyu" : title.toLowerCase().includes(project.project.toLowerCase()) ? title : `${project.project[0].toUpperCase()}${project.project.slice(1)}'s ${title}`;
    setShared("factory.project", { chat: id, project: project?.project ?? null, terminal: live ? terminal : null, name, logo: project?.logo ?? null, space });
    const root = layout(), code = find(root, "project-terminal"), board = find(root, "project-board");
    if (!code || !board) return;
    if ((live && code.content?.terminal !== terminal) || board.content.props.project !== (project?.project ?? "")) {
      if (live) {
        code.type = "block";
        code.content = { terminal };
        delete code.children;
      }
      board.content.props.project = project?.project ?? "";
      run("layout.set", { layout: root });
    }
    run("layout.select", { stack: "project-right", child: jiyu ? "project-home" : "project-board" });
    run("layout.select", { stack: "project-mode", child: live ? mode : "project-chat" });
    run("layout.select", { stack: "main-stack", child: "project" });
    if (live && mode === "project-terminal") run("pane.focus", { terminal });
  }

  swapConversation() {
    const chat = shared("factory.project");
    if (!chat) return;
    const mode = find(layout(), "project-mode")?.active;
    if (mode === "project-terminal") {
      if (chat.chat === "jiyu") return this.openHome("jiyu");
      return run("layout.select", { stack: "project-mode", child: "project-chat" });
    }
    if (!chat.terminal || !terminals().some((t) => t.address === chat.terminal && t.state === "live")) return;
    run("layout.select", { stack: "project-mode", child: "project-terminal" });
    run("pane.focus", { terminal: chat.terminal });
  }

  // Home shows the chat or issue named, else what was open there last. Starts Jiyu if needed.
  // `left` is where a close left the person: Home then comes only if they stay there during the start.
  openHome(id = null, left = null) {
    const known = shared("factory.status")?.jiyu?.terminal;
    const jiyu = terminals().find((t) => t.address === known && t.state === "live")?.address
      ?? terminals().find((t) => t.state === "live" && terminalChat(t.address)?.chat === "jiyu")?.address;
    if (this.showHome(jiyu, id)) return;
    this.wanted = { id, left }; // the latest asking counts
    if (this.startingJiyu) return;
    this.startingJiyu = true;
    exec(`${home()}/.local/bin/factory`, ["jiyu", "--background"], { timeout: 120000 })
      .then(async (r) => {
        if (r.code !== 0) throw new Error(r.stderr || r.stdout);
        const started = JSON.parse(await readTextFile(`${home()}/.local/state/factory/jiyu.json`));
        const { id, left } = this.wanted;
        const onJiyu = () => shownTab() === panes().find((p) => p.terminal === started?.terminal)?.tab;
        if (left && (left.gone || elsewhere(left)) && !onJiyu()) return;
        if (!this.showHome(started?.terminal, id)) throw new Error("Jiyu's Home pane is unavailable.");
      })
      .catch((e) => notify({ title: "Couldn't start Jiyu", body: String(e?.message ?? e).trim().slice(0, 200), level: "warning" }))
      .finally(() => { this.startingJiyu = false; });
  }

  showHome(jiyu, id) {
    const pane = jiyu && panes().find((p) => p.terminal === jiyu);
    if (!pane || !terminals().some((x) => x.address === jiyu && x.state === "live")) return false;
    const dashboard = panes().find((p) => p.tab === pane.tab && p.mod === "factory-home");
    const running = shared("factory.home.running");
    if (dashboard && id !== null && running?.session === this.homeSession && running.pane === dashboard.pane) {
      setShared("factory.home.chat", { tab: pane.tab, id });
      return true;
    }
    const space = spaces().find((s) => s.tabs.some((x) => x.id === pane.tab));
    if (space && !space.active) run("space.select", { id: space.id });
    run("tab.select", { id: pane.tab });
    showTerminal();
    if (!dashboard && shared("factory.home.chat")?.tab !== pane.tab) {
      run("pane.split", { direction: "right", pane: pane.pane, mod: "factory-home", props: {} });
    }
    if (dashboard) run("pane.focus", { pane: dashboard.pane });
    setShared("factory.home.chat", { tab: pane.tab, id });
    return true;
  }

  // Keeps the history of what is on show. Once the tab on show is gone, however it was closed, goes
  // back and returns true, unless the person has already picked something else.
  follow() {
    const last = this.history.at(-1);
    if (last && !stillThere([last]).length && !chosen(last)) {
      this.goBack();
      return true;
    }
    this.history = noted(this.history);
    const left = this.wanted?.left;
    if (left && elsewhere(left)) left.gone = true;
    return false;
  }

  // The newest of what was on show that is still there, else Home. `closing` is a tab about to go.
  goBack(closing) {
    this.history = stillThere(this.history, closing);
    const to = this.history.at(-1);
    if (!to) return this.openHome(null, leftAt());
    restore(to);
    // This change of tab is ours: the center must not answer it as the person's.
    this.tab = to.tab;
    this.page = this.shows = null;
  }

  // Cmd-W on a terminal. What comes next is selected before the tab goes, so Herdr's neighbor never shows.
  closeTab() {
    const tab = shownTab(), own = panes().filter((p) => p.tab === tab);
    const chat = terminalInFront() ?? own.map((p) => terminalChat(p.terminal)).find(Boolean);
    if (chat) return this.openHome(chat.chat);
    if (this.follow()) return;
    const space = spaces().find((s) => s.active);
    // A space's last tab: Herdr asks first. A machine that is away: Herdr says why it can't. Both
    // leave the tab on show, and follow() goes back if it does go.
    const stays = !tab || space.tabs.length === 1 || (space.machine && machines().find((m) => m.name === space.machine)?.layout !== "ready");
    if (stays) return run("tab.close");
    if (stillThere(this.history, tab).length) this.goBack(tab);
    else {
      const jiyu = shared("factory.status")?.jiyu?.terminal;
      if (panes().find((p) => p.terminal === jiyu)?.tab === tab || !this.showHome(jiyu, null)) return run("tab.close");
      this.history = [];
    }
    run("tab.close", { id: tab });
  }

  // Shows a side panel, or hides it when it is the one on show.
  togglePanel(id) {
    const root = layout(), open = !find(root, "panel")?.hidden && find(root, "panel-body")?.active === id;
    if (open) return run("layout.hide", { id: "panel" });
    if (id === "changes" && !this.isRepo) return notify({ title: "No changes to show", body: "This folder is not a git repository." });
    run("layout.select", { stack: "panel-body", child: id });
    run("layout.show", { id: "panel" });
  }

  // The shown agent's workspace, else the folder it works in.
  folder() {
    return spaces().some((s) => s.active) ? this.repo?.root ?? here().cwd : null;
  }

  openTerminal() {
    const folder = this.folder(), space = spaces().find((s) => s.active);
    if (!folder) return notify({ title: "No folder to open a terminal in" });
    run("tab.new", { space: space.id, folder, name: folder.split("/").pop() || folder });
    if (find(layout(), "main-stack")?.active !== "work") showTerminal();
  }

  // A side panel: the same switch the tab bar offers, as a quiet word here.
  panel(t, id, label, icon, open, active) {
    return h_flex()
      .id(`status-${id}`)
      .h_full()
      .px(8)
      .gap(5)
      .flex_none()
      .items_center()
      .font_family("Geist Mono")
      .text_size(10.5)
      .text_color(open && active ? t.foreground : t.dim)
      .when(open && active, (el) => el.bg(t.selected))
      .cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .tooltip(`${label} panel`)
      .on_click(() => this.togglePanel(id))
      .child(svg(icon).size(12).flex_none().text_color(t.dim))
      .child(div().child(label));
  }

  // Questions from managers and agents that need the person, for the Home button.
  loadFactory(cx) {
    cx.spawn(async (cx) => {
      const r = await exec(`${home()}/.local/bin/factory`, ["status", "--all"], { timeout: 20000 }).catch(() => null);
      if (r?.code !== 0) return;
      this.projects = JSON.parse(r.stdout);
      // What the sidebar shows: who waits for the person, and the role or model behind each agent.
      const settings = await exec(`${home()}/.local/bin/factory`, ["config"], { timeout: 20000 });
      if (settings.code !== 0) return;
      const { roles = {}, sectors = {} } = JSON.parse(settings.stdout);
      const models = {}, waits = [], logos = {}, sector = {}, questions = [], managers = {};
      for (const p of this.projects) {
        for (const m of managersOf(p)) if (m.terminal) {
          const title = m.title ?? "Manager", name = title.toLowerCase().includes(p.project.toLowerCase()) ? title : `${p.project[0].toUpperCase()}${p.project.slice(1)}'s ${title}`;
          managers[m.terminal] = { project: p.project, id: m.id, chat: `${p.project}/${m.id}`, name, cwd: p.repo, logo: p.logo ?? null, space: p.manager.space };
        }
        if (p.sector && p.manager?.space) sector[p.manager.space] = p.sector;
        if (p.logo && p.manager?.space) logos[p.manager.space] = p.logo;
        for (const m of [{ ...p.manager, question: p.question }, ...(p.managers ?? [])]) {
          if (m.terminal) { models[m.terminal] = roles.manager?.model; waits.push(m.terminal); }
          const asks = m.question && m.question.with !== "jiyu"; // else Jiyu's to settle first
          if (asks || openCard(p.chat?.filter((x) => x.manager === (m.id ?? "manager")))) waits.push(null);
          if (!asks) continue;
          questions.push({ key: m.id ? `${p.project}/${m.id}` : p.project, who: m.id ? `${p.project}'s ${m.title}` : p.project, ...m.question, target: `chat/${p.project}/${m.id ?? "manager"}` });
        }
        for (const m of [{ id: "manager", ...p.manager, question: p.question }, ...(p.managers ?? [])]) {
          const last = p.chat?.findLast((x) => x.manager === m.id), title = m.title ?? "Manager", of = `${p.project[0].toUpperCase()}${p.project.slice(1)}'s `;
          if (last?.by === "manager" && last.at !== m.question?.at) questions.push({ key: `chat/${p.project}/${m.id}`, title: `${title.toLowerCase().includes(p.project.toLowerCase()) ? "" : of}${title} wrote to you`, text: last.text, questions: last.questions, at: last.at, target: `chat/${p.project}/${m.id}` });
        }
        for (const x of p.tasks) {
          if (x.terminal) models[x.terminal] = x.model ?? x.role;
          if (x.reviewer) models[x.reviewer] = roles.reviewer?.model;
          const by = x.status === "review" ? x.reviewer : x.status === "working" ? x.terminal : null;
          if (by) waits.push(by);
        }
      }
      const page = await readTextFile(`${home()}/.local/state/factory/home.json`).then(JSON.parse, () => null);
      for (const x of page?.issues.map((x) => ({ ...x, name: x.title ?? x.text.replace(/`\/[^`\n]+\.(?:png|jpe?g|gif|webp)`|\/\S+\/factory\/images\/\d+\.png/gi, "[Image]").split("\n").find((line) => line.trim() && !/^\/.+\.(png|jpe?g|gif|webp)$/i.test(line)) ?? "Picture" })) ?? []) {
        const last = x.thread.findLast((m) => m.by === "jiyu" && !m.event);
        if (last && !x.hold && (x.status === "review" || x.needs)) questions.push({ key: `issue/${x.id}`, title: x.status === "review" ? "Jiyu needs your call" : "Jiyu needs you", text: x.name, questions: last.questions, at: last.at, target: `issue/${x.id}` });
      }
      for (const thread of [page?.chat, ...(page?.issues.filter((x) => x.status !== "archived").map((x) => x.thread) ?? [])]) if (openCard(thread)) waits.push(null);
      const jiyu = await readTextFile(`${home()}/.local/state/factory/jiyu.json`).then(JSON.parse, () => null);
      const next = { projects: Object.fromEntries(this.projects.filter((p) => p.manager?.space).map((p) => [p.manager.space, p.project])), models, waits, logos, sectors, sector, managers, picture: page?.picture ?? null, jiyu: jiyu && { terminal: jiyu.terminal, space: jiyu.space } };
      if (JSON.stringify(next) !== JSON.stringify(shared("factory.status"))) setShared("factory.status", next);
      const asked = shared("factory.asked") ?? {};
      const view = shared("factory.home.view"), dashboard = panes().find((p) => p.pane === view?.pane);
      const showingChat = view?.chat && dashboard?.tab === focused()?.tab && (dashboard?.zoomed || panes().filter((p) => p.tab === dashboard?.tab).length === 1) && window()?.active;
      for (const answer of page?.chat ?? []) {
        if (answer.by !== "jiyu" || answer.at <= (asked["chat/jiyu"] ?? 0)) continue;
        setShared("factory.asked", { ...shared("factory.asked"), "chat/jiyu": answer.at });
        if (!showingChat && answer.at > (page.read?.jiyu ?? 0)) notify({ title: "Jiyu wrote to you", body: questionText(answer), action: { name: "factory-status.home/chat/jiyu" } });
      }
      for (const q of questions) {
        if (asked[q.key] === q.at) continue;
        setShared("factory.asked", { ...shared("factory.asked"), [q.key]: q.at });
        if (q.target === `chat/${chatInFront()}` && window()?.active) continue;
        notify({ title: plain(q.title ?? `${q.who} has a question`), body: questionText(q), level: "warning", action: { name: `factory-status.home/${q.target}` } });
      }
      if (!this.restoredProject) {
        this.restoredProject = true;
        const chat = terminalInFront();
        if (chat && !shared("factory.home.chat")) this.openProject(chat.chat, "project-terminal");
      }
      cx.notify();
    });
  }

  // The shown agent's branch and pull request, read again every 10 seconds (GitHub every 2 minutes).
  loadRepo(cx) {
    const h = here(), key = JSON.stringify([h.on, h.cwd]);
    if (this.repo?.key !== key) this.repo = { key };
    const repo = this.repo;
    if (!h.cwd || repo.loading) return;
    repo.loading = true;
    cx.spawn(async (cx) => {
      try {
        const git = async (...args) => { const r = await exec("git", args, { cwd: h.cwd, on: h.on, timeout: 20000 }); return r.code === 0 ? r.stdout.trim() : null; };
        const [top, name, head, remote, origin] = await Promise.all([exec("git", ["rev-parse", "--show-toplevel"], { cwd: h.cwd, on: h.on, timeout: 20000 }), git("branch", "--show-current"),
          git("rev-parse", "--short", "HEAD"), git("remote", "get-url", "origin"), git("symbolic-ref", "-q", "--short", "refs/remotes/origin/HEAD")]);
        const root = top.code === 0 ? top.stdout.trim() : null;
        // Outside a repository there is no Changes: its button goes, and so does its panel if it is open.
        if (this.repo === repo) {
          this.isRepo = Boolean(root);
          const tree = layout();
          if (!root && /not a git repository/i.test(top.stderr) && !find(tree, "panel")?.hidden && find(tree, "panel-body")?.active === "changes"
            && JSON.stringify([here().on, here().cwd]) === key) run("layout.hide", { id: "panel" });
        }
        const base = origin?.replace(/^origin\//, "") ?? null;
        const pushed = Boolean(name && remote && await git("rev-parse", "-q", "--verify", `refs/remotes/origin/${name}`));
        const asked = JSON.stringify([name, remote, pushed]);
        let gh = repo.asked === asked ? repo.gh : null;
        if (/github\.com/i.test(remote ?? "") && name && name !== base && !(gh && Date.now() - repo.at < 120000)) {
          gh = await exec("gh", ["pr", "view", "--json", "number,state,url"], { cwd: h.cwd, on: h.on, timeout: 20000 }).catch((e) => ({ code: 1, stdout: "", stderr: String(e?.message ?? e) }));
          repo.at = Date.now();
        }
        Object.assign(repo, { root, branch: name || head, asked, gh, pr: root ? prButton({ branch: name, base, remote, pushed, gh }) : null });
      } catch { /* the machine is away: the next round tries again */ } finally { repo.loading = false; }
      if (this.repo === repo) cx.notify();
    });
  }

  // A button that does something with the shown agent's folder.
  action(t, id, label, icon, tip, onClick, off) {
    return h_flex().id(`status-${id}`).h_full().px(8).gap(5).flex_none().items_center().text_color(t.dim).cursor_pointer()
      .when(Boolean(off), (el) => el.opacity(0.55)).hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(tip).on_click(onClick)
      .child(svg(icon).size(12).flex_none().text_color(t.dim)).child(div().child(label));
  }

  // Keeps the center in step with the session: its tab strip shows once a file is open, another
  // session starts on its terminal, and the keyboard follows what is on show.
  syncCenter(root, tab) {
    const strip = find(root, "center-tabs"), shows = find(root, "main-stack")?.active;
    if (!strip || checking()) return;
    const open = docs().list.length > 0, want = (open || Boolean(focused()?.shown)) && shows !== "factory" && shows !== "project";
    if (want === Boolean(strip.hidden)) run(want ? "layout.show" : "layout.hide", { id: "center-tabs" });
    if (shows === "viewer" && (!open || (this.tab && tab !== this.tab))) showTerminal();
    if (shows === "viewer" && this.shows !== "viewer") run("factory-changes.focus");
    if (shows === "work" && ["viewer", "factory"].includes(this.shows)) {
      const pane = panes().find((p) => p.tab === tab && p.focused) ?? panes().find((p) => p.tab === tab);
      if (pane) run("pane.focus", { pane: pane.pane });
    }
    this.shows = shows;
  }

  // Writes the accent picked in Settings > Look into the theme, once per change.
  syncAccent(cx) {
    const pick = layoutOptions().accent;
    if (!pick || checking()) return;
    if (pick === "custom" && this.accentPick && this.accentPick !== pick) run("mod.open", { name: "factory-accent" });
    this.accentPick = pick;
    const hex = ACCENTS[pick] ?? shared("factory.accent"), applied = shared("factory.accent.applied") ?? ACCENTS.orange;
    if (!hex || hex === applied || this.painting) return;
    this.painting = true;
    cx.spawn(async (cx) => {
      const file = `${home()}/.config/herdr-app/themes/herdr-factory.json`;
      try {
        const text = await readTextFile(file);
        await writeTextFile(file, withAccent(text, hex), text);
      } catch (e) { notify({ title: "Could not change the accent color", body: String(e?.message ?? e), level: "warning" }); }
      setShared("factory.accent.applied", hex);
      this.painting = false;
      cx.notify();
    });
  }

  sync(cx) {
    this.syncAccent(cx);
    // What Herdr shows in a closed tab's place is not looked at: the next round reads what we chose.
    if (this.follow()) return;
    track();
    const space = spaces().find((s) => s.active);
    const root = layout();
    // Factory is a page over the session.
    const page = find(root, "main-stack")?.active === "factory" ? "factory" : null;
    const tab = space?.tabs.find((item) => item.active)?.id;
    // This bar stays visible while the sidebar is hidden, so it also sees native tab changes.
    if (page && this.page === page && tab && tab !== this.tab) {
      run("layout.select", { stack: "main-stack", child: "work" });
    } else if (page && this.page !== page && !checking()) {
      run("factory-board.focus");
    }
    if (find(root, "main-stack")?.active === "project" && this.projectTab && tab !== this.projectTab) showTerminal();
    this.projectTab = find(root, "main-stack")?.active === "project" ? tab : null;
    this.syncCenter(root, tab);
    this.page = page;
    this.tab = tab;
    const at = here();
    if (!checking() && this.repo?.key !== JSON.stringify([at.on, at.cwd])) this.loadRepo(cx);
    const folder = this.folder();
    const now = { folder, repo: Boolean(this.isRepo) };
    if (!checking() && JSON.stringify(now) !== JSON.stringify(shared("factory.here"))) setShared("factory.here", now);
  }

  conversationHeader(t) {
    const chat = shared("factory.project");
    if (!chat) return div();
    const code = find(layout(), "project-mode")?.active === "project-terminal";
    const picture = chat.chat === "jiyu" ? shared("factory.status")?.picture : chat.logo;
    const color = chat.chat === "jiyu" ? t.accent : t[shared("space.colors")?.[chat.space]] ?? t.raised;
    const mark = picture ? image(picture).size(chat.project ? 16 : 24).when(Boolean(chat.project), (el) => el.rounded(4)).when(!chat.project, (el) => el.rounded_full())
      : h_flex().size(chat.project ? 16 : 24).when(Boolean(chat.project), (el) => el.rounded(4)).when(!chat.project, (el) => el.rounded_full()).items_center().justify_center().bg(color).text_color(t.solid_foreground).text_size(chat.project ? 9.5 : 11).font_bold().child(chat.project ? chat.project[0].toUpperCase() : "J");
    return h_flex().id("terminal-chat-header").size_full().px(24).pt(26).pb(14).gap(9).items_center().bg(t.background).text_color(t.foreground)
      .child(mark)
      .child(div().flex_1().min_w(0).truncate().text_size(13.5).font_medium().child(chat.name))
      .child(h_flex().id("terminal-chat-switch").h(28).w(30).flex_none().items_center().justify_center().rounded(7).border_1().border_color(t.input).bg(t.raised).text_color(t.foreground).cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(code ? "Chat" : chat.terminal ? "Claude Code" : "Claude Code: Not running")
        .on_click(() => this.swapConversation()).child(svg(code ? "mods/factory-changes/icons/message-square.svg" : "mods/factory-home/terminal.svg").size(14)));
  }

  render(cx) {
    const t = theme(), root = layout();
    if (props()?.part === "conversation-header") return this.conversationHeader(t);
    const panel = find(root, "panel"), body = find(root, "panel-body");
    const open = Boolean(panel && !panel.hidden);
    const repo = this.repo ?? {}, pr = repo.pr, folder = this.folder();
    const group = () => h_flex().flex_none().h(20).rounded(6).border_1().border_color(t.border).overflow_hidden();
    return h_flex()
      .size_full()
      .px(16)
      .gap(14)
      .items_center()
      .bg(t.canvas)
      .font_family("Geist Mono")
      .text_size(10.5)
      .text_color(t.dim)
      .child(h_flex().flex_1().min_w(0).gap(12).items_center()
        .when(Boolean(repo.branch), (el) => el.child(h_flex().id("status-branch").min_w(0).gap(6).items_center().tooltip(`${repo.branch} in ${repo.root}`)
          .child(svg(I("branch")).size(12).flex_none().text_color(t.dim))
          .child(div().min_w(0).truncate().child(repo.branch)))))
      .when(Boolean(folder), (el) => el.child(group()
        .child(this.action(t, "terminal", "Terminal", I("terminal"), `New terminal in ${folder}`, () => this.openTerminal()))
        .when(Boolean(pr), (el) => el.child(this.action(t, "pr", pr.label, "mods/factory-status/pull-request.svg", pr.tip,
          (_e, cx) => (pr.url ? cx.open_url(pr.url) : notify({ title: "No pull request to open", body: pr.tip })), !pr.url)))))
      .child(group()
        .child(this.panel(t, "files", "Files", "mods/files/file.svg", open, body?.active === "files"))
        .when(Boolean(this.isRepo), (el) => el.child(this.panel(t, "changes", "Changes", "mods/workspace-chrome/git-compare.svg", open, body?.active === "changes"))));
  }
}
