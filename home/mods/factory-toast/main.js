// Notifications that are for the person. Herdr posts one whenever any agent finishes a turn; here it shows
// only if the person wrote to that agent in that turn (`factory heard`). Questions, errors and agents that
// wait for the person always show. It names the agent the way the person knows it (`factory who`).
// Herdr's own sounds are off in settings.json, so this plays them.
//
// They stack at the bottom right and spread into a list under the mouse. Herdr opens one copy of this mod
// per notification; it hands the notification to one list and closes itself. Windows of this mod draw the
// list. Herdr can't move or resize an open window, so a change opens a new one where it now belongs.
// When that one would be smaller (folding, a removal), the cards first move inside the old window.
//
// Scrolling moves the cards with the fingers: down folds, up spreads again, one change per gesture. A
// list longer than the window only scrolls.

import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { checking, closeOverlay, exec, home, openOverlay, playSound, props, run, settings, shared, terminals, theme } from "herdr";

const MOD = "factory-toast";
const DOT = { error: "blocked", warning: "working", success: "done", info: "accent" };
// Herdr's own toast: size, distance from the window's edges and between two. Px at zoom 1.
const W = 340, H = 72, EDGE = 16, GAP = 8;
const STEP = H + GAP, BAR = 32, CLEAR_W = 72;
const TICK = 100, SETTLE = 30, MOTION = 200, GUARD = 500, AT_LEAST = 2000;
// Without phases (a mouse wheel), a scroll after a pause this long is a new gesture; so is one after a
// trackpad gesture has ended and its momentum, which comes without pauses, is over.
const GESTURE = 250;

// Memory only: what a notification says never goes to a file.
const stack = globalThis[Symbol.for("factory-toast.stack")] ??= {
  items: [], pending: new Map(), stale: [], hovered: new Set(), drawn: {},
  // `now` is the windows on screen; `spread` also pauses the time.
  now: null, seq: 0, spread: false, scroll: 0, guard: 0, over: null,
  // `moving`: cards on the way inside an old window. `held`: folded by scrolling, the mouse still there.
  moving: null, held: null, gesture: null, views: {},
  // Whether the mouse is on the stack is the stack's to know, not a window's: windows get swapped under
  // it. `away`: since when it is reported gone. `mouse`: where it last was on the stack.
  away: null, mouse: { x: 0, y: 0 },
};
// A stack made before a reload may lack these.
stack.views ??= {};
stack.mouse ??= { x: 0, y: 0 };

// Unique across restarts, as window keys must be.
const next = () => (stack.seq = Math.max(Date.now(), stack.seq + 1));
const screen = () => ({ ...window.viewport_size(), zoom: Number(settings().zoom) || 1 });
const geometry = (view) => `${view.width} ${view.height} ${view.zoom}`;
const inside = (p, r) => p.x >= r.x && p.x < r.x + r.width && p.y >= r.y && p.y < r.y + r.height;
// A box `bottom` px above the stack's lower edge, in window pixels.
const rect = (view, bottom, height, width = W, left = 0) => ({
  x: view.width - view.zoom * (EDGE + W - left), y: view.height - view.zoom * (EDGE + bottom + height),
  width: view.zoom * width, height: view.zoom * height,
});

const room = (view, bar) => Math.floor(view.height / view.zoom) - EDGE * 2 - bar;

// The cards to draw, oldest first, and how much room they take.
function arrange() {
  const { items, spread } = stack, n = items.length, view = screen();
  if (!spread) {
    const behind = Math.min(n - 1, 2);
    const cards = items.slice(-behind - 1).map((item, i, shown) => {
      const depth = shown.length - 1 - i;
      return { item, bottom: depth * GAP, left: depth * 12, width: W - depth * 24, full: depth === 0 };
    });
    return { view, cards, area: H + behind * GAP, bar: 0 };
  }
  const bar = n > 1 ? BAR : 0, all = n * STEP - GAP;
  const area = Math.max(H, Math.min(all, room(view, bar)));
  stack.scroll = Math.max(0, Math.min(stack.scroll, all - area));
  const cards = items
    .map((item, i) => ({ item, bottom: (n - 1 - i) * STEP - stack.scroll, left: 0, width: W, full: true }))
    .filter((c) => c.bottom < area && c.bottom + H > 0);
  return { view, cards, area, bar };
}

