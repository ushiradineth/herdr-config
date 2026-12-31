// What was on show, so that closing a tab goes back to it: Herdr itself shows the neighbouring tab.
// An entry is { tab, row, pane, zoomed, shown, shows }, `row` being the tabs of its space; a history holds
// one per tab, the newest last.
import { focused, layout, panes, run, spaces } from "herdr";
import { find } from "./where.js";

const spaceOf = (tab) => spaces().find((s) => s.tabs.some((x) => x.id === tab));
const mainStack = () => find(layout(), "main-stack")?.active;
const openTabs = () => new Set(spaces().flatMap((s) => s.tabs.map((x) => x.id)));
export const shownTab = () => spaces().find((s) => s.active)?.tabs.find((x) => x.active)?.id;

/** The entries whose tab is still there, without `closing`. */
export function stillThere(history, closing) {
  const open = openTabs();
  return history.filter((e) => e.tab !== closing && open.has(e.tab));
}

// Herdr shows a tab beside a closed one, so anything else on show is the person's choice. Two clicks
// can't be told from Herdr: one on that neighbor, and any once the whole space went.
export function chosen({ tab, row, shows }) {
  if (mainStack() !== shows) return true;
  const open = openTabs(), at = row.findIndex((x) => x.id === tab);
  const sides = [row.slice(0, at).reverse(), row.slice(at + 1)].map((side) => side.filter((x) => open.has(x.id)));
  // The nearest on each side, and the nearest not put away.
  const beside = sides.flatMap((side) => [side[0], side.find((x) => !x.settled)]).filter(Boolean);
  return beside.length > 0 && !beside.some((x) => x.id === shownTab());
}

/** What a close left on show, to tell later whether the person went elsewhere. */
export const leftAt = () => ({ tab: shownTab(), shows: mainStack() });
export const elsewhere = ({ tab, shows }) => Boolean(shownTab() && shownTab() !== tab) || (mainStack() !== shows && mainStack() !== "work");

/** The history with what is on show now as its newest entry. */
export function noted(history) {
  const tab = shownTab();
  if (!tab) return history;
  const mine = panes().filter((p) => p.tab === tab), f = focused();
  const entry = { tab, row: spaces().find((s) => s.active).tabs, pane: mine.find((p) => p.focused)?.pane, zoomed: mine.find((p) => p.zoomed)?.pane,
    shown: f?.tab === tab ? f.shown : null, shows: mainStack() };
  return [...stillThere(history, tab), entry].slice(-20);
}

/** Puts an entry back on show. */
export function restore({ tab, pane, zoomed, shown, shows }) {
  const space = spaceOf(tab);
  if (!space.active) run("space.select", { id: space.id });
  run("tab.select", { id: tab });
  const mine = panes().filter((p) => p.tab === tab), has = (id) => mine.some((p) => p.pane === id);
  let zoom = mine.find((p) => p.zoomed)?.pane;
  if (mine.length > 1 && has(pane)) {
    run("pane.focus", { pane });
    // Focusing a pane puts its own terminal back, and takes the tab's zoom along.
    if (shown) run("terminal.show", { pane, terminal: shown });
    if (zoom) zoom = pane;
  }
  const want = mine.length > 1 && has(zoomed) ? zoomed : undefined;
  if (want !== zoom) run("pane.zoom", { pane: want ?? zoom });
  if (shows && shows !== mainStack()) run("layout.select", { stack: "main-stack", child: shows });
}
