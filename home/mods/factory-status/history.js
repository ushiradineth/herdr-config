// What was on show, so that closing a tab goes back to it: Herdr itself shows the neighbouring tab.
// An entry is { tab, pane, zoomed, shown, shows }; a history holds one per tab, the newest last.
import { focused, layout, panes, run, spaces } from "herdr";
import { find } from "./where.js";

const spaceOf = (tab) => spaces().find((s) => s.tabs.some((x) => x.id === tab));
const mainStack = () => find(layout(), "main-stack")?.active;
export const shownTab = () => spaces().find((s) => s.active)?.tabs.find((x) => x.active)?.id;

/** The entries whose tab is still there, without `closing`. */
export function stillThere(history, closing) {
  const tabs = new Set(spaces().flatMap((s) => s.tabs.map((x) => x.id)));
  return history.filter((e) => e.tab !== closing && tabs.has(e.tab));
}

/** The history with what is on show now as its newest entry. */
export function noted(history) {
  const tab = shownTab();
  if (!tab) return history;
  const mine = panes().filter((p) => p.tab === tab), f = focused();
  const entry = { tab, pane: mine.find((p) => p.focused)?.pane, zoomed: mine.find((p) => p.zoomed)?.pane,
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