// The notification under the mouse.
function under({ view, cards, area }, mouse) {
  if (!inside(mouse, rect(view, 0, area))) return null;
  return cards.find((c) => c.full && inside(mouse, rect(view, c.bottom, H, c.width, c.left)))?.item.id ?? null;
}

const shut = (ids) => ids.forEach((id) => closeOverlay(id));

// Redraws the windows on screen; a change in one can be for the other.
function refresh() {
  for (const { id, cx } of Object.values(stack.views)) if (stack.now?.ids.includes(id)) cx.notify();
}

// Opens the windows for the list as it is. The old ones stay beneath until the new one has drawn
// (a new window's first frame is blank), then it closes them.
function show() {
  const old = stack.now, moving = stack.moving;
  if (old) stack.stale.push(...old.ids);
  stack.hovered.clear();
  stack.moving = null;
  if (!stack.items.length) {
    Object.assign(stack, { now: null, spread: false, scroll: 0, guard: 0, over: null, held: null, away: null, drawn: {} });
    return shut(stack.stale.splice(0));
  }
  const layout = arrange(), { view, area, bar } = layout, mouse = window.mouse_position(), n = next();
  stack.over = under(layout, mouse);
  // Off what is being replaced, the mouse has left. On it, only a smaller window takes it off.
  if (!old || inside(mouse, rect(view, 0, old.height))) stack.mouse = mouse;
  const open = (part, bottom, height, width, framed) => {
    const { x, y } = rect(view, bottom, height, width, W - width);
    // `keep` brings it back after a layout switch.
    return openOverlay({ mod: MOD, kind: "window", ...(framed ? {} : { frame: "none" }), key: `${MOD}-${n}-${part}`, keep: true,
      width, height, at: { x, y }, props: { stack: n, part } });
  };
  // Motion only when the window grows, or the cards have moved already: a smaller one would cut off
  // what is still moving.
  const from = !old ? {} : area >= old.area || moving ? { ...stack.drawn } : null;
  // A single one wears Herdr's own frame, so it looks as a toast does.
  const framed = stack.items.length === 1;
  stack.now = { n, area, height: area + bar, from, animate: false, framed, geometry: geometry(view), ids: [] };
  stack.now.ids.push(open("list", 0, area, W, framed));
  if (bar) stack.now.ids.push(open("clear", area, BAR, CLEAR_W, false));
}

// A lone notification takes the same room folded and spread, so its window stays.
function redraw(cx) {
  if (stack.items.length === 1) cx.notify();
  else show();
}

// Moves the cards to where they now belong inside the open windows, then opens the ones that fit.
function move(cx) {
  const moving = (stack.moving = { moved: false });
  stack.now.animate = true;
  refresh();
  // A frame first: what starts to move has to be drawn where it was.
  cx.timer.after(SETTLE, () => {
    if (stack.moving !== moving) return;
    moving.moved = true;
    refresh();
  });
  cx.timer.after(SETTLE + MOTION, () => { if (stack.moving === moving) show(); });
}

function fold() {
  Object.assign(stack, { spread: false, scroll: 0, guard: 0, held: null, away: null });
  for (const item of stack.items) item.left = Math.max(item.left, AT_LEAST);
}

function collapse(cx) {
  fold();
  if (stack.items.length === 1 && stack.now.framed && !stack.moving) cx.notify();
  else if (arrange().area <= stack.now.area) move(cx);
  else show();
}

// Back into the list; from a fold that is on its way, in the same windows if they still fit.
function unfold(cx) {
  Object.assign(stack, { spread: true, held: null, away: null });
  if (!stack.moving) return redraw(cx);
  const { area, bar } = arrange();
  if (area !== stack.now.area || area + bar !== stack.now.height) return show();
  stack.moving = null;
  refresh();
}

// Removed by x or time: the others close the gap before the window shrinks.
function drop(cx, ...ids) {
  stack.items = stack.items.filter((item) => !ids.includes(item.id));
  if (stack.items.length && arrange().area < stack.now.area) move(cx);
  else show();
}

function add(p, title, body) {
  stack.items.push({
    id: next(), title, body, level: p.level, icon: p.icon, action: p.action, copied: false,
    login: /^([a-z0-9][a-z0-9_.-]{0,31}) needs login; run hc machine login \1$/.exec(p.body ?? "")?.[1],
    left: p.timeout ?? (p.level === "error" || p.level === "warning" ? 8000 : 5000),
  });
  if (stack.spread || stack.held) {
    // The list moves under the mouse: nothing takes a click for a moment.
    stack.guard = Date.now() + GUARD;
    if (stack.scroll) stack.scroll += STEP;
  }
  show();
}

