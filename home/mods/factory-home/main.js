// Home: the dashboard beside Jiyu's terminal. Jiyu writes the briefing, the managers write their reports,
// and issues are conversations between the person and Jiyu. What waits for the person and the performance
// numbers are read live from the factories. Jiyu picks the sections and their order: `factory home`.

import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle, Textarea, TextareaState, TextView } from "gpui-base";
import { appHome, checking, exec, focused, home, layout, panes, readTextFile, props, run, shared, setShared, settings, spaces, terminals, theme, watchFolder, window } from "herdr";
import { showAgent, managersOf, centerShows, showWork, chatFolder, find as findNode, projectManager } from "./where.js";
import { drafts, loadDrafts, saveDrafts } from "./drafts.js";
import { LifeChat, deliver, isLifeChat, lifeTerminals, PREPARE } from "./life.js";

// What Home shows again: the last chat or issue opened, null once it is closed or gone. Never Life.
const LAST = "factory.home.last";
const FOLDED = "factory.home.folded";
const DAY = 86400000;
const HOUR = 3600000;
const LEAD = "manager";
// How a new message and the typing dots come in: their room opens as they fade in. HOLD is how long after a change of
// height a box is still counted as on its way. OVERDUE is for a row whose height is never reported: with the 100 ms
// tick, in place by 300 ms.
const ARRIVE = { duration: 260, easing: "ease-out" }, HOLD = 300, OVERDUE = 200;
const GAP = 3; // between a conversation's rows
const DOTS = 6 + 34 + GAP; // the room the typing dots' row takes
// Another chat fades in. NONE draws a change at once on an element that otherwise moves.
const FADE = { duration: 150, easing: "ease-out" }, NONE = { duration: 1 };
const ROW = 31, STEP = ROW + 4; // a menu's row, and from one row's top to the next
// A card is rewritten with a new time when it is raised again; it is still the same card.
const keyOf = (m) => (m.card ? `card/${m.card}` : `${m.pending ? "pending" : m.event ?? m.by}/${m.at}`);
const agentOf = (task) => (task.status === "review" ? task.reviewer : task.status === "working" ? task.terminal : null);
const isStuck = (agent) => ["blocked", "error"].includes(agent?.status);
const isOpen = (task) => !task.archived && task.status !== "done";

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

function ago(ms) {
  const m = Math.floor((Date.now() - ms) / 60000);
  return m < 1 ? "now" : m < 60 ? `${m}m ago` : m < 1440 ? `${Math.floor(m / 60)}h ago` : `${Math.floor(m / 1440)}d ago`;
}
// Markdown joins single line breaks; a question's options read better on their own lines.
const lines = (text) => text.replace(/([^\n])\n(?!\n)/g, "$1  \n");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const clock = (at) => `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`;
// When something was said: "03:18", or "28 Dec 03:18" on another day.
function sentAt(ms) {
  const at = new Date(ms);
  return at.toDateString() === new Date().toDateString() ? clock(at) : `${at.getDate()} ${MONTHS[at.getMonth()]} ${clock(at)}`;
}
// When an issue is due: "Today 09:00", "Tomorrow", "31 Jan".
function dueText({ due, timed }) {
  const at = new Date(due), start = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((start(at) - start(new Date())) / DAY);
  const day = days === 0 ? "Today" : days === 1 ? "Tomorrow" : days === -1 ? "Yesterday"
    : `${at.getDate()} ${MONTHS[at.getMonth()]}`;
  return timed ? `${day} ${clock(at)}` : day;
}
// A picture travels as its path, where it was pasted: the clipboard's saved in `images`, a file of the person's in
// backticks, as its path may hold spaces. One can also stand on a line of its own.
const PASTED = /`\/[^`\n]+\.(?:png|jpe?g|gif|webp)`|\/\S+\/\.local\/state\/factory\/images\/\d+\.png/gi;
const SPACE = "\u00a0"; // after each word laid out on its own, so the gap is the font's
const MARKER = "[Image]"; // the pill drawn over it counts them in reading order, as a sent message does
const bare = (path) => path.replace(/^`|`$/g, "");
const inText = (path) => (/\/\.local\/state\/factory\/images\/\d+\.png$/.test(path) ? path : `\`${path}\``);
// A box's text as it is sent and kept as a draft: each picture's marker gives way to its path.
const sentText = ({ text, tokens }) => [...tokens].sort((a, b) => b.range.start - a.range.start)
  .reduce((all, { range, token }) => `${all.slice(0, range.start).replace(/(\S)$/, "$1 ")}${inText(token.id)}${all.slice(range.end).replace(/^(\S)/, " $1")}`, text);