// Whether it is for the person, then into the list.
function receive(p, cx, finish) {
  const terminal = p.action?.args?.terminal, finished = /\bfinished$/.test(p.title ?? "");
  let title = p.title ?? "", body = p.body ?? "";
  const accept = () => {
    if (finished || p.level === "warning" || p.level === "error") playSound(finished ? "done" : "blocked");
    add(p, title, body);
  };
  if (!terminal) { accept(); return finish(); }
  cx.spawn(async () => {
    const ask = (command) => exec(`${home()}/.local/bin/factory`, [command, terminal], { timeout: 10000 }).then((r) => r.stdout.trim(), () => "");
    const [heard, who] = await Promise.all([finished ? ask("heard") : "", ask("who").then((text) => JSON.parse(text)).catch(() => null)]);
    // Reopened after a layout switch, two copies may have asked: one answers.
    if (p.ask && !stack.pending.delete(p.ask)) return;
    if (heard !== "agent") {
      const what = /(needs you|finished)$/.exec(title)?.[0];
      if (who && what) {
        title = `${who.name} ${what}`;
        body = terminals().find((x) => x.address === terminal)?.report?.msg || who.on;
      }
      accept();
    }
    finish();
  });
}

export default class FactoryToast extends View {
  init(_props, cx) {
    const p = props() ?? {};
    this.id = p.overlay;
    if (checking()) return;
    if (p.stack) return this.draw(p, cx);
    if (p.ask) {
      const notification = stack.pending.get(p.ask);
      if (!notification) return closeOverlay(p.overlay);
      return receive(notification, cx, () => closeOverlay(p.overlay));
    }
    if (p.action?.args?.terminal) {
      // Herdr draws this copy as an empty card while it lives, so a window with nothing in it asks instead.
      const n = next();
      stack.pending.set(n, { ...p, ask: n });
      openOverlay({ mod: MOD, kind: "window", frame: "none", key: `${MOD}-ask-${n}`, keep: true, props: { ask: n } });
      return closeOverlay(p.overlay);
    }
    receive(p, cx, () => closeOverlay(p.overlay));
  }

  // This copy is a window of the list.
  draw(p, cx) {
    const now = stack.now;
    if (now?.n !== p.stack) return closeOverlay(p.overlay);
    // Herdr reopened it after a layout switch: fold, and place it for the window as it is now.
    if (!now.ids.includes(p.overlay)) {
      now.ids = [p.overlay];
      fold();
      return show();
    }
    // Reloaded while the cards were on their way: the timers went with the old copy.
    if (stack.moving) return show();
    this.part = p.part;
    // For `refresh`: init's cx redraws whichever view is running, only a timer's stays with its own.
    delete stack.views[p.part];
    cx.timer.after(0, (cx) => { stack.views[p.part] = { id: p.overlay, cx }; });
    if (p.part !== "list") return;
    this.ticked = Date.now();
    cx.timer.after(SETTLE, (cx) => {
      if (!this.current()) return;
      shut(stack.stale.splice(0));
      this.moved = true;
      cx.notify();
    });
    cx.timer.every(TICK, (cx) => this.tick(cx));
  }

  current() {
    return Boolean(stack.now?.ids.includes(this.id));
  }

  tick(cx) {
    if (!this.current()) return;
    const now = stack.now, time = Date.now(), passed = Math.min(time - this.ticked, 1000), view = screen();
    this.ticked = time;
    if (geometry(view) !== now.geometry) return show();
    if (stack.guard && time >= stack.guard) {
      stack.guard = 0;
      stack.over = under(arrange(), window.mouse_position());
      cx.notify();
    }
    if (stack.spread) {
      // Backstop for a window that opened or shrank away from the mouse, which never reports it leaving.
      const mouse = window.mouse_position();
      const moved = mouse.x !== stack.mouse.x || mouse.y !== stack.mouse.y;
      const gone = !stack.moving && !stack.hovered.size && moved && !inside(mouse, rect(view, 0, now.height));
      // A leave whose window was swapped before its wait was over ends here.
      if (gone || (stack.away && time - stack.away >= TICK)) collapse(cx);
      return;
    }
    if (stack.held) {
      // Held while the mouse is on the folded stack, or rests where it scrolled.
      const mouse = window.mouse_position(), { on } = stack.held;
      const moved = mouse.x !== stack.held.mouse.x || mouse.y !== stack.held.mouse.y;
      if (inside(mouse, rect(view, 0, arrange().area)) || (!on && !moved)) return;
      stack.held = null;
    }
    for (const item of stack.items) item.left -= passed;
    // Whose time is up during a move goes after it.
    if (stack.moving) return;
    const due = stack.items.filter((item) => item.left <= 0);
    if (due.length) drop(cx, ...due.map((item) => item.id));
  }

  hover(hovered, cx) {
    if (!this.current()) return;
    if (hovered) {
      stack.hovered.add(this.part);
      stack.away = null;
      // Folded by scrolling, it stays so until the mouse has left.
      if (stack.spread || (stack.held?.on && stack.items.length > 1)) return;
      return unfold(cx);
    }
    stack.hovered.delete(this.part);
    if (stack.held && !inside(window.mouse_position(), rect(screen(), 0, arrange().area))) stack.held = null;
    if (stack.hovered.size) return;
    // Not at once: the mouse may be on its way to "Clear all".
    const away = (stack.away = Date.now());
    cx.timer.after(TICK, (cx) => { if (this.current() && stack.spread && stack.away === away) collapse(cx); });
  }

  wheel(e, cx) {
    cx.stop_propagation();
    if (!this.current()) return;
    const time = Date.now();
    const last = stack.gesture, phase = e.touch_phase;
    // While the fingers are down (`open`), a rest doesn't end the gesture. Only a wheel reports lines.
    if (phase === "started" || !last || ((!last.open || e.delta_lines) && time - last.at > GESTURE)) {
      stack.gesture = { does: null, open: false };
    }
    const gesture = stack.gesture, dy = e.delta.y, n = stack.items.length;
    gesture.at = time;
    if (phase === "started") gesture.open = true;
    else if (phase === "ended" || phase === "cancelled") gesture.open = false;
    if (n < 2 || !dy || Math.abs(dy) < Math.abs(e.delta.x)) return;
    const view = screen();
    // What a gesture does is settled where it starts.
    if (!gesture.does) {
      if (!stack.spread) gesture.does = dy < 0 ? "spread" : "nothing";
      else if (n * STEP - GAP > room(view, BAR)) gesture.does = "scroll";
      else gesture.does = dy > 0 ? "fold" : "nothing";
    }
    if (gesture.does === "scroll") {
      if (!stack.spread) return;
      const before = stack.scroll;
      stack.scroll += dy / view.zoom;
      const layout = arrange();
      if (stack.scroll === before) return;
      Object.assign(stack.now, { from: null, animate: false });
      stack.over = under(layout, e.position);
      return refresh();
    }
    const does = gesture.does;
    gesture.does = "nothing";
    if (does === "spread") return unfold(cx);
    if (does !== "fold") return;
    collapse(cx);
    const mouse = window.mouse_position();
    stack.held = { mouse, on: inside(mouse, rect(view, 0, arrange().area)) };
  }

  open(item) {
    if (stack.moving || Date.now() < stack.guard) return;
    const terminal = item.action?.args?.terminal;
    if (terminal && terminal === shared("factory.status")?.jiyu?.terminal) run("factory-status.home/chat/jiyu");
    else if (item.action?.name) run(item.action.name, item.action.args ?? {});
    // Not `drop`: what was opened may switch layouts, and the timers of a move would go with this one.
    stack.items = stack.items.filter((x) => x.id !== item.id);
    show();
  }

  render() {
    // Only a window of the list draws.
    if (!this.part || !stack.items.length) return div();
    const t = theme();
    const root = div()
      .id(`toast-${this.part}`)
      .size_full()
      // A press that reaches the window drags it.
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_hover((hovered, cx) => this.hover(hovered, cx))
      .on_scroll_wheel((e, cx) => this.wheel(e, cx));
    if (this.part === "clear") {
      return root.child(h_flex()
        .id("toast-clear-all").w_full().h(24).items_center().justify_center().rounded(6)
        .bg(t.popover).border(1).border_color(t.border).text_size(12).text_color(t.foreground)
        .cursor_pointer().hover((s) => s.bg(t.hover))
        .opacity(stack.spread && stack.items.length > 1 ? 1 : 0).transition("opacity", MOTION)
        .on_click(() => { if (stack.moving) return; stack.items = []; show(); })
        .child("Clear all"));
    }
    const { area, framed, from, animate } = stack.now;
    const picture = this.picture(), drawn = {};
    this.shown = Object.fromEntries(picture.map((card) => [card.item.id, card]));
    const children = picture.map(({ item, bottom, left, width, full, content, opacity = 1 }) => {
      if (opacity) drawn[item.id] = { item, bottom, left, width, full };
      const el = this.card(t, item, content, framed)
        .absolute().left(left).top(area - H - bottom).opacity(opacity);
      if (framed) el.w_full().h_full();
      else el.w(width).h(H).rounded(8).border(1).border_color(t.border).shadow_lg();
      if (from || animate) for (const property of ["top", "left", "width", "opacity"]) el.transition(property, MOTION);
      return el;
    });
    stack.drawn = drawn;
    return root.relative().children(children);
  }