// A picture's path as it is pasted: plain, in quotes, or with its spaces escaped.
const PATH = /(?<![^\s'"`(\]])(['"`]?)((?:~|\/(?:Users|Volumes|private|tmp|var))\/[^\n'"`]*?\.(?:png|jpe?g|gif|webp))\1(?![\w/])/gi;
// Every picture path in a text, whether written as it is sent or as it was pasted.
function pathsIn(text) {
  const sent = [...text.matchAll(PASTED)].map((m) => ({ raw: m[0], found: bare(m[0]), index: m.index }));
  const pasted = [...text.matchAll(PATH)].map((m) => ({ raw: m[0], found: m[2], index: m.index }))
    .filter((m) => !sent.some((x) => m.index < x.index + x.raw.length && x.index < m.index + m.raw.length));
  return [...sent, ...pasted];
}
// A picture on a line of its own. A card answer's line is indented by two spaces.
const PICTURE = /^(?:  )?\/.+\.(png|jpe?g|gif|webp)$/i;
// Arguments: the file to write, then a pasteboard's name, else the clipboard. Prints the file it wrote, or the
// paths of the picture files the clipboard refers to, or nothing. A copied file also carries its icon as an image,
// so a file reference is never read as image data.
const SAVE_PICTURE = String.raw`ObjC.import("AppKit");
function run([out, name]) {
  const board = name ? $.NSPasteboard.pasteboardWithName(name) : $.NSPasteboard.generalPasteboard;
  const save = (data) => { if (!data.writeToFileAtomically(out, false)) throw new Error("Not written"); return out; };
  const png = board.dataForType("public.png");
  if (!png.isNil()) return save(png);
  const urls = board.readObjectsForClassesOptions($.NSArray.arrayWithObject($.NSURL), $({ NSPasteboardURLReadingFileURLsOnlyKey: true }));
  const files = ObjC.deepUnwrap(urls.valueForKeyPath("filePathURL.path")); // urls.count is a string, so "0" is true
  if (files.length) return files.filter((path) => /\.(png|jpe?g|gif|webp)$/i.test(path) && !/[\x60\n]/.test(path)).join("\n");
  const image = $.NSImage.alloc.initWithPasteboard(board);
  if (image.isNil()) return "";
  return save($.NSBitmapImageRep.imageRepWithData(image.TIFFRepresentation).representationUsingTypeProperties($.NSBitmapImageFileTypePNG, $({})));
}`;
const isPicture = (line) => PICTURE.test(line) && !line.match(PASTED);
const picturesIn = (text) => (text ?? "").split("\n").flatMap((line) => (isPicture(line) ? [line.trimStart()] : (line.match(PASTED) ?? []).map(bare)));
const wordsIn = (text) => { let n = 0; return text.split("\n").filter((line) => !isPicture(line)).join("\n").replace(PASTED, () => `[Image ${++n}]`).trim(); };
const asSent = (text) => text?.split("\n").map((line) => (isPicture(line.trim()) ? inText(line.trim()) : line)).join("\n");
const titleOf = (text) => wordsIn(text).split("\n").find((line) => line.trim()) ?? "Picture";
// The card in a conversation that still waits for the person: until answered or closed, read or not.
const openCard = (messages) => messages?.findLast((m) => m.questions && !m.answeredAt && !m.closedAt);
const previewText = (m) => m.questions ? m.introduction || m.questions[0].question : m.text;
const quoteText = (m) => [...plain(wordsIn(previewText(m)))].slice(0, 200).join("") || "Picture";
// Herdr draws pictures only from its own folder, so each one shown has a small copy there, named after its path.
// Arguments: the folder, then a name and a path for each. Prints "name width height"; copies no longer shown go.
const PREVIEWS = "data/factory-home/pictures";
const previewOf = (path) => `${[...path].reduce((n, c) => (Math.imul(n, 31) + c.codePointAt(0)) >>> 0, 7).toString(36)}-${path.length}.png`;
const MAKE_PREVIEWS = `umask 077; mkdir -p "$1" && cd "$1" || exit 1; shift; keep=" "
size() { sips -g pixelWidth -g pixelHeight "$1" 2>/dev/null | awk '/pixel/ { printf " %s", $2 }'; }
while [ $# -gt 1 ]; do
  keep="$keep$1 "
  if [ ! -f "$1" ] && [ -f "$2" ]; then
    big=$(size "$2" | awk '{ print ($1 > 1600 || $2 > 1600) ? "-Z 1600" : "" }')
    sips $big -s format png "$2" --out "$1" >/dev/null 2>&1
  fi
  [ -f "$1" ] && echo "$1$(size "$1")"
  shift 2
done
for f in *; do case "$keep" in *" $f "*) ;; *) rm -f "$f" ;; esac; done`;
const isDue = ({ due, timed }) => due !== null && Date.now() >= (timed ? due : due + DAY);

export default class FactoryHome extends View {
  init(_props, cx) {
    this.surface = props() ?? {};
    if (this.surface.header) return;
    this.projects = null;
    this.page = null; // what `factory home` holds
    this.workRefreshFor = null;
    this.error = "";
    this.busy = false;
    this.hiddenHeld = new Set();
    this.prompts = new Map(); // a stuck agent → what it asks to be allowed
    this.open = this.surface.conversation ? shared("factory.project")?.chat ?? null : shared(LAST) ?? null; // a chat, an issue's number, or nothing
    this.thread = ScrollHandle.new(); // its conversation
    this.newest = 0; // the bottom anchor's index in the last layout
    this.threadReady = false;
    this.threadGeneration = 0;
    this.soft = false; // the chat or empty page now opening fades in
    this.menus = new Map(); // Contacts and Issues as last drawn, while Home is on screen
    this.followEnd = true;
    this.threadPosition = null;
    this.replies = new Map(); // one text box per conversation
    this.finished = new Set();
    this.unsent = new Set(); // the text boxes with something in them
    this.drafts = drafts.texts;
    this.cards = new Map();
    this.edited = drafts.edited;
    this.previews = new Map(); // picture → { file, w, h }, its small copy
    this.looked = new Map(); // a path as pasted → the picture there, or null
    this.lookups = new Set(); // those and pastes still running; a failed paste gives its box
    this.full = null; // the picture shown large over the page
    this.previewed = null; // the paths it last ran for; none yet, so the first run clears old copies // the pictures those were made for
    this.newIssue = this.box("New issue", "new", (text) => ["home", "issue", "--", text], cx);
    this.life = new LifeChat();
    this.life.input.send = (cx) => this.sendLife(cx);
    if (checking()) return;
    this.syncView();
    this.beginThread(cx);
    this.takeRequest(cx);
    cx.timer.every(100, (cx) => {
      this.syncDraftInputs(cx);
      if (this.surface.conversation) this.takeConversation(cx);
      const running = { session: shared("factory.home.session"), pane: this.pane()?.pane ?? null };
      if (!this.surface.conversation && !this.surface.dashboard && JSON.stringify(running) !== JSON.stringify(shared("factory.home.running"))) setShared("factory.home.running", running);
      this.takeRequest(cx);
      this.syncLife(cx);
      this.syncThread(cx);
      this.watchArrivals(cx);
      this.settleMotion(cx);
      const next = this.page?.work?.next;
      if (next !== this.workRefreshFor) this.workRefreshFor = null;
      if (next != null && Date.now() >= next && this.workRefreshFor !== next) {
        this.workRefreshFor = next;
        this.reload(cx);
      }
      this.syncView();
    });
    cx.spawn(async (cx) => {
      await loadDrafts();
      if (this.edited.size) await this.saveDrafts();
      this.reload(cx);
    });
    cx.timer.every(30000, (cx) => this.reload(cx));
    cx.timer.every(2000, (cx) => { this.readPrompts(cx); this.markRead(); });
    cx.spawn(async (cx) => {
      for (;;) {
        try { await watchFolder(`${home()}/.local/state/factory`); } catch { return; }
        this.reload(cx);
      }
    });
  }

  get draftsReady() { return checking() || drafts.ready; }
  get draftError() { return drafts.error; }

  syncView() {
    if (this.surface.conversation || this.surface.dashboard) return;
    const view = { pane: this.pane()?.pane ?? null, id: this.open, chat: this.open === "jiyu" && Boolean(this.page && this.projects) && this.hasCenter(), life: this.open === "life" && this.hasCenter() };
    if (JSON.stringify(view) !== JSON.stringify(shared("factory.home.view"))) setShared("factory.home.view", view);
  }

  close() {
    this.closed = true;
    if (this.surface.header) return;
    if (!checking() && !this.surface.conversation && !this.surface.dashboard) setShared("factory.home.running", null);
    this.life.leave();
    this.life.input.release?.();
    for (const input of [...this.replies.values(), this.newIssue, ...[...this.cards.values()].flatMap((c) => c.inputs)]) input.release?.();
    if (!checking()) return this.saveDrafts();
  }

  saveDrafts() {
    return saveDrafts()?.catch((e) => { this.error = String(e?.message ?? e); });
  }

  // Brings a box, or all of a card's, up to the shared draft, with its pictures' markers. True if it had to.
  syncDraftInput(input, cx) {
    if (!this.draftsReady) return false;
    const c = input.draftCard;
    if (c) {
      const saved = this.drafts[`card/${c.message.card}`];
      if (saved === c.saved || this.cardClosed(c) || c.sending) return false;
      const state = JSON.parse(saved ?? "null");
      c.index = state?.index ?? 0;
      c.answers = state?.answers ?? {};
      c.inputs.forEach((box, i) => box.set_value(c.answers[c.message.questions[i].id]?.text ?? ""));
      c.saved = saved;
      c.motion = null;
      for (const box of c.inputs) this.findPaths(box, cx);
      return true;
    }
    const key = input.draftKey;
    if (key === undefined || sentText(input.content()) === (this.drafts[key] ?? "")) return false;
    input.set_value(this.drafts[key] ?? "");
    if (this.drafts[key]) this.unsent.add(key); else this.unsent.delete(key);
    this.findPaths(input, cx);
    return true;
  }

  syncDraftInputs(cx) {
    for (const input of [this.newIssue, ...this.replies.values(), ...[...this.cards.values()].flatMap((c) => c.inputs)]) {
      if (this.syncDraftInput(input, cx)) cx.notify();
    }
  }

  takeConversation(cx) {
    const request = shared("factory.home.chat");
    if (request?.project && request.close) { setShared("factory.home.chat", null); this.full = null; cx.notify(); }
    const id = shared("factory.project")?.chat;
    if (!id || !this.page || !this.projects) return;
    if (id !== this.open) {
      this.full = null;
      this.open = id;
      this.beginThread(cx);
      this.prepareAnswers(cx);
      this.prepareCards(cx);
      this.conversationVisible = false;
      cx.notify();
    }
    const visible = this.onScreen();
    if (visible && !this.conversationVisible) {
      const card = this.cards.get(openCard(this.shown()?.thread)?.card);
      (card?.inputs[card.index] ?? this.replies.get(id))?.focus();
    }
    this.conversationVisible = visible;
  }

  factory(args) {
    return exec(`${home()}/.local/bin/factory`, args, { timeout: 120000 });
  }

  reload(cx) {
    if (!this.draftsReady) return;
    cx.spawn(async (cx) => {
      try {
        const [status, page] = await Promise.all([this.factory(["status", "--all"]), this.factory(["home"])]);
        for (const r of [status, page]) if (r.code !== 0) throw new Error(r.stderr || r.stdout);
        const first = !this.page || !this.projects, previous = this.open;
        this.page = JSON.parse(page.stdout);
        this.projects = JSON.parse(status.stdout).sort((a, b) => a.project.localeCompare(b.project));
        if (!this.restoredNew) {
          this.restoredNew = true;
          if (!this.edited.has("new") && this.drafts.new) this.restore(this.newIssue, "new", cx);
        }
        // Loading worked, so what is not found is gone: archived, or its manager retired.
        if (this.open !== null && !this.shown()) this.open = null;
        const last = shared(LAST) ?? null;
        if (last !== null && !this.find(last)) setShared(LAST, null);
        this.markRead();
        this.prepareAnswers(cx);
        this.prepareCards(cx);
        if (first || previous !== this.open) {
          this.soft = !first && this.onScreen();
          this.beginThread(cx);
        } else this.keepBottom(cx);
        this.preview(cx);
        this.keepDrafts();
        this.loadError = "";
      } catch (e) { this.loadError = String(e?.message ?? e).trim(); }
      cx.notify();
    });
  }

  toNewest(cx) {
    if (this.closed) return;
    this.thread.scroll_to_item(this.newest);
    cx.notify();
  }

  position() {
    return { y: this.thread.offset().y, height: this.thread.content_size().height, viewport: this.thread.viewport_size().height };
  }

  atEnd(position) {
    return position.viewport > 0 && position.y + position.viewport >= position.height - 1;
  }

  beginThread(cx) {
    const opening = this.threadOpening = { until: Date.now() + 300, measured: false };
    this.threadGeneration++;
    this.threadReady = false;
    this.threadPosition = null;
    this.threadScrolling = null;
    this.followEnd = true;
    this.toNewest(cx);
    const settle = (cx) => {
      if (this.closed || this.threadOpening !== opening) return;
      if ((opening.measured && this.atEnd(this.position())) || Date.now() >= opening.until) {
        this.threadOpening = null;
        this.threadReady = true;
        this.threadPosition = this.position();
        this.toNewest(cx);
        return;
      }
      this.toNewest(cx);
      cx.timer.after(20, settle);
    };
    cx.timer.after(20, settle);
  }

  threadLayout(id, generation, newest, cx) {
    if (id !== this.open || generation !== this.threadGeneration || this.closed) return;
    this.newest = newest;
    if (this.threadOpening) {
      this.threadOpening.measured = true;
      this.toNewest(cx);
    } else this.syncThread(cx);
  }

  syncThread(cx) {
    if (this.closed || !this.threadReady || this.threadOpening || this.threadScrolling) return;
    const now = this.position(), before = this.threadPosition;
    if (!now.viewport) return;
    if (this.atEnd(now)) this.followEnd = true;
    else if (before && now.y < before.y) this.followEnd = false;
    this.threadPosition = now;
    if (this.followEnd && (!before || now.height !== before.height || now.viewport !== before.viewport)) this.toNewest(cx);
  }

  scrollThread(cx) {
    if (this.threadOpening) return;
    const scroll = this.threadScrolling = { from: this.threadScrolling?.from ?? this.thread.offset().y, following: this.threadScrolling?.following ?? this.followEnd };
    this.followEnd = false;
    cx.timer.after(20, (cx) => {
      if (this.closed || this.threadScrolling !== scroll) return;
      this.threadScrolling = null;
      const now = this.position();
      this.followEnd = this.atEnd(now) || (scroll.following && now.y >= scroll.from);
      this.threadPosition = now;
      if (this.followEnd) this.toNewest(cx);
    });
  }

  keepBottom(cx) {
    this.syncThread(cx);
    if (this.followEnd) this.toNewest(cx);
  }

  // The Home page is in front of the person.
  onScreen() {
    if (this.surface.conversation) return centerShows() === "project" && shared("factory.project")?.chat === this.open && findNode(layout(), "project-mode")?.active === "project-chat";
    if (this.surface.dashboard) return false;
    const find = (node) => node?.id === "main-stack" ? node : (node?.children ?? []).map(find).find(Boolean);
    return this.hasCenter() && this.pane()?.tab === focused()?.tab && find(layout())?.active === "work";
  }

  // The messages that came in while this conversation was in front of the person, each with how far it has come,
  // and the typing dots while they are there or closing. What was there when it opened is simply there. Memory only,
  // and never what a message says.
  arrivals(messages, on) {
    if (!this.onScreen()) { this.shownThread = null; return new Map(); }
    if (this.shownThread?.generation !== this.threadGeneration) this.shownThread = { generation: this.threadGeneration, keys: null, pending: [], latest: 0, arrived: new Map(), dots: null };
    const seen = this.shownThread, keys = messages.map(keyOf), first = !seen.keys, came = [], now = Date.now();
    if (!first) {
      let sent = seen.pending.filter((key) => !keys.includes(key)).length; // pending ones that are sent ones now
      messages.forEach((m, i) => {
        if (seen.keys.has(keys[i]) || m.at < seen.latest) return; // shown already, or an older one
        if (sent && m.by === "person" && !m.event && !m.pending) sent--;
        else {
          came.push({ from: 0, parts: {}, until: now + OVERDUE, there: false });
          seen.arrived.set(keys[i], came.at(-1));
        }
      });
    }
    seen.keys = new Set([...(seen.keys ?? []), ...keys]);
    seen.pending = keys.filter((_key, i) => messages[i].pending);
    for (const m of messages) if (!m.pending) seen.latest = Math.max(seen.latest, m.at);
    const dots = seen.dots; // until is 0 once they are at rest
    if (on) {
      if (!dots) seen.dots = { open: first, closing: false, until: first ? 0 : now + OVERDUE };
      else if (dots.closing) Object.assign(dots, { open: true, closing: false, until: now + HOLD });
    } else if (dots) {
      // What comes as open dots go takes their room, so nothing drops. Else they close.
      if (came.length && !dots.until) { came[0].from = DOTS; seen.dots = null; }
      else if (!dots.closing) Object.assign(dots, { open: false, closing: true, until: now + HOLD });
    }
    return seen.arrived;
  }

  // A menu's rows, each placed by its own top: one that changes its place glides there, one that comes opens, one that
  // goes is kept while it closes, and folding closes the box over them. Each row is [id, (live) => element].
  menu(name, rows, { above = 0, below = 0, max = Infinity } = {}) {
    const onScreen = this.onScreen(), folded = this.folded(name), builds = new Map(rows), ids = [...builds.keys()];
    const menu = (onScreen && this.menus.get(name)) || { ids, builds, still: true, coming: new Map(), going: new Map(), fold: 0 };
    if (ids.join("\n") !== menu.ids.join("\n")) this.changed(menu, ids, builds);
    Object.assign(menu, { ids, builds });
    if (folded && !menu.fold) { menu.coming.clear(); menu.going.clear(); }
    if (onScreen) this.menus.set(name, menu); else this.menus.delete(name);
    const motion = menu.still ? NONE : ARRIVE, full = ids.length ? ids.length * STEP - (STEP - ROW) : 0;
    const place = (row, top, height, policy) => row.absolute().top(top).left(0).h(height).opacity(height ? 1 : 0)
      .transition("top", policy).transition("height", policy).transition("opacity", policy);
    const drawn = folded && !menu.fold ? [] : [
      ...[...menu.going.values()].map((gone) => place(gone.build(false), gone.top, 0, ARRIVE)),
      ...ids.map((id, i) => {
        const row = builds.get(id)(true), coming = menu.coming.get(id), waiting = coming && !coming.open && !coming.there;
        // Opens once it is laid out closed.
        if (waiting) row.on_size_change((_size, cx) => { coming.open = true; cx.notify(); });
        return place(row, i * STEP, waiting ? 0 : ROW, coming?.there ? NONE : motion);
      }),
    ];
    return v_flex().id(`home-${name}-box`).mx(-8).min_h(0).overflow_hidden()
      .h(folded ? 0 : above + Math.min(full, max) + below).transition("height", motion)
      .child(div().h(above).flex_none())
      .child(v_flex().id(`home-${name}-scroll`).flex_1().min_h(0).overflow_y_scroll()
        .child(div().id(`home-${name}`).relative().w_full().flex_none().h(full).transition("height", motion).children(drawn)))
      .child(div().h(below).flex_none());
  }

  // What came, went and changed order since the menu was last drawn. Many at once are simply drawn.
  changed(menu, ids, builds) {
    const now = Date.now(), before = new Map(menu.ids.map((id, i) => [id, i]));
    const came = ids.filter((id) => !before.has(id)), gone = menu.ids.filter((id) => !builds.has(id));
    const order = []; // of those that stayed, the longest run still in order
    for (const id of ids) {
      if (!before.has(id)) continue;
      const i = before.get(id), at = order.findIndex((x) => x > i);
      if (at < 0) order.push(i); else order[at] = i;
    }
    menu.still = came.length + gone.length + (ids.length - came.length - order.length) > 5;
    for (const [id, coming] of menu.coming) if (!builds.has(id) || coming.there) menu.coming.delete(id);
    for (const id of came) if (!menu.going.delete(id)) menu.coming.set(id, { open: false, there: false, until: now + OVERDUE });
    for (const id of gone) menu.going.set(id, { build: menu.builds.get(id), top: before.get(id) * STEP, until: now + HOLD });
    if (menu.still) { menu.coming.clear(); menu.going.clear(); }
  }

  // Ends what has had its time: rows that closed or were never measured, a fold, a question card's change.
  settleMotion(cx) {
    const now = Date.now();
    let draw = false;
    for (const c of this.cards.values()) if (c.motion && now >= c.motion.until) { c.motion = null; draw = true; }
    if (this.menus.size && !this.onScreen()) {
      draw ||= [...this.menus.values()].some((m) => m.going.size || m.fold || [...m.coming.values()].some((x) => !x.open && !x.there));
      this.menus.clear();
    }
    for (const menu of this.menus.values()) {
      for (const coming of menu.coming.values()) if (!coming.open && !coming.there && now >= coming.until) { coming.there = true; draw = true; }
      for (const [id, gone] of menu.going) if (now >= gone.until) { menu.going.delete(id); draw = true; }
      if (menu.fold && now >= menu.fold) { menu.fold = 0; draw = true; }
    }
    if (draw) cx.notify();
  }

  // A row's box. The end of the chat stays in view as it changes size.
  followed(id, measured) {
    return v_flex().id(id).w_full().on_size_change((size, cx) => { measured(size, cx); this.keepBottom(cx); });
  }

  // The box opens or closes to `height` by the native transition, so what is above glides. The row lies in it, out of
  // the flow. The box is pulled up over the list's gap and the row pushed down by as much, so closed takes no room.
  opening(box, content, height, shown) {
    return box.relative().overflow_hidden().mt(-GAP).h(height).opacity(shown ? 1 : 0)
      .transition("height", ARRIVE).transition("opacity", ARRIVE)
      .child(content.absolute().top(0).left(0).pt(GAP));
  }

  // A new row opens to the height it reports. Once there, its box holds no height and its id path stays the same.
  arriving(row, id, glide, part, measured) {
    const box = this.followed(id, measured), content = v_flex().id(`${id}-content`).w_full().child(row);
    if (glide.there) return box.child(content);
    const held = glide.parts[part] ??= { from: glide.from, height: 0 };
    glide.from = 0;
    return this.opening(box, content.on_size_change((size, cx) => {
      const height = size.height / (settings().zoom || 1); // window px to the px h() takes
      if (!height || height === held.height) return;
      held.height = height;
      glide.until = Date.now() + HOLD;
      cx.notify();
    }), held.height || held.from, Boolean(held.height));
  }

  // The typing dots' box keeps their known height, so they can close as they opened. They open once laid out closed.
  typing(row, id, dots, measured) {
    const content = v_flex().id(`${id}-content`).w_full().child(row).on_size_change((_size, cx) => {
      if (dots.open || dots.closing) return;
      Object.assign(dots, { open: true, until: Date.now() + HOLD });
      cx.notify();
    });
    return this.opening(this.followed(id, measured), content, dots.open ? DOTS : 0, dots.open);
  }

  // Lets go of what is there, and takes out dots that have closed. Once the page is left, what came in is simply
  // there on return, and what is still on its way is redrawn in place.
  watchArrivals(cx) {
    const seen = this.shownThread;
    if (!seen) return;
    const waiting = [...seen.arrived.values()].filter((glide) => !glide.there), dots = seen.dots?.until ? seen.dots : null;
    if (!this.onScreen()) {
      this.shownThread = null;
      if (waiting.length || dots) cx.notify();
      return;
    }
    const now = Date.now(), due = waiting.filter((glide) => now >= glide.until), rested = dots && now >= dots.until;
    if (!due.length && !rested) return;
    for (const glide of due) glide.there = true;
    if (rested) {
      if (dots.closing) seen.dots = null;
      else Object.assign(dots, { open: true, until: 0 });
    }
    cx.notify();
  }

  syncLife(cx) {
    const visible = this.open === "life" && !this.navigation?.target.terminal && this.onScreen();
    if (!visible) {
      if (this.life.active) { this.life.leave(); cx.notify(); }
      return;
    }
    if (!this.life.active) {
      this.life.active = true;
      cx.spawn(async () => { await exec("/bin/sh", ["-c", PREPARE, "sh", `${home()}/.local/state/life/outbox`]).catch(() => {}); });
    }
    if (this.life.today.tick()) cx.notify();
    const session = this.life.today.session;
    if (this.life.today.due) cx.spawn(async (cx) => {
      if (!this.life.active || this.life.today.session !== session) return;
      await this.life.today.read();
      if (this.life.active) cx.notify();
    });
    if (Date.now() - (this.life.polled ?? 0) < 750) return;
    this.life.polled = Date.now();
    const first = !this.life.stamp;
    cx.spawn(async (cx) => {
      const changed = await this.life.read();
      if (!this.life.active) return;
      if (changed) {
        if (first) this.beginThread(cx);
        else this.keepBottom(cx);
      }
      cx.notify();
    });
  }

  sendLife(cx) {
    const life = this.life, written = life.input.value(), text = written.trim(), terminal = lifeTerminals().find(isLifeChat);
    if (!text || life.sending || !life.active) return;
    if (!terminal || isStuck(terminal)) { life.error = terminal ? "Answer in Life’s terminal." : "Life isn’t running."; cx.notify(); return; }
    const pending = { by: "person", text, at: Date.now(), pending: true, seen: new Set(life.thread.map((m) => m.uuid ?? m.at)) };
    life.pending.push(pending); life.sending = true; life.error = "";
    this.followEnd = true;
    this.toNewest(cx);
    cx.spawn(async (cx) => {
      const sent = await deliver(terminal.address, text);
      life.sending = false;
      if (this.closed) return;
      if (sent) {
        if (life.input.value() === written) life.input.set_value("");
      } else {
        life.pending = life.pending.filter((m) => m !== pending);
        if (life.active) life.error = "Couldn’t send. Try again.";
      }
      if (life.active) { await life.read(); this.keepBottom(cx); }
      cx.notify();
    });
  }

  act(args, cx, then) {
    if (this.busy) return;
    this.busy = true;
    this.error = "";
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = await this.factory(args);
        if (r.code === 0) then?.(cx);
        else this.error = (r.stderr || r.stdout).trim();
      } catch (e) { this.error = String(e?.message ?? e); }
      this.busy = false;
      if (["allow", "deny"].includes(args[0])) this.prompts.delete(args[1]); // read again: it may have moved on
      this.reload(cx);
    });
  }

  // A send waits for pictures on their way. A paste that fails in one of its boxes stops it.
  afterLookups(inputs, cx, send) {
    cx.spawn(async (cx) => {
      const failed = await Promise.all(this.lookups);
      if (!inputs.some((input) => failed.includes(input))) send(cx);
      cx.notify();
    });
  }

  // A text box that grows with its text. Enter sends, Shift+Enter starts a line.
  box(placeholder, key, command, cx) {
    const input = TextareaState.new({ placeholder });
    input.draftKey = key;
    input.set_auto_grow(1, 12);
    input.send = (cx) => {
      if (this.lookups.size) return this.afterLookups([input], cx, (cx) => input.send(cx));
      const written = sentText(input.content()), text = written.trim();
      // What was typed while it was sent stays.
      const target = this.replyTarget(key), args = command(text);
      if (target) args.splice(args.indexOf("--"), 0, "--to", String(target.at));
      if (text) this.act(args, cx, (cx) => {
        if (target && this.replyTarget(key)?.at === target.at) this.setReplyTarget(key, null, cx);
        if (sentText(input.content()) === written && this.drafts[key] === written) {
          input.set_value(""); this.unsent.delete(key); delete this.drafts[key];
          cx.spawn(async (cx) => { await this.saveDrafts(); cx.notify(); });
        }
      });
    };
    input.changed = (cx) => {
      if (input.value().trim()) this.unsent.add(key); else this.unsent.delete(key);
      const draft = sentText(input.content());
      this.edited.add(String(key));
      if (draft) this.drafts[key] = draft; else delete this.drafts[key];
      const revision = this.draftRevision = (this.draftRevision ?? 0) + 1;
      if (!checking()) cx.timer.after(300, (cx) => { if (revision === this.draftRevision) cx.spawn(async (cx) => { await this.saveDrafts(); cx.notify(); }); });
      cx.notify();
    };
    input.on("change", (_e, cx) => { input.changed(cx); this.findPaths(input, cx); });
    input.on("submit", ({ shift }, cx) => {
      if (shift) return;
      // The box has already put Enter's line break in, at the cursor.
      const at = input.selected_range().start;
      if (input.value()[at - 1] === "\n") { input.set_selected_range({ start: at - 1, end: at }); input.replace(""); }
      input.send(cx);
    });
    input.on("paste_other", (_e, cx) => this.paste(input, cx));
    if (this.drafts[key]) this.restore(input, key, cx);
    return input;
  }

  replyTarget(key) {
    if (key === "life") return null;
    return JSON.parse(this.drafts[`reply/${key}`] ?? "null");
  }

  setReplyTarget(key, message, cx) {
    const saved = `reply/${key}`;
    this.edited.add(saved);
    if (message) this.drafts[saved] = JSON.stringify({ at: message.at, by: message.by, text: quoteText(message) });
    else delete this.drafts[saved];
    cx.spawn(async (cx) => { await this.saveDrafts(); cx.notify(); });
    cx.notify();
  }

  // A draft's pictures are paths in its text. Those still there get their markers back.
  restore(input, key, cx) {
    input.set_value(this.drafts[key] ?? "");
    if (this.drafts[key]) this.unsent.add(key); else this.unsent.delete(key);
    this.findPaths(input, cx);
  }

  // Keeps the clipboard's picture as a file only the person can read, and marks its place in the text.
  // `factory home archive` deletes it. The marker goes in at once, so the box holds its place while the file is
  // written; selected text stays until there is a picture to put in its place.
  paste(input, cx) {
    this.syncDraftInput(input, cx);
    const folder = `${home()}/.local/state/factory/images`, file = `${folder}/${Date.now()}.png`;
    const { start, end } = input.selected_range(), selected = input.value().slice(start, end);
    let done;
    const pasting = new Promise((resolve) => { done = resolve; });
    this.lookups.add(pasting);
    const saving = exec("/bin/sh", ["-c", 'umask 077; mkdir -p "$1" && osascript -l JavaScript -e "$3" "$2" || { rm -f "$2"; exit 1; }', "sh", folder, file, SAVE_PICTURE])
      .finally(() => drafts.pictures.delete(file));
    drafts.pictures.set(file, saving);
    this.error = "";
    input.set_selected_range({ start: end, end });
    input.replace_with_token({ id: file, text: MARKER });
    input.changed(cx);
    cx.spawn(async (cx) => {
      let paths = [], error;
      try {
        const r = await saving;
        if (r.code === 0) paths = r.stdout.split("\n").filter(Boolean);
        if (!paths.length) error = r.code === 0 ? "There is no picture to paste." : "Couldn't save the picture.";
      } catch (e) { error = String(e?.message ?? e); }
      if (error) this.error = error;
      this.syncDraftInput(input, cx);
      const held = !this.closed && input.tokens().find(({ token }) => token.id === file); // unless the person took it out
      if (held) {
        const over = !error && input.value().slice(0, held.range.start).endsWith(selected) ? selected.length : 0;
        this.place(input, held.range.start - over, held.range.end, paths, cx);
      }
      this.lookups.delete(pasting);
      done(error && input);
      cx.notify();
    });
  }

  // Puts a marker for each picture over a stretch of the text, or takes the stretch out. The cursor keeps its place.
  place(input, start, end, paths, cx) {
    if (this.syncDraftInput(input, cx)) return;
    const at = input.selected_range().start, now = start + paths.length * MARKER.length;
    input.set_selected_range({ start, end });
    if (!paths.length) input.replace("");
    for (const id of paths) input.replace_with_token({ id, text: MARKER });
    const to = at >= end ? at - end + now : at > start ? now : at;
    input.set_selected_range({ start: to, end: to });
    input.changed(cx);
    this.preview(cx);
    cx.notify();
  }

  // The path of a picture on this Mac becomes its marker too. Each path is looked up once.
  findPaths(input, cx) {
    if (this.syncDraftInput(input, cx)) return; // which looked them up
    for (const { raw, found } of pathsIn(input.value())) {
      let known = this.looked.get(raw);
      if (known === null) continue;
      if (typeof known === "string") { this.swap(input, raw, cx); continue; }
      if (!known) {
        const path = found.replace(/^~/, home()).replace(/\\(.)/g, "$1");
        // Another copy may have put this draft here before its clipboard file was written.
        known = Promise.resolve(drafts.pictures.get(path)).then(() => exec("/bin/test", ["-f", path]))
          .then((r) => (r.code === 0 ? path : null), () => null); // else it stays text
        this.looked.set(raw, known);
      }
      let done;
      const lookup = new Promise((resolve) => { done = resolve; });
      this.lookups.add(lookup);
      cx.spawn(async (cx) => {
        const path = await known;
        this.looked.set(raw, path);
        try { if (path) this.swap(input, raw, cx); }
        finally { this.lookups.delete(lookup); done(); }
      });
    }
  }
  swap(input, raw, cx) {
    this.syncDraftInput(input, cx);
    const m = pathsIn(input.value()).find((m) => m.raw === raw);
    if (m) this.place(input, m.index, m.index + raw.length, [this.looked.get(raw)], cx);
  }
  // Pictures in unsent text look unused to the program, which deletes those after a day. A new date keeps them.
  keepDrafts() {
    const texts = Object.entries(this.drafts).filter(([key]) => !key.startsWith("card/")).map(([, text]) => text)
      .concat([...this.cards.values()].flatMap((c) => Object.values(c.answers).map((a) => a?.text)));
    const files = [...new Set(texts.flatMap(picturesIn))].filter((path) => inText(path) === path);
    if (!files.length || Date.now() - (this.kept ?? 0) < HOUR) return; // a touch is a change in the watched folder
    this.kept = Date.now();
    exec("/usr/bin/touch", ["-c", ...files]).catch(() => {});
  }

  // One run at a time: an older one ending last would delete what a newer one made.
  preview(cx) {
    if (this.previewing || !this.page || !this.projects) return;
    const messages = [...this.list().flatMap((x) => [x, ...x.thread]), ...(this.page.chat ?? []), ...this.projects.flatMap((p) => p.chat ?? [])];
    const inputs = [...this.replies.values(), this.newIssue, ...[...this.cards.values()].flatMap((c) => c.inputs)];
    const paths = [...new Set(messages.flatMap((m) => [m.text, ...Object.values(m.answers ?? {}).map((a) => a.text)].flatMap(picturesIn))
      .concat(Object.values(this.drafts).flatMap(picturesIn), inputs.flatMap((input) => input.tokens().map(({ token }) => token.id))))].filter((path) => !drafts.pictures.has(path));
    if (paths.join("\n") === this.previewed) return;
    this.previewing = true;
    cx.spawn(async (cx) => {
      const r = await exec("/bin/sh", ["-c", MAKE_PREVIEWS, "sh", `${home()}/.config/herdr-app/${PREVIEWS}`, ...paths.flatMap((x) => [previewOf(x), x])]).catch(() => null);
      const made = new Map((r?.stdout ?? "").trim().split("\n").map((line) => line.split(" ")).map(([name, w, h]) => [name, { file: `${PREVIEWS}/${name}`, w: Number(w), h: Number(h) }]));
      this.previewing = false;
      if (r?.code !== 0) return; // the next reload tries again
      this.previews = new Map(paths.filter((x) => made.get(previewOf(x))?.h).map((x) => [x, made.get(previewOf(x))]));
      this.previewed = paths.join("\n");
      cx.notify();
      this.preview(cx);
    });
  }

  // A picture at most this big, else its path.
  // A pasted picture in the middle of a text. A click shows it large.
  pill(t, path, label, height) {
    const p = this.previews.get(path), h = height - 4;
    return h_flex().h(height).px(3).pr(6).gap(5).flex_none().items_center().rounded(5).bg(t.raised).border_1().border_color(t.border).text_size(11.5).text_color(t.foreground)
      .when(Boolean(p), (el) => el.child(image(p.file).h(h).w(Math.min(40, Math.max(8, Math.round(p.w * h / p.h)))).flex_none().rounded(3))).child(label);
  }
  // A message with pasted pictures. Text can't hold elements, so its words are laid out one by one.
  withPictures(t, id, text) {
    let n = 0;
    const words = (text) => text.split(/\s+/).filter(Boolean).map((word) => div().max_w_full().child(word + SPACE));
    return v_flex().w_full().gap(2).children(text.split("\n").map((line) => {
      const parts = [];
      let from = 0;
      for (const m of line.matchAll(PASTED)) {
        const path = bare(m[0]), i = ++n;
        parts.push(...words(line.slice(from, m.index)), div().id(`home-pill-${id}-${i}`).flex_none().cursor_pointer().on_click((_e, cx) => { cx.stop_propagation(); this.enlarge(path, cx); }).mr(4).child(this.pill(t, path, `Image ${i}`, 20)));
        from = m.index + m[0].length;
      }
      return h_flex().w_full().min_h(20).flex_wrap().gap_y(2).items_center().children([...parts, ...words(line.slice(from))]);
    }));
  }
  enlarge(path, cx) {
    this.full = this.previews.has(path) ? path : null;
    cx.notify();
  }

  fullPicture(t, wide) {
    return h_flex().id("home-full").size_full().p(24).items_center().justify_center().bg(t.background).cursor_pointer()
      .tooltip("Close").on_click((_e, cx) => { this.full = null; cx.notify(); }).child(this.picture(t, this.full, wide ? 1500 : 420, 860));
  }

  picture(t, path, w, h, onClick = "") {
    const p = this.previews.get(path);
    if (!p) return div().text_size(11.5).text_color(t.dim).child(path);
    const scale = Math.min(1, w / p.w, h / p.h);
    const drawn = image(p.file).w(Math.round(p.w * scale)).h(Math.round(p.h * scale)).flex_none().rounded(6);
    return onClick ? div().id(onClick).flex_none().cursor_pointer().on_click((_e, cx) => this.enlarge(path, cx)).child(drawn) : drawn;
  }

  // Inputs can't be made while rendering, so reload() makes one for each question and issue.
  prepareAnswers(cx) {
    if (!this.replies.has("jiyu")) this.replies.set("jiyu", this.box("Message", "jiyu", (text) => ["home", "say", "--", text], cx));
    for (const { id, status, summary } of this.page.issues) {
      if (status === "archived" || summary || this.replies.has(id)) continue;
      this.replies.set(id, this.box("Reply", id, (text) => ["home", "reply", String(id), "--", text], cx));
    }
    for (const p of this.projects) for (const m of managersOf(p)) {
      const key = `${p.project}/${m.id}`;
      if (!this.replies.has(key)) this.replies.set(key, this.box("Message", key, (text) => ["chat", "--project", p.project, "--manager", m.id, "--", text], cx));
    }
  }

  prepareCards(cx) {
    const messages = [...(this.page.chat ?? []), ...this.page.issues.flatMap((x) => x.thread), ...this.projects.flatMap((p) => p.chat ?? [])];
    for (const m of messages) {
      if (!m.questions || !m.card) continue;
      const key = `card/${m.card}`;
      let c = this.cards.get(m.card);
      if (!c) {
        let saved;
        try { saved = JSON.parse(this.drafts[key] ?? "null"); } catch { /* start empty */ }
        c = { saved: this.drafts[key], message: m, index: Math.min(Math.max(saved?.index ?? 0, 0), m.questions.length), answers: saved?.answers ?? {}, inputs: [] };
        this.cards.set(m.card, c);
        c.inputs = m.questions.map((q) => {
          const input = TextareaState.new({ placeholder: q.options ? "Add something" : "Your answer" });
          input.draftCard = c;
          input.set_auto_grow(1, 12);
          input.set_value(c.answers[q.id]?.text ?? "");
          input.changed = (cx) => {
            if (this.cardClosed(c)) return;
            if (c.inputs[c.index] === input) c.motion = null; // nothing moves around a box in use
            c.answers[q.id] = { ...c.answers[q.id], text: sentText(input.content()) };
            this.keepCard(c, cx);
          };
          input.on("change", (_e, cx) => {
            if (this.cardClosed(c)) return;
            input.changed(cx);
            this.findPaths(input, cx);
          });
          input.on("paste_other", (_e, cx) => { if (!this.cardClosed(c)) this.paste(input, cx); });
          input.on("submit", ({ shift }, cx) => {
            if (shift) return;
            const at = input.selected_range().start;
            if (input.value()[at - 1] === "\n") { input.set_selected_range({ start: at - 1, end: at }); input.replace(""); }
            c.answers[q.id] = { ...c.answers[q.id], text: sentText(input.content()) };
            this.advanceCard(c, cx);
          });
          return input;
        });
        if (!this.cardClosed(c)) for (const input of c.inputs) this.findPaths(input, cx); // a draft's markers
      }
      c.message = m;
      if (this.cardClosed(c) && this.drafts[key] !== undefined) {
        delete this.drafts[key]; this.edited.add(key); this.saveDrafts();
      }
    }
  }

  cardClosed(c) { return Boolean(c.message.closedAt || c.message.answeredAt); }

  keepCard(c, cx) {
    const key = `card/${c.message.card}`;
    this.edited.add(key);
    c.saved = this.drafts[key] = JSON.stringify({ index: c.index, answers: c.answers });
    cx.spawn(async (cx) => { await this.saveDrafts(); cx.notify(); });
    cx.notify();
  }

  pickCard(c, q, id, cx) {
    if (this.cardClosed(c) || c.sending) return;
    const a = c.answers[q.id] ?? {}, picks = a.picks ?? [];
    c.answers[q.id] = { ...a, picks: picks.includes(id) ? picks.filter((p) => p !== id) : q.multiple ? [...picks, id] : [id] };
    this.keepCard(c, cx);
  }

  moveCard(c, index, cx) {
    if (this.cardClosed(c) || c.sending) return;
    if (index !== c.index && c.height) c.motion = { from: c.height, shown: false, until: Date.now() + OVERDUE };
    c.index = index;
    this.keepCard(c, cx);
    c.inputs[index]?.focus();
  }

  advanceCard(c, cx) {
    if (this.cardClosed(c) || c.sending) return;
    if (c.message.questions.length === 1) this.sendCard(c, cx);
    else this.moveCard(c, Math.min(c.index + 1, c.message.questions.length), cx);
  }

  sendCard(c, cx) {
    if (this.lookups.size) return this.afterLookups(c.inputs, cx, (cx) => this.sendCard(c, cx));
    if (this.busy || c.sending || c.sent || this.cardClosed(c)) return;
    c.sending = true; this.error = "";
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        // JSON is one line beginning with {, so it cannot be the heredoc's end mark.
        const script = `exec "$1" home answer "$2" --answers - <<'FACTORY_HOME_ANSWERS'\n${JSON.stringify(c.answers)}\nFACTORY_HOME_ANSWERS`;
        const r = await exec("/bin/sh", ["-c", script, "sh", `${home()}/.local/bin/factory`, c.message.card], { timeout: 120000 });
        if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim());
        // Until the reload returns, keep Send locked and the draft intact.
        c.sent = true;
      } catch (e) { this.error = String(e?.message ?? e); }
      c.sending = false;
      this.reload(cx); cx.notify();
    });
  }

  cardAnswer(q, a = {}) {
    if (a.skipped) return q.approval ? "No" : "Skipped";
    const picks = (a.picks?.length ? a.picks : q.approval ? ["no"] : []).map((id) => q.options?.find((o) => o.id === id)?.label).filter(Boolean);
    return [...picks, a.text?.trim()].filter(Boolean).join("; ") || (q.approval ? "No" : "Skipped");
  }

  // Replies have no card id; match one command transcript after its answer time.
  cardReplyPattern(m) {
    const literal = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const rows = m.questions.map((q) => {
      const a = m.answers[q.id], picked = (a.picks ?? []).map((id) => `${id}: ${q.options.find((o) => o.id === id).label}`).join(", ");
      const line = `${q.id}: ${JSON.stringify(q.question)}\n  ${[a.skipped ? "Skipped" : "", picked, a.text].filter(Boolean).join("; ")}`;
      // Saved No answers do not distinguish an explicit No from the default No.
      return literal(line) + (q.approval && a.picks?.[0] === "no" ? "(?: \\(no approval given\\))?" : "");
    });
    return new RegExp(`^${rows.join("\n")}$`);
  }

  questionCard(t, m) {
    const c = this.cards.get(m.card), qs = m.questions, closed = this.cardClosed(c), folded = closed || c.sent, review = c.index === qs.length;
    const answers = m.answers ?? (m.closedAt ? {} : c.answers), id = `home-card-${m.card}`;
    const short = (q, i, editable) => div().id(`${id}-summary-${i}`).w_full().min_w(0).whitespace_normal().text_size(folded ? 11.5 : 12.8).text_color(folded ? t.dim : t.foreground)
      .when(editable, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.moveCard(c, i, cx)))
      .child(said(q, i));
    const said = (q, i) => {
      if (m.closedAt && !m.answers) return q.question;
      const a = answers[q.id], text = `${q.question} — ${this.cardAnswer(q, a && { ...a, text: asSent(a.text) })}`;
      return text.match(PASTED) ? this.withPictures(t, `${id}-summary-${i}`, text) : text;
    };
    const body = v_flex().id(`${id}-content`).w_full().min_w(0).gap(8);
    if (folded) return body.children(qs.map((q, i) => short(q, i, false)))
      .when(Boolean(m.closedAt && !m.answeredAt), (el) => el.child(div().text_size(11.5).text_color(t.dim).child("Answered in the chat")));
    // What the next question brings in: it fades in from a little to the right. The box and the buttons do not move.
    const motion = c.motion, next = v_flex().id(`${id}-ask-${c.index}`).w_full().min_w(0).gap(8);
    if (motion) next.relative().left(motion.shown ? 0 : 8).opacity(motion.shown ? 1 : 0).transition("left", ARRIVE).transition("opacity", ARRIVE)
      .on_size_change((_size, cx) => {
        if (motion.shown) return;
        Object.assign(motion, { shown: true, until: Date.now() + HOLD });
        cx.notify();
      });
    if (review) return this.resizing(c, id, body.child(next.children(qs.map((q, i) => short(q, i, true))))
      .child(h_flex().w_full().justify_end().child(this.button(t, `${id}-send`, "Send", (cx) => this.sendCard(c, cx), { off: c.sending ? "Sending" : "" }).whitespace_nowrap())));
    const q = qs[c.index], a = c.answers[q.id] ?? {}, has = Boolean(a.picks?.length || a.text?.trim());
    next
      .when(c.index === 0 && Boolean(m.introduction), (el) => el.child(TextView.markdown(`${id}-intro`, lines(m.introduction)).raw_html(false).selectable(true)))
      .child(div().w_full().whitespace_normal().child(q.question))
      .children((q.options ?? []).map((o) => {
        const picked = a.picks?.includes(o.id);
        return v_flex().id(`${id}-${q.id}-${o.id}`).w_full().min_w(0).px(9).py(7).gap(3).rounded(7).border_1().border_color(t.border).bg(picked ? t.selected : t.background)
          .when(!c.sending, (el) => el.cursor_pointer().hover((s) => s.bg(picked ? t.selected : t.hover)).on_click((_e, cx) => this.pickCard(c, q, o.id, cx)))
          .child(h_flex().w_full().min_w(0).gap(7).items_center().child(div().flex_1().min_w(0).whitespace_normal().child(o.label))
            .child(div().flex_none().size(14).when(Boolean(picked), (el) => el.child(svg("mods/factory-home/accept.svg").size(14).flex_none()))))
          .when(Boolean(o.then), (el) => el.child(div().w_full().whitespace_normal().text_size(11.5).text_color(t.dim).child(o.then)))
          .when(Boolean(o.suggested), (el) => el.child(div().text_size(11.5).text_color(t.dim).child("Suggested")));
      }));
    return this.resizing(c, id, body.child(next)
      .child(this.textarea(t, c.inputs[c.index]).w_full())
      .child(h_flex().w_full().gap(8).items_center()
        .child(div().flex_1().min_w(0).text_size(11.5).text_color(t.dim).child(qs.length > 1 ? `${c.index + 1} of ${qs.length}` : ""))
        .when(c.index > 0, (el) => el.child(this.button(t, `${id}-back`, "Back", (cx) => this.moveCard(c, c.index - 1, cx), { off: c.sending ? "Sending" : "" }).whitespace_nowrap()))
        .child(this.button(t, `${id}-next`, qs.length === 1 ? "Send" : has ? "Next" : "Skip", (cx) => this.advanceCard(c, cx), { off: c.sending ? "Sending" : "" }).whitespace_nowrap())));
  }

  // A card's box. While it changes question it goes from the old height to the new one, then holds none again.
  resizing(c, id, content) {
    const motion = c.motion, box = v_flex().id(`${id}-box`).w_full().min_w(0);
    content.on_size_change((size, cx) => {
      const height = size.height / (settings().zoom || 1); // window px to the px h() takes
      if (height === c.height) return;
      c.height = height;
      if (c.motion) cx.notify();
    });
    if (motion) {
      box.relative().overflow_hidden().h(motion.shown ? c.height : motion.from).transition("height", ARRIVE)
        .on_size_change((_size, cx) => this.keepBottom(cx));
      content.absolute().top(0).left(0);
    }
    return box.child(content);
  }

  // The chat with a manager, in the shape of an issue. Its last word from the manager is new until the person opens it.
  chatWith(key) {
    if (key === "life") return { id: key, name: "Life", thread: [...this.life.thread, ...this.life.pending] };
    if (key === "jiyu") {
      const thread = this.page.chat ?? [], last = thread.at(-1);
      return { id: key, name: "Jiyu", thread, asks: openCard(thread), fresh: last?.by === "jiyu" && last.at > (this.page.read?.jiyu ?? 0) };
    }
    for (const project of this.projects) for (const m of managersOf(project)) {
      if (`${project.project}/${m.id}` !== key) continue;
      const thread = (project.chat ?? []).filter((x) => x.manager === m.id), last = thread.at(-1);
      const asks = m.question && m.question.with !== "jiyu" ? m.question : openCard(thread); // what waits
      return { id: key, project, manager: m, thread, asks, fresh: last?.by === "manager" && last.at > (this.page.read?.[key] ?? 0),
        name: m.title.toLowerCase().includes(project.project.toLowerCase()) ? m.title : `${project.project[0].toUpperCase()}${project.project.slice(1)}'s ${m.title}` };
    }
    return null;
  }

  // ---- elements

  link(t, id, label, onClick) {
    return div().id(id).flex_none().text_size(11.5).text_color(t.dim).cursor_pointer().hover((s) => s.text_color(t.foreground))
      .on_click((_e, cx) => onClick(cx)).child(label);
  }

  heldLine(t, id, project) {
    if (!this.page?.work?.on || !this.projects?.some((p) => p.project === project && p.held) || this.hiddenHeld.has(id)) return null;
    return h_flex().w_full().py(6).gap(7).items_center().justify_center().text_size(11.5).text_color(t.muted)
      .child(`Waits until ${this.page.work.clock}`)
      .child(this.link(t, `home-send-${id}`, "Send anyway", (cx) => this.sendHeld(id, cx)));
  }

  sendHeld(id, cx) {
    if (this.busy || this.hiddenHeld.has(id)) return;
    this.hiddenHeld.add(id);
    this.busy = true;
    this.error = "";
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = await this.factory(["home", "send", id]);
        if (r.code !== 0) { this.hiddenHeld.delete(id); this.error = (r.stderr || r.stdout).trim(); }
      } catch (e) {
        this.hiddenHeld.delete(id);
        this.error = String(e?.message ?? e);
      }
      this.busy = false;
      this.reload(cx);
    });
  }

  dot(t, color) {
    return div().size(6).flex_none().rounded(3).bg(color);
  }

  // An issue's dot. Its color is the status, and hovering it says which.
  status(t, id, label, color) {
    return h_flex().id(id).size(14).mx(-4).flex_none().items_center().justify_center().tooltip(label).child(this.dot(t, color));
  }

  // A line that goes somewhere. The negative margin lines its text up with the section titles.
  line(t, id, onClick) {
    return h_flex().id(id).mx(-8).px(8).min_h(30).py(5).gap(9).items_center().rounded(7).text_size(12.8).cursor_pointer()
      .hover((s) => s.bg(t.hover)).on_click(onClick);
  }

  // The project's logo, else its letter in the color the sidebar gives its space.
  mark(t, project) {
    const color = t[shared("space.colors")?.[project.manager.space]];
    return project.logo ? image(project.logo).size(16).flex_none().rounded(4)
      : h_flex().size(16).flex_none().rounded(4).items_center().justify_center().bg(color ?? t.raised).text_size(9.5).font_bold().text_color(color ? t.solid_foreground : t.muted).child(project.project[0].toUpperCase());
  }

  // Someone who wrote or asks: a click opens the chat.
  caller(t, x) {
    return this.line(t, `home-chat-${x.id}`, (_e, cx) => this.show(x.id, cx)).child(this.dot(t, t.accent)).child(x.project ? this.mark(t, x.project) : this.face(t, 16))
      .child(div().flex_none().max_w(180).truncate().text_color(t.foreground).child(x.name))
      .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(plain(wordsIn(previewText(x.asks || x.thread.at(-1))))));
  }

  // A command an agent waits to have allowed. Allow and Deny answer exactly what is shown, or nothing.
  approval(t, project, who, x, prompt) {
    const id = x.address, act = (name, text, options) => [`home-${name}-${id}`, text, (cx) => this.act([name, id, prompt.key], cx), options];
    return v_flex().w_full().gap(9).p(12).rounded(8).bg(t.surface).border_1().border_color(t.blocked)
      .child(h_flex().w_full().gap(8).items_center().text_size(12.8).child(this.mark(t, project))
        .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(`${project.project} · ${who}`))
        .child(this.group(t, [[`home-terminal-${id}`, "Open its terminal", () => showAgent(id, { terminal: true }), { icon: "terminal" }], act("deny", "Deny", { icon: "reject" }), act("allow", "Allow", { icon: "accept", primary: true })])))
      .when(Boolean(prompt.title) || prompt.marks.length > 0, (el) => el.child(h_flex().w_full().flex_wrap().gap(6).items_center().text_size(12)
        .when(Boolean(prompt.title), (el) => el.child(div().text_color(t.muted).child(prompt.title)))
        .children(prompt.marks.map((mark) => div().flex_none().px(6).py(1).rounded(5).border_1().border_color(t.blocked).text_size(11).text_color(t.blocked).child(mark)))))
      .child(div().id(`home-command-${id}`).w_full().max_h(260).overflow_y_scroll().px(9).py(7).rounded(6).bg(t.background).font_family("monospace").text_size(11.5).text_color(t.foreground).whitespace_normal().child(prompt.command))
      .when(prompt.onScreen, (el) => el.child(div().text_size(12).text_color(t.dim).child("Read from its terminal")))
      .when(Boolean(prompt.reason), (el) => el.child(div().w_full().text_size(12).text_color(t.muted).whitespace_normal().child(prompt.reason)))
      .when(prompt.expires, (el) => el.child(div().text_size(12).text_color(t.blocked).child("Denied by itself soon if you don't answer")));
  }

  // What stuck agents ask, read once for each time they get stuck.
  readPrompts(cx) {
    const privateTerminals = new Set(lifeTerminals().map((x) => x.address));
    const stuck = terminals().filter((x) => x.state === "live" && isStuck(x) && !privateTerminals.has(x.address)), now = new Set(stuck.map((x) => x.address));
    for (const address of this.prompts.keys()) if (!now.has(address)) this.prompts.delete(address);
    for (const x of stuck) {
      const asks = `${x.status_ms} ${x.report?.msg}`;
      const known = this.prompts.get(x.address), tries = known?.asks === asks ? known.tries : 0;
      if (known?.asks === asks && (known.prompt || known.reading || tries >= 5)) continue; // the status can be there before the prompt is drawn
      this.prompts.set(x.address, { asks, prompt: null, tries: tries + 1, reading: true });
      cx.spawn(async (cx) => {
        const r = await this.factory(["approval", x.address]).catch(() => null), kept = this.prompts.get(x.address);
        if (kept?.asks !== asks) return;
        kept.reading = false;
        if (r?.code !== 0) return;
        kept.prompt = JSON.parse(r.stdout);
        cx.notify();
      });
    }
  }

  // Each section gives its rows, or nothing when it has nothing to say.
  briefing(t) {
    const { briefing } = this.page;
    return briefing && { right: div().flex_none().text_size(11.5).text_color(t.dim).child(ago(briefing.at)),
      gap: 14, rows: briefing.text.split(/\n+/).filter(Boolean).map((text) => this.withPills(t, text)) };
  }

  // A paragraph with each factory's name as a pill. Text can't hold elements, so every word is one and the row wraps.
  withPills(t, text) {
    let bold = false;
    return h_flex().w_full().flex_wrap().items_center().text_size(13).text_color(t.foreground).children(text.split(/\s+/).filter(Boolean).map((raw) => {
      const strong = bold || raw.includes("**"), word = raw.replaceAll("**", "");
      if (raw.split("**").length % 2 === 0) bold = !bold;
      const [, before, name, after] = word.match(/^([^\w]*)([\w-]+)(.*)$/) ?? [], project = this.projects.find((p) => p.project === name);
      if (!project || /^[\w./-]*\w/.test(after)) return div().when(strong, (el) => el.font_semibold()).child(word + SPACE);
      return h_flex().flex_none().items_center().when(Boolean(before), (el) => el.child(before))
        .child(h_flex().h(21).pl(3).pr(7).gap(5).items_center().rounded(6).bg(t.raised).border_1().border_color(t.border).text_size(12).child(this.mark(t, project)).child(name))
        .child(after + SPACE);
    }));
  }

  inbox(t, live) {
    const questions = [], stuck = [], quiet = [];
    const agent = (id, project, who, x) => {
      const prompt = this.prompts.get(x.address)?.prompt;
      return prompt ? this.approval(t, project, who, x, prompt) : this.line(t, `home-stuck-${id}`, () => showAgent(x.address, { terminal: true })).child(this.dot(t, t.blocked))
        .child(div().flex_none().text_color(t.foreground).child(`${project.project} · ${who}`))
        .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(x.report?.msg ?? (x.status === "error" ? "Hit an error" : "Needs you")));
    };
    const jiyu = this.chatWith("jiyu");
    if (jiyu.asks && !(this.hasCenter() && this.open === "jiyu")) questions.push(this.caller(t, jiyu));
    for (const p of this.projects) {
      for (const m of managersOf(p)) {
        const x = live.get(m.terminal);
        if (m.question?.with === "jiyu") quiet.push(p.project);
        const chat = this.chatWith(`${p.project}/${m.id}`);
        if (chat.asks || chat.fresh) questions.push(this.caller(t, chat));
        if (isStuck(x)) stuck.push(agent(m.terminal, p, m.title, x));
        else if (!x && p.tasks.some((task) => isOpen(task) && (task.manager ?? LEAD) === m.id)) {
          stuck.push(this.line(t, `home-gone-${p.project}-${m.id}`, (_e, cx) => this.act(["open", p.project, "--manager", m.id], cx)).child(this.dot(t, t.blocked))
            .child(div().flex_none().text_color(t.foreground).child(`${p.project} · ${m.title}`))
            .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child("Not running")).child(div().flex_none().text_size(11.5).text_color(t.dim).child("Restart")));
        }
      }
      for (const task of p.tasks) {
        const x = live.get(agentOf(task));
        if (isStuck(x)) stuck.push(agent(x.address, p, task.status === "review" ? `${task.id} review` : task.id, x));
      }
    }
    for (const x of this.list()) {
      const card = openCard(x.thread);
      if (card) questions.push(this.caller(t, { id: x.id, name: x.title ?? titleOf(x.text), asks: card }));
    }
    const rows = [...questions, ...stuck];
    if (quiet.length) rows.push(div().text_size(12).text_color(t.dim).child(`Jiyu is on ${quiet.length === 1 ? "a question" : `${quiet.length} questions`} from ${[...new Set(quiet)].join(", ")}`));
    return rows.length ? { rows } : null;
  }

  // Jiyu took this issue and is working right now.
  isOn(x) {
    if (x.id === "life") return lifeTerminals().some((a) => isLifeChat(a) && a.status === "working");
    if (x.manager) return x.thread.at(-1)?.by === "person" && terminals().some((a) => a.address === x.manager.terminal && a.status === "working");
    if (x.id === "jiyu") return this.page.on === "jiyu" && terminals().some((a) => a.address === this.page.jiyu && a.status === "working");
    return this.page.on === x.id && !x.hold && !x.summary && terminals().some((a) => a.address === this.page.jiyu && a.status === "working");
  }

  // Where an issue stands, in the person's words. Before they accept it, whose turn it is; after, how the work goes.
  standing(t, x) {
    const p = this.projects.find((p) => p.project === x.project), at = p?.handed?.find((h) => h.issue === x.id);
    const asks = p && managersOf(p).some((m) => m.question?.issue === x.id && m.question.with !== "jiyu");
    if (this.isOn(x)) return ["Jiyu is on it", t.working, 2];
    if (x.status === "review") return ["Your call", t.accent, 0];
    if (x.hold) return ["On hold", t.dim, 5];
    if (x.ready) return ["Ready to try", t.accent, 1];
    if (x.status === "yours" || x.needs || asks || openCard(x.thread)) return ["Needs you", t.accent, 1];
    if (x.status === "jiyu") return ["With Jiyu", t.muted, 2];
    if (x.status === "complete") return [x.summary ? "Complete" : "Jiyu finishes it", t.done, 6];
    return at?.taken ? ["In progress", t.working, 3] : ["Waiting", t.muted, 4];
  }

  list() {
    return this.page.issues.filter((x) => x.status !== "archived");
  }

  issueRows(t) {
    return this.list().map((x) => [x, this.standing(t, x)])
      .sort(([a, [, , i]], [b, [, , j]]) => i - j || (a.due ?? Infinity) - (b.due ?? Infinity) || a.id - b.id);
  }

  issueNeeds(t) {
    return this.issueRows(t).find(([, [, , rank]]) => rank <= 1)?.[1][1] ?? null;
  }

  folded(id) {
    return shared(FOLDED)?.[id] === true;
  }

  fold(id) {
    setShared(FOLDED, { ...(shared(FOLDED) ?? {}), [id]: !this.folded(id) });
  }

  sectionHeading(t, title, id, needs) {
    const folded = this.folded(id);
    return h_flex().id(`home-section-${id}`).w_full().h(18).flex_none().gap(4).items_center()
      .text_size(11.5).font_medium().text_color(t.dim).cursor_pointer()
      .hover((s) => s.text_color(t.foreground)).tooltip(folded ? "Unfold" : "Fold")
      .on_click((_e, cx) => {
        const menu = this.menus.get(id);
        if (menu) Object.assign(menu, { still: false, fold: Date.now() + HOLD });
        this.fold(id);
        cx.notify();
      })
      .child(div().flex_none().child(title))
      .child(svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`).size(10).flex_none())
      .child(div().flex_1())
      .when(Boolean(folded && needs), (el) => el.child(h_flex().w(18).h(18).flex_none().items_center().justify_center().child(this.dot(t, needs))));
  }

  // The list keeps to the bottom of the page and inside it.
  issues(t) {
    const rows = this.issueRows(t).map(([x, standing]) => [x.id, (live) => this.head(t, x, standing, live)]);
    return v_flex().w_full().min_h(0)
      .child(this.menu("issues", rows, { below: 10 }))
      .child(this.writing(t, this.newIssue, "new"));
  }

  // The conversation takes the center by zooming this pane over Jiyu's terminal; the dashboard stays on its right.
  pane() {
    return panes().find((p) => p.mod === "factory-home");
  }
  // The issue or the chat with this id, if it is still there.
  find(id) {
    return typeof id === "string" ? this.chatWith(id) : this.list().find((x) => x.id === id);
  }
  // What the center shows.
  shown() {
    return this.find(this.open);
  }
  markRead() {
    const x = this.page && this.projects && this.onScreen() && window()?.active ? this.shown() : null;
    if (x?.fresh) this.factory(["home", "read", x.id]).catch(() => {});
  }
  hasCenter() {
    if (this.surface.conversation) return true;
    if (this.surface.dashboard) return false;
    const pane = this.pane();
    return Boolean(pane) && (pane.zoomed || panes().filter((p) => p.tab === pane.tab).length === 1);
  }
  show(id, cx) {
    if (this.surface.dashboard) return run(typeof id === "number" ? `factory-status.home/issue/${id}` : `factory-status.contact/${id}`);
    this.syncDraftInputs(cx);
    const pane = this.pane();
    if (shared("factory.home.chat")?.tab === pane?.tab) setShared("factory.home.chat", null);
    this.navigate({ chat: id }, cx);
  }

  takeRequest(cx) {
    if (this.surface.conversation || this.surface.dashboard) return;
    const request = shared("factory.home.chat"), pane = this.pane();
    if (!request || request.project || pane && request.tab !== pane.tab) return;
    setShared("factory.home.chat", null);
    if (request.close && this.full) { this.full = null; cx.notify(); return; }
    if (request.close && this.open === null) return;
    this.navigate({ chat: request.close ? null : request.id ?? shared(LAST) ?? null, tab: request.tab }, cx);
  }

  navigate(target, cx) {
    if (target.terminal || target.chat !== "life") this.life.leave();
    if (!target.terminal) {
      const pane = this.pane();
      target.openFolder = target.chat !== this.open || !this.hasCenter() || focused()?.tab !== pane?.tab || centerShows() !== "work";
      // What is already in the center stays as it is, scrolled where the person left it.
      if (target.chat === this.open && this.hasCenter()) this.keepBottom(cx);
      else {
        this.hoveredMessage = null;
        this.soft = target.chat !== this.open && Boolean(this.page && this.projects) && this.onScreen();
        this.open = target.chat;
        this.beginThread(cx);
      }
      if (target.chat !== "life") setShared(LAST, target.chat);
      this.syncView();
      if (target.openFolder && this.hasCenter() && focused()?.tab === pane.tab && centerShows() === "work") {
        chatFolder(target.chat, pane.tab);
        target.openFolder = false;
      }
      cx.notify();
    }
    if (this.navigation) {
      this.navigation.target = target;
      this.navigation.until = Date.now() + 1500;
      this.navigation.ready = 0;
      return;
    }
    const state = this.navigation = { target, until: Date.now() + 1500, lastZoom: -Infinity, ready: 0 };
    const settle = (cx) => {
      if (Date.now() >= state.until) { this.navigation = null; return; }
      try {
        const target = state.target, all = panes();
        const pane = target.terminal ? all.find((p) => p.terminal === target.terminal) : this.pane();
        let ready = false;
        if (pane && (!target.tab || pane.tab === target.tab)) {
          const zoomed = all.find((p) => p.tab === pane.tab && p.zoomed);
          if (target.openFolder && (pane.zoomed || all.filter((p) => p.tab === pane.tab).length === 1 || (focused()?.tab === pane.tab && centerShows() === "work"))) {
            chatFolder(target.chat, pane.tab);
            target.openFolder = false;
          }
          if (target.terminal) {
            if (focused()?.pane !== pane.pane || focused()?.tab !== pane.tab || zoomed || centerShows() !== "work") {
              if (!zoomed || Date.now() - state.lastZoom > 500) {
                showAgent(target.terminal, { terminal: true });
                if (zoomed) state.lastZoom = Date.now();
              }
            } else ready = true;
          } else if (!pane.zoomed && all.filter((p) => p.tab === pane.tab).length > 1) {
            // Prepare Home before selecting its tab, so the dashboard never flashes on the way back.
            if (Date.now() - state.lastZoom > 500) {
              run("pane.zoom", { pane: pane.pane });
              state.lastZoom = Date.now();
            }
          } else if (!target.terminal && (focused()?.tab !== pane.tab || centerShows() !== "work")) {
            const space = spaces().find((s) => s.tabs.some((t) => t.id === pane.tab));
            if (space && !space.active) run("space.select", { id: space.id });
            run("tab.select", { id: pane.tab });
            run("pane.focus", { pane: pane.pane });
            showWork();
          } else if (focused()?.pane !== pane.pane || focused()?.tab !== pane.tab) {
            run("pane.focus", { pane: pane.pane });
          } else ready = true;
        }
        state.ready = ready ? state.ready + 1 : 0;
        if (state.ready >= 2) {
          this.navigation = null;
          if (!target.terminal) {
            (this.open === "life" ? this.life.input : this.replies.get(this.open))?.focus();
            cx.timer.after(300, () => this.markRead());
          }
          cx.notify();
          return;
        }
      } catch { state.ready = 0; }
      cx.timer.after(80, settle);
    };
    cx.timer.after(80, settle);
  }

  // Buttons that act on one thing, as one control. Each is what `button` takes.
  group(t, buttons) {
    return h_flex().flex_none().rounded(7).border_1().border_color(t.input).bg(t.raised).children(buttons.map(([id, text, onClick, options], i) =>
      this.button(t, id, text, onClick, options).h(26).border_0().when(i > 0, (el) => el.border_l_1().border_color(t.input))
        .rounded(0).when(i === 0, (el) => el.rounded_l(6)).when(i === buttons.length - 1, (el) => el.rounded_r(6))));
  }

  button(t, id, text, onClick, { primary = false, off = "", icon = "", lit = false } = {}) {
    const idle = this.busy || Boolean(off);
    return h_flex().id(id).h(28).px(icon ? 0 : 12).when(Boolean(icon), (el) => el.w(30)).flex_none().items_center().justify_center().rounded(7).border_1().text_size(12)
      .border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised).text_color(primary ? t.solid_foreground : lit ? t.accent : t.foreground)
      .when(Boolean(off || icon), (el) => el.tooltip(off ? `${text}: ${off[0].toLowerCase()}${off.slice(1)}` : text))
      .when(idle, (el) => el.opacity(0.5)).when(!idle, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)).on_click((_e, cx) => onClick(cx))).child(icon ? svg(icon.includes("/") ? icon : `mods/factory-home/${icon}.svg`).size(14) : text);
  }

  textarea(t, input) {
    return Textarea.new(input).token(({ token, range, line_height }) => this.pill(t, token.id, `Image ${input.tokens().filter((x) => x.range.start <= range.start).length}`, line_height)).on_token_click(({ token }, cx) => this.enlarge(token.id, cx)).min_w(0).min_h(32).px(10).py(6).rounded(8).border_1().border_color(t.input).bg(t.background).text_size(12.8).text_color(t.foreground);
  }

  writing(t, input, key) {
    const target = this.replyTarget(key);
    const row = h_flex().w_full().flex_none().gap(8).items_end()
      .child(this.textarea(t, input).flex_1())
      .when(key === "life" ? Boolean(input.value().trim()) : this.unsent.has(key), (el) => el.child(this.button(t, `home-send-${key}`, "Send", (cx) => input.send(cx), { primary: true, icon: "send", off: key === "life" && this.life.sending ? "Sending" : "" }).size(32)));
    return v_flex().w_full().flex_none().gap(4)
      .on_key_down((e, cx) => { if (e.key === "escape" && this.replyTarget(key)) { this.setReplyTarget(key, null, cx); cx.stop_propagation(); } })
      .when(Boolean(target), (el) => el.child(h_flex().w_full().min_w(0).gap(6).items_center().text_size(11.5).text_color(t.dim)
        .child(div().flex_1().min_w(0).truncate().child(target.text))
        .child(h_flex().id(`home-reply-cancel-${key}`).size(22).flex_none().items_center().justify_center().cursor_pointer().accessibility_label("Cancel reply").tooltip("Cancel reply")
          .on_click((_e, cx) => this.setReplyTarget(key, null, cx)).child("×"))))
      .child(row);
  }

  // Jiyu's picture is `picture` in home.json, else a letter.
  face(t, size = 24) {
    return this.page.picture ? image(this.page.picture).size(size).flex_none().rounded_full()
      : h_flex().size(size).flex_none().rounded_full().items_center().justify_center().bg(t.accent).text_size(size < 24 ? 9.5 : 11).font_bold().text_color(t.solid_foreground).child("J");
  }

  // An issue's line. A click opens its conversation, or closes it.
  head(t, x, [label, color], live) {
    const before = ["jiyu", "review"].includes(x.status), open = x.id === this.open && this.hasCenter();
    // Opaque, and one click is one row's: rows pass over each other as they glide.
    return h_flex().id(`home-issue-${x.id}`).w_full().px(8).gap(9).items_center().overflow_hidden().rounded(7).text_size(12.8).cursor_pointer()
      .bg(open ? t.selected : t.background).hover((s) => s.bg(open ? t.selected : t.hover))
      .when(live, (el) => el.on_click((_e, cx) => { cx.stop_propagation(); this.show(open ? null : x.id, cx); }))
      .child(this.status(t, `home-status-${x.id}`, label, color))
      .child(div().flex_1().min_w(0).truncate().text_color(x.status === "complete" ? t.muted : t.foreground).child(x.title ?? titleOf(x.text)))
      .when(Boolean(x.urgent) && x.status !== "complete", (el) => el.child(svg("mods/factory-home/urgent.svg").size(12).flex_none().text_color(t.accent)))
      .when(x.due !== null && x.status !== "complete", (el) => el.child(div().flex_none().text_size(11.5).text_color(isDue(x) ? t.blocked : t.dim).child(dueText(x))))
      .when(Boolean(x.project) && !before, (el) => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child(x.project)));
  }

  // Like a chat: Jiyu on the left, the person on the right, what happened in between. Messages in a row from one side
  // sit together, with Jiyu's picture at the last. The time shows where the talk picks up again.
  conversationRows(t, x, measured, boxes) {
    const privateChat = x.id === "life";
    const me = home().split("/").filter(Boolean).pop() ?? "You", messages = x.manager || x.id === "jiyu" || privateChat ? x.thread : [x, ...x.thread];
    const transcripts = messages.filter((m) => m.questions && m.answers).map((m) => ({ card: m, pattern: this.cardReplyPattern(m), at: m.answeredAt }));
    const heldAnswers = new Map();
    const all = messages.filter((m) => {
      if (m.by !== "person") return true;
      const i = transcripts.findIndex((a) => m.at >= a.at && a.pattern.test(m.text));
      if (i < 0) return true;
      const [answer] = transcripts.splice(i, 1);
      if (m.held) heldAnswers.set(answer.card.at, m.held);
      return false;
    });
    const face = () => (privateChat ? svg("mods/factory-sidebar/life.svg").size(24).flex_none().text_color(t.muted) : x.manager ? div().size(24).flex_none().p(4).child(this.mark(t, x.project)) : this.face(t)), side = (m) => (m && !m.event ? m.by : null);
    const middle = () => h_flex().w_full().py(6).gap(7).items_center().justify_center().text_size(11.5).text_color(t.muted);
    const heldId = (m) => m?.held ?? heldAnswers.get(m?.at);
    const heldAtEnd = messages.at(-1)?.held && x.manager && x.project?.held && this.page?.work?.on && !this.hiddenHeld.has(messages.at(-1).held);
    const on = this.isOn(x) && !heldAtEnd, rows = [], messageRows = new Map(), arrived = this.arrivals(all, on), dots = this.shownThread?.dots;
    const put = (m, row, part = "") => {
      const key = keyOf(m), glide = arrived.get(key);
      if (glide) boxes.add(row = this.arriving(row, `home-arrival-${this.threadGeneration}-${key}${part}`, glide, part, measured));
      rows.push(row);
    };
    const timeline = all.map((m, i) => ({ m, i, at: m.at }));
    if (!x.manager && x.id !== "jiyu" && !privateChat) {
      timeline.push(...this.issueWork(t, x));
      timeline.sort((a, b) => (a.at ?? Infinity) - (b.at ?? Infinity));
    }
    timeline.forEach(({ m, i, rows: work }, n) => {
      if (work) { rows.push(...work); return; }
      if (m.event) {
        put(m, middle().child(this.dot(t, { accepted: t.done, done: t.done, started: t.working, resumed: t.done }[m.event] ?? t.dim))
          .child({ accepted: `${me} accepted this`, handed: `Jiyu gave this to ${x.project}`, started: `${x.project} started`, done: `${me} is done with this`, hold: `${me} put this on hold`, resumed: `${me} resumed this`, yours: `Jiyu left this to ${me}` }[m.event] ?? m.event)
          .child(div().text_size(11).text_color(t.dim).child(sentAt(m.at))));
        return;
      }
      const pause = (a, b) => b.at - a.at > 10 * 60000, late = i === 0 || pause(all[i - 1], m);
      if (late) put(m, middle().text_size(11).text_color(t.dim).child(sentAt(m.at)), "-time");
      const mine = m.by === "person", first = late || side(timeline[n - 1]?.m) !== m.by, last = side(timeline[n + 1]?.m) !== m.by || pause(m, all[i + 1]);
      messageRows.set(m.at, rows.length);
      const inline = !privateChat && Boolean(m.text.match(PASTED)), said = privateChat ? m.text : m.text.split("\n").filter((line) => !isPicture(line)).join("\n").trim(), pictures = privateChat ? [] : m.text.split("\n").filter(isPicture).map((line) => line.trimStart());
      const bubble = v_flex().when(Boolean(m.questions), (el) => el.w_full()).max_w(680).min_w(0).gap(8).px(13).py(7).rounded(17).bg(mine ? t.selected : t.background).border_1().border_color(mine ? t.selected : t.border).text_size(12.8).text_color(t.foreground)
        .when(Boolean(m.pending), (el) => el.opacity(0.5))
        .when(!first, (el) => (mine ? el.rounded_tr(5) : el.rounded_tl(5))).when(!last, (el) => (mine ? el.rounded_br(5) : el.rounded_bl(5)))
        .when(Boolean(m.to), (el) => el.child(div().id(`home-quote-${x.id}-${m.at}`).w_full().min_w(0).truncate().text_size(11.5).text_color(t.dim)
          .when(all.some((old) => !old.event && old.at === m.to.at), (el) => el.cursor_pointer().on_click((_e, cx) => {
            this.followEnd = false;
            this.thread.scroll_to_item(messageRows.get(m.to.at)); cx.notify();
          })).child(m.to.text)))
        .when(Boolean(m.questions), (el) => el.child(this.questionCard(t, m)))
        .when(!m.questions && Boolean(said), (el) => el.child(inline ? this.withPictures(t, `${x.id}-${i}`, said) : TextView.markdown(`home-issue-${x.id}-${i}`, lines(said)).raw_html(false).selectable(true)))
        .children((m.questions ? [] : pictures).map((file, n) => this.picture(t, file, 640, 420, `home-picture-${x.id}-${i}-${n}`)));
      const id = `home-message-${x.id}-${m.at}`, canReply = !privateChat && !m.questions && !x.summary && this.replies.has(x.id);
      const action = div().w(36).flex_none().when(canReply && this.hoveredMessage === id, (el) => el.child(div().id(`${id}-reply`).text_size(11).text_color(t.dim).cursor_pointer()
        .on_click((_e, cx) => { this.setReplyTarget(x.id, m, cx); this.replies.get(x.id).focus(); }).child("Reply")));
      const content = h_flex().when(!mine, (el) => el.flex_1()).min_w(0).max_w(720).gap(4).items_center().children(mine ? [action, bubble] : [bubble, action]);
      put(m, (mine ? h_flex().w_full().mt(first ? 6 : 0).pl(24).justify_end().child(content)
        : h_flex().w_full().mt(first ? 6 : 0).gap(8).items_end().child(last ? face() : div().w(24).flex_none()).child(content))
        .id(id).on_hover((over, cx) => { this.hoveredMessage = over ? id : this.hoveredMessage === id ? null : this.hoveredMessage; cx.notify(); }));
      const mail = heldId(m), held = mail && x.manager && x.project?.held && this.page?.work?.on && !this.hiddenHeld.has(mail) ? mail : null;
      if (held) put(m, this.heldLine(t, held, x.project.project), "-held");
    });
    if (on || dots) {
      let row = h_flex().w_full().mt(6).gap(8).items_end().child(face())
        .child(h_flex().h(34).px(13).gap(4).items_center().rounded(17).border_1().border_color(t.border).text_size(16).text_color(t.muted)
          .children([0, 1, 2].map((i) => div().w(7).flex_none().frames([0, 1, 2, 3].map((n) => (n === i ? "•" : "·")), 260))));
      if (dots) boxes.add(row = this.typing(row, `home-dots-${x.id}-${this.threadGeneration}`, dots, measured));
      rows.push(row);
    }
    return rows;
  }

  conversation(t, x) {
    const generation = this.threadGeneration, boxes = new Set(); // of rows that came in, and the dots
    const measured = (_size, cx) => this.threadLayout(x.id, generation, rows.length, cx);
    const rows = this.conversationRows(t, x, measured, boxes);
    return v_flex().id(`home-thread-${x.id}`).w_full().min_h(0).gap(GAP).opacity(this.threadReady ? 1 : 0).overflow_y_scroll().track_scroll(this.thread)
      .transition("opacity", this.soft && this.threadReady ? FADE : NONE)
      .on_size_change(measured).on_scroll_wheel((_e, cx) => this.scrollThread(cx))
      // An opening box is never put in the tail's: its path must not change as rows follow it or go.
      .children(rows.map((row, i) => i === rows.length - 1 && !boxes.has(row)
        ? div().id(`home-tail-${x.id}-${generation}-${rows.length}`).w_full().flex_none().on_size_change(measured).child(row)
        : row.flex_none()))
      // New with each count, so the end is measured when the last row has no tail box of its own.
      .child(div().id(`home-end-${x.id}-${generation}-${rows.length}`).h(1).w_full().flex_none().on_size_change(measured));
  }

  issueWork(t, x) {
    const groups = [];
    for (const p of this.projects) {
      const tasks = p.tasks.filter((task) => task.issue != null && String(task.issue) === String(x.id) && (task.status === "done" || !task.archived));
      for (const m of managersOf(p)) {
        const mine = tasks.filter((task) => (task.manager ?? LEAD) === m.id);
        if (mine.length) groups.push({ key: `${p.project}/${m.id}`, name: this.chatWith(`${p.project}/${m.id}`).name, tasks: mine });
      }
    }
    const middle = () => h_flex().w_full().min_w(0).py(6).gap(7).items_center().justify_center().text_size(11.5).text_color(t.muted);
    const at = (task) => task.status !== "done" && task.usageLimit ? task.usageLimit.at : task.since;
    const row = (task, group) => {
      const state = task.status === "done" ? "done" : task.usageLimit ? "usage limit" : { queued: "waiting", working: "working", submitted: "in review", review: "in review", changes: "sent back", approved: "approved", stopped: "stopped" }[task.status];
      const since = at(task);
      const text = `${groups.length > 1 ? `${group.name} · ` : ""}${task.id} · ${task.model ?? task.role ?? task.modelName ?? "Unknown model"} · ${state}${since == null ? "" : ` · ${ago(since)}`}`;
      const address = task.liveTerminal ?? (task.status === "review" ? task.reviewer : task.terminal);
      const live = address && terminals().some((a) => a.address === address && a.state === "live");
      return middle().id(`home-work-${x.id}-${group.key}/${task.id}`).when(Boolean(live), (el) => el.cursor_pointer().hover((s) => s.text_color(t.foreground)).on_click(() => showAgent(address)))
        .child(this.dot(t, { working: t.working, "in review": t.working, approved: t.done, done: t.done, "usage limit": t.blocked }[state] ?? t.dim))
        .child(div().min_w(0).truncate().tooltip(text).child(text));
    };
    const tasks = groups.flatMap((group) => group.tasks.map((task) => ({ task, group, at: at(task) })));
    const done = tasks.filter(({ task }) => task.status === "done").sort((a, b) => (a.at ?? Infinity) - (b.at ?? Infinity));
    const rows = x.status === "complete" ? [] : tasks.filter(({ task }) => task.status !== "done").map(({ task, group, at }) => ({ at, rows: [row(task, group)] }));
    if (done.length) {
      const finished = [middle().id(`home-work-done-${x.id}`).cursor_pointer().hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => {
        this.keepBottom(cx);
        if (this.finished.has(x.id)) this.finished.delete(x.id); else this.finished.add(x.id);
        cx.notify();
      }).child(`${done.length} ${done.length === 1 ? "task" : "tasks"} done`)];
      if (this.finished.has(x.id)) finished.push(...done.map(({ task, group }) => row(task, group)));
      rows.push({ at: done.reduce((latest, item) => item.at == null ? latest : Math.max(latest ?? item.at, item.at), undefined), rows: finished });
    }
    return rows;
  }

  // The buttons that change an issue sit at the top, away from Send. A decision waits until the text box is empty.
  chat(t, x) {
    if (x.manager || x.id === "jiyu" || x.id === "life") return this.managerChat(t, x);
    const id = String(x.id), [label, color] = this.standing(t, x), done = x.status === "complete", reply = this.replies.get(x.id);
    const off = this.unsent.has(x.id) ? "Send or clear your reply first" : "";
    const act = (name, text, options) => [`home-${name}-${id}`, text, (cx) => this.act(["home", name, id], cx), { icon: name, ...options }];
    const accepted = ["waiting", "handed"].includes(x.status), actions = [
      ["jiyu", "waiting", "handed"].includes(x.status) && !x.hold && act("urgent", x.urgent ? "Not urgent" : "Urgent", { lit: Boolean(x.urgent) }),
      accepted && (x.hold ? act("resume", "Resume") : act("hold", "Put on hold")),
      (["jiyu", "review"].includes(x.status) || Boolean(x.hold)) && act("reject", "Reject", { off }),
      x.status === "review" && act("accept", "Accept", { primary: true, off }),
      (accepted && !x.hold || x.status === "yours") && ["home-done-" + id, "Done", (cx) => this.act(["home", "done", id, String(x.thread.length)], cx), { icon: "done", primary: Boolean(x.ready), off }],
      done && Boolean(x.summary) && act("archive", "Archive"),
    ].filter(Boolean);
    const held = (x.held ?? []).filter((item) => item?.id && this.page?.work?.on && this.projects.some((p) => p.project === item.project && p.held));
    return v_flex().flex_1().min_w(0).h_full().min_h(0).px(24).pt(16).pb(16).gap(14)
      .child(h_flex().w_full().flex_none().gap(9).items_center()
        .child(this.status(t, "home-chat-status", label, color))
        .child(div().flex_1().min_w(0).truncate().text_size(13.5).font_medium().child(x.title ?? titleOf(x.text)))
        .when(actions.length > 0, (el) => el.child(this.group(t, actions)))
        .child(this.closer(t)))
      .children(held.map((item) => this.heldLine(t, item.id, item.project)).filter(Boolean))
      .child(this.conversation(t, x).flex_1())
      .when(done && Boolean(x.summary), (el) => el.child(div().w_full().flex_none().p(12).rounded(8).bg(t.surface).text_size(12.8).child(TextView.markdown(`home-summary-${id}`, lines(x.summary ?? "")).raw_html(false).selectable(true))))
      .when(!(done && x.summary) && Boolean(reply), (el) => el.child(this.writing(t, reply, x.id)));
  }

  closer(t) {
    return h_flex().id("home-close").size(28).flex_none().items_center().justify_center().rounded(7).cursor_pointer().text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
          .tooltip("Close").on_click((_e, cx) => this.show(null, cx)).child(svg("mods/pane/close.svg").size(13));
  }
  managerHeader(t, x, projectPage = false) {
    const code = projectPage && shared("factory.project")?.mode === "project-terminal";
    const life = x.id === "life", jiyu = x.id === "jiyu", terminal = projectPage ? x.terminal : life ? lifeTerminals().find(isLifeChat)?.address : jiyu ? this.page.jiyu : x.manager.terminal;
    const live = terminals().find((a) => a.address === terminal && a.state === "live");
    const problem = !live ? "Not running" : isStuck(live) ? (life ? "Needs you" : live.report?.msg ?? "Needs permission") : "";
    const tip = code ? "Chat" : life ? "Open Life's terminal" : live?.program?.name ?? "Claude Code";
    return h_flex().w_full().flex_none().gap(9).items_center().child(life ? svg("mods/factory-sidebar/life.svg").size(24).text_color(t.muted) : jiyu ? this.face(t) : this.mark(t, x.project))
        .child(div().flex_1().min_w(0).truncate().text_size(13.5).font_medium().child(x.name))
        .when(!life && !projectPage, (el) => el.child(this.closer(t)))
        .child(h_flex().flex_none().gap(4).items_center().tooltip(problem ? `${tip}: ${problem}` : tip)
          .when(Boolean(problem), (el) => el.child(this.dot(t, t.blocked)))
          .child(this.button(t, "home-chat-terminal", problem ? `${tip}: ${problem}` : tip, (cx) => {
            if (projectPage) return run("factory-status.swap-conversation");
            if (shared("factory.home.chat")?.tab === this.pane()?.tab) setShared("factory.home.chat", null);
            if (live && !life) showAgent(terminal, { terminal: true });
            else if (live) this.navigate({ terminal }, cx);
          }, { icon: code ? "mods/factory-changes/icons/message-square.svg" : "terminal" })));
  }

  managerChat(t, x) {
    const life = x.id === "life";
    return v_flex().flex_1().min_w(0).h_full().min_h(0).px(24).pt(this.surface.conversation ? 0 : 16).pb(16).gap(14)
      .when(!this.surface.conversation, (el) => el.child(this.managerHeader(t, x)))
      .when(Boolean(this.surface.conversation && (this.draftError || this.error || this.loadError)), (el) => el.child(div().text_size(12).text_color(t.blocked).child(this.draftError || this.error || this.loadError)))
      .child(this.conversation(t, x).flex_1())
      .when(life && Boolean(this.life.error || this.life.readError), (el) => el.child(div().text_size(12).text_color(t.blocked).child(this.life.error || this.life.readError)))
      .child(this.writing(t, life ? this.life.input : this.replies.get(x.id), x.id));
  }

  // Who to chat with: Jiyu, then every manager that is running.
  contacts(t, live) {
    const managers = this.projects.flatMap((p) => managersOf(p).filter((m) => live.has(m.terminal)).map((m) => this.chatWith(`${p.project}/${m.id}`)));
    const contacts = [this.chatWith("jiyu"), ...managers];
    const needs = contacts.some((x) => x.fresh || x.asks) ? t.accent : null;
    const rows = contacts.map((x) => [x.id, (live) => {
      const open = x.id === this.open && this.hasCenter();
      return h_flex().id(`home-contact-${x.id}`).w_full().px(8).gap(9).items_center().overflow_hidden().rounded(7).text_size(12.8).cursor_pointer()
        .bg(open ? t.selected : t.background).hover((s) => s.bg(open ? t.selected : t.hover))
        .when(live, (el) => el.on_click((_e, cx) => { cx.stop_propagation(); this.show(x.id, cx); }))
        .child(x.project ? this.mark(t, x.project) : this.face(t, 16))
        .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(x.project ? x.manager.title : x.name))
        .when(Boolean(x.fresh || x.asks), (el) => el.child(this.dot(t, t.accent)))
        .when(Boolean(x.project), (el) => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child(x.project.project)));
    }]);
    // Many managers scroll here rather than push the issues off the page.
    return v_flex().w_full().flex_none().px(18).pt(6).pb(8)
      .child(this.sectionHeading(t, "Contacts", "contacts", needs))
      .child(this.menu("contacts", rows, { above: 8, max: 280 }).flex_none());
  }

  // The center while nothing is open.
  nothing(t) {
    return v_flex().id("home-nothing").flex_1().min_w(0).h_full().items_center().justify_center().gap(8)
      .child(svg("mods/factory-sidebar/house.svg").size(24).flex_none().text_color(t.dim))
      .child(div().text_size(12.8).text_color(t.dim).child("Pick a contact or an issue."));
  }

  // The empty page as it opens: like a chat, it fades in once it is laid out.
  arrivingNothing(t) {
    const hidden = this.soft && !this.threadReady;
    return v_flex().id("home-nothing-fade").flex_1().min_w(0).h_full().opacity(hidden ? 0 : 1)
      .transition("opacity", this.soft && !hidden ? FADE : NONE)
      .on_size_change((_size, cx) => {
        if (this.open !== null || this.threadReady) return;
        this.threadOpening = null;
        this.threadReady = true;
        cx.notify();
      })
      .child(this.nothing(t));
  }

  // What the managers say: everything new since "Caught up", else their latest.
  reports(t, live) {
    const seen = this.page.seen ?? 0, groups = this.projects.filter((p) => p.reports?.length);
    if (!groups.length) return null;
    const color = { win: t.done, setback: t.working, blocker: t.blocked }, word = { win: "Win", setback: "Setback", blocker: "Blocker" };
    return { gap: 14, right: groups.some((p) => p.reports.at(-1).at > seen) ? this.link(t, "home-seen", "Caught up", (cx) => this.act(["home", "seen"], cx)) : null,
      rows: groups.sort((a, b) => b.reports.at(-1).at - a.reports.at(-1).at).map((p) => {
        const fresh = p.reports.filter((r) => r.at > seen), shown = (fresh.length ? fresh.slice(-4) : p.reports.slice(-1)).reverse(), titles = new Map(managersOf(p).map((m) => [m.id, m.title]));
        return v_flex().w_full().gap(6)
          .child(this.heading(t, live, p, "report").child(div().flex_none().text_size(11.5).text_color(t.dim).child(ago(shown[0].at))))
          .children(shown.map((r) => h_flex().w_full().pl(24).gap(8).items_start().text_size(12.8)
            .child(div().w(52).flex_none().text_color(color[r.kind]).child(word[r.kind]))
            .child(v_flex().flex_1().min_w(0).gap(2)
              .child(div().w_full().whitespace_normal().text_color(fresh.length ? t.foreground : t.muted).child(r.text))
              .when(Boolean(r.next), (el) => el.child(div().w_full().whitespace_normal().text_color(t.dim).child(`Next: ${r.next}`)))
              .when(p.managers?.length > 0, (el) => el.child(div().text_size(11.5).text_color(t.dim).child(titles.get(r.manager) ?? r.manager))))))
          .when(fresh.length > 4, (el) => el.child(div().pl(24).text_size(12).text_color(t.dim).child(`and ${fresh.length - 4} earlier`)));
      }) };
  }

  // Does the product work, does the work pass, and what is the factory changing about itself.
  performance(t, live) {
    const groups = this.projects.filter((p) => p.performance.finished || p.measures?.length || p.lessons?.length);
    const row = (label, text, color = t.foreground) => h_flex().w_full().pl(24).gap(8).items_start().text_size(12.8)
      .child(div().w(68).flex_none().text_color(t.dim).child(label)).child(div().flex_1().min_w(0).whitespace_normal().text_color(color).child(text));
    return groups.length ? { gap: 14, rows: groups.map((p) => {
      const { finished, passed } = p.performance, lesson = p.lessons?.filter((x) => !x.result).at(-1), learned = p.lessons?.filter((x) => x.result).at(-1);
      return v_flex().w_full().gap(6)
        .child(this.heading(t, live, p, "performance").when(finished > 0, (el) => el.child(div().id(`home-passed-${p.project}`).flex_none().text_size(11.5).text_color(t.dim)
          .tooltip("Reviewed tasks that passed their first review").child(`${passed} of ${finished} passed first time`))))
        .children((p.measures ?? []).map((m) => h_flex().w_full().pl(24).gap(10).items_start().text_size(12.8)
          .child(div().flex_1().min_w(0).whitespace_normal().text_color(t.muted).child(m.text))
          .child(div().max_w(180).flex_none().whitespace_normal().text_color(m.result ? t.foreground : t.dim).child(m.result ?? "Not measured"))))
        .when(Boolean(lesson), (el) => el.child(row("Weakness", lesson.weakness)).child(row("Trying", lesson.change, t.muted)))
        .when(Boolean(learned), (el) => el.child(row("Learned", learned.result, t.muted)));
    }) } : null;
  }

  // A factory's name over its lines; a click goes to its manager.
  heading(t, live, p, part) {
    return h_flex().w_full().gap(8).items_center().child(h_flex().id(`home-${part}-${p.project}`).flex_1().min_w(0).gap(8).items_center().text_size(12.8).text_color(t.muted).cursor_pointer()
      .hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => run(`factory-status.project/${p.project}/manager`))
      .child(this.mark(t, p)).child(div().min_w(0).truncate().child(p.project)));
  }

  today(t) {
    const { state, items } = this.life.today;
    if (state === "off") return null;
    const message = state === "login" ? "Sign in to Google again" : items ? null
      : state === "offline" ? "Offline" : state === "failed" ? "Couldn't load" : null;
    const rows = !message && items !== null ? items.map((item) => h_flex().w_full().gap(10).items_start().text_size(12.8)
      .child(div().w(48).flex_none().text_color(t.muted).child(item.allDay ? "All day" : clock(new Date(item.when))))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(div().w_full().truncate().child(item.title))
        .when(Boolean(item.detail), (el) => el.child(div().w_full().truncate().text_size(11.5).text_color(t.dim).child(item.detail))))) : [];
    return v_flex().w_full().flex_none().gap(8)
      .child(h_flex().w_full().h(28).mb(-10).items_center().text_size(11.5).font_medium().text_color(t.dim).child("Today"))
      .when(Boolean(message), (el) => el.child(div().text_size(12.8).text_color(t.muted).child(message)))
      .when(!message && items !== null, (el) => el.child(v_flex().w_full().gap(10)
        .when(!items.length, (el) => el.child(div().text_size(12.8).text_color(t.muted).child("Nothing left today")))
        .children(rows)));
  }

  render(cx) {
    if (this.closed) return div();
    const t = theme();
    if (this.surface.header) {
      const manager = projectManager();
      this.page = { picture: shared("factory.status")?.picture };
      return h_flex().size_full().px(24).pt(16).pb(14).bg(t.background).text_color(t.foreground)
        .when(Boolean(manager), (el) => el.child(this.managerHeader(t, manager, true)));
    }
    if (this.surface.conversation) {
      const x = this.page && this.projects && shared("factory.project")?.chat === this.open && this.shown();
      if (!x || !this.replies.has(x.id)) return div().size_full();
      if (this.previews.has(this.full)) return this.fullPicture(t, true);
      return h_flex().size_full().min_h(0).items_start().bg(t.background).text_color(t.foreground).child(this.managerChat(t, x));
    }
    const center = this.hasCenter();
    const open = this.page && this.projects && center ? this.shown() : null;
    const empty = this.open === null && center;
    const root = v_flex().id("factory-home").h_full().min_h(0).bg(t.background).text_color(t.foreground);
    const error = this.draftError || this.error || this.loadError;
    const body = v_flex().w_full().px(18).pt(16).pb(16).gap(22);
    const life = open?.id === "life";
    let issues = null; // keeps to the bottom, whatever its place in the order
    let headed = false;
    if (life) {
      const today = this.today(t);
      if (today) body.child(today);
    }
    if (!life && error) body.child(div().w_full().whitespace_normal().text_size(12).text_color(t.blocked).child(error));
    const live = new Map(terminals().filter((x) => x.state === "live").map((x) => [x.address, x]));
    if (!life && this.page && this.projects) {
      const work = this.page.work;
      if (work?.on) {
        const title = work.title ?? "";
        body.child(h_flex().w_full().min_h(24).gap(6).items_center().text_size(12.8)
          .child(div().flex_none().text_color(t.muted).child(`Work until ${work.clock}`))
          .when(Boolean(title && work.issue != null), (el) => el.child(div().min_w(0).flex_1().truncate().text_color(t.dim).cursor_pointer()
            .tooltip(title).on_click((_e, cx) => this.show(work.issue, cx)).child(title))));
        for (const allowed of work.let ?? []) body.child(div().w_full().min_h(20).truncate().text_size(12.8).text_color(t.dim)
          .tooltip(`${allowed.project} may run: ${allowed.reason}`).child(`${allowed.project} may run: ${allowed.reason}`));
      }
      for (const { id, title } of this.page.sections) {
        if (id === "issues") {
          issues = v_flex().w_full().min_h(0).px(18).pt(6).pb(16).gap(8)
            .child(this.sectionHeading(t, title, "issues", this.issueNeeds(t))).child(this.issues(t));
          continue;
        }
        const section = this[id](t, live);
        if (!section) continue;
        const top = !headed;
        headed = true;
        body.child(v_flex().w_full().flex_none().gap(8)
          .child(h_flex().w_full().h(top ? 28 : 18).when(top, (el) => el.mb(-10)).gap(8).items_center()
            .child(div().flex_1().min_w(0).truncate().text_size(11.5).font_medium().text_color(t.dim).child(title))
            .when(Boolean(section.right), (el) => el.child(section.right)))
          .child(v_flex().w_full().gap(section.gap ?? 8).children(section.rows)));
      }
    }
    root.child(div().id("factory-home-scroll").flex_1().min_h(150).overflow_y_scrollbar().child(body)).when(Boolean(issues), (el) => el.child(this.contacts(t, live)).child(issues));
    // Menus that are not drawn are simply there when they are again.
    if (!issues || this.previews.has(this.full)) this.menus.clear();
    if (this.previews.has(this.full)) return this.fullPicture(t, open || empty);
    const content = h_flex().size_full().min_h(0).items_start().bg(t.background).text_color(t.foreground)
      .when(Boolean(open), (el) => el.child(this.chat(t, open)))
      .when(empty, (el) => el.child(this.arrivingNothing(t)))
      .child(open || empty ? root.w_2_5().flex_none().border_l_1().border_color(t.border) : root.flex_1().min_w(0));
    return content;
  }
}