  // The cards as this frame shows them, oldest first.
  picture() {
    const { cards } = arrange(), { moving } = stack, { from } = stack.now;
    if (!moving) {
      return cards.map((card) => {
        const was = from?.[card.item.id];
        // A new window first draws what the old one showed, so there is something to move from.
        const at = from && !this.moved ? was ?? { ...card, opacity: 0 } : card;
        return { ...at, item: card.item, full: card.full, content: card.full || Boolean(was?.full) };
      });
    }
    // What was on screen when this move began, part of the way through one that it replaces included.
    const start = (moving.start ??= this.shown ?? {}), stays = new Set(cards.map((card) => card.item.id));
    const next = cards.map((card) => ({ ...card, content: card.full || Boolean(start[card.item.id]?.full) }));
    // First as it was, with what comes in still clear; then as it will be, with what goes fading where it is.
    const [shown, faded] = moving.moved
      ? [next, Object.values(start).filter((card) => !stays.has(card.item.id))]
      : [Object.values(start), next.filter((card) => !start[card.item.id])];
    return [...shown, ...faded.map((card) => ({ ...card, opacity: 0 }))].sort((a, b) => a.item.id - b.item.id);
  }

  card(t, item, content, framed) {
    const { id, login } = item;
    const command = login ? `hc machine login ${login}` : null;
    const text = (value) => div().truncate().child(typeof value === "string" ? value.split("\n", 1)[0] : value);
    const el = h_flex()
      .id(`toast-card-${id}`)
      .px(18)
      .gap(12)
      .items_center()
      .bg(t.popover)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .on_click(() => this.open(item))
      .on_hover((hovered, cx) => {
        if (!this.current()) return;
        if (hovered) stack.over = id;
        else if (stack.over === id) stack.over = null;
        cx.notify();
      });
    if (!content) return el;
    return el
      .child(item.icon ? image(item.icon).w(18).h(18).flex_none() : div().size(8).rounded(4).flex_none().bg(t[DOT[item.level] ?? "accent"]))
      .child(
        v_flex()
          .flex_1()
          .overflow_hidden()
          .child(text(login ? `${login} needs a login: run` : item.title).font_semibold().text_size(13).text_color(t.foreground))
          .when(!login && Boolean(item.body), (el) => el.child(text(item.body).text_size(12).text_color(t.muted)))
          .when(Boolean(login), (el) => el.child(h_flex().gap(8).items_center()
            .child(div().flex_1().min_w(0).truncate().tooltip(command).text_size(12).text_color(t.muted).child(command))
            .child(div().id(`toast-login-copy-${id}`).flex_none().px(6).py(3).rounded(4).bg(t.raised)
              .text_size(12).text_color(t.foreground).cursor_pointer().hover(s => s.bg(t.hover))
              .on_click((_e, cx) => { cx.stop_propagation(); if (stack.moving) return; cx.write_to_clipboard(command); item.copied = true; cx.notify(); })
              .child(item.copied ? "Copied" : "Copy")))),
      )
      .when(stack.spread && !stack.moving && stack.over === id && Date.now() >= stack.guard, (el) => el.child(
        h_flex().id(`toast-dismiss-${id}`).absolute().top(6).right(6).size(20).items_center().justify_center().rounded(10)
          .bg(t.raised).border(1).border_color(t.border).text_color(t.muted).cursor_pointer()
          .hover((s) => s.text_color(t.foreground))
          .accessibility_label("Dismiss").tooltip("Dismiss")
          .on_click((_e, cx) => { cx.stop_propagation(); if (!stack.moving && Date.now() >= stack.guard) drop(cx, id); })
          .child(svg("mods/pane/close.svg").size(12))));
  }
}
