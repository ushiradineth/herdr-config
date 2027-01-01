// Which agent the side panels show, and where it works. The same file in every factory mod that needs it
// (tests/where.test.mjs keeps the copies equal): a mod can't import another mod's files.
//
// showAgent() puts a sub-agent in its manager's pane for now (focused().shown). One can also open as a peek
// (a terminal link), and a click on the panel closes that. The bar with the
// Files and Changes buttons calls track(), which keeps the last one opened in VIEW, so the panels stay with
// it until another is opened, the tab changes, or it is dismissed.
import { checking, focused, layout, panes, run, spaces, terminals, shared, setShared } from 'herdr'

const VIEW = 'factory.view' // { tab, terminal, name, cwd }
const FRONT = 'factory.view.front'
const machineOf = (address) => (address?.includes('/') ? address.split('/')[0] : null)
const nameOf = (t) => t?.name || t?.program?.name || t?.address
// Each read of a list copies it whole, so a caller that reads them often passes them in: `all` is terminals(),
// `read` any of { layout, panes, spaces, terminals }.
const activeTab = (all) => focused()?.tab ?? (all ?? spaces()).find((s) => s.active)?.tabs.find((x) => x.active)?.id ?? null

export const managersOf = (project) => [{ id: 'manager', ...project.manager, title: project.manager?.title ?? 'Manager', question: project.question }, ...(project.managers ?? [])]

/** Local managers, including before the factory status has finished loading. */
export function managerOf(address, all = terminals()) {
  const t = all.find((t) => t.address === address && t.state === 'live')
  if (!t || machineOf(address)) return null
  const known = shared('factory.status')?.managers?.[address]
  if (known) return known
  const argv = t.argv ?? [], at = argv.findIndex((x) => x.endsWith('/.local/bin/factory'))
  if (at < 0 || argv[at + 1] !== 'manager' || !argv[at + 2]) return null
  const project = argv[at + 2], id = argv[at + 3] ?? 'manager'
  return { project, id, chat: `${project}/${id}`, name: `${project[0].toUpperCase()}${project.slice(1)}'s ${id === 'manager' ? 'Manager' : id}` }
}

export function terminalChat(address) {
  if (!address || machineOf(address)) return null
  const argv = terminals().find((t) => t.address === address && t.state === 'live')?.argv ?? []
  const at = argv.findIndex((x) => x.endsWith('/.local/bin/factory'))
  if (address === shared('factory.status')?.jiyu?.terminal || (at >= 0 && argv[at + 1] === 'jiyu' && argv[at + 2] === 'run')) return { chat: 'jiyu', name: 'Jiyu' }
  return managerOf(address)
}

/** The page resolves its manager from today's status, never a captured terminal address. */
export function projectManager(id = shared('factory.project')?.chat) {
  const status = shared('factory.status')
  if (!id) return null
  const known = status?.chats?.[id] ?? Object.entries(status?.managers ?? {}).map(([terminal, m]) => ({ ...m, terminal })).find((m) => m.chat === id)
  if (id !== 'jiyu' && !known) return null
  const terminal = id === 'jiyu' ? status?.jiyu?.terminal : known.terminal
  const live = terminals().find((t) => t.address === terminal && t.state === 'live') ?? null
  return { id, name: known?.name ?? 'Jiyu', terminal: live?.address ?? null, live,
    space: known?.space ?? status?.jiyu?.space,
    project: known ? { project: known.project, logo: known.logo, manager: { space: known.space } } : null,
    manager: known ? { terminal } : null }
}

/** The conversation actually in front, rather than Home's last remembered one. */
export function chatInFront(read = {}) {
  const tree = read.layout ?? layout()
  if (centerShows(tree) === 'project') return find(tree, 'project-mode')?.active === 'project-chat' ? shared('factory.project')?.chat ?? null : null
  const view = shared('factory.home.view'), all = read.panes ?? panes(), pane = all.find((p) => p.pane === view?.pane)
  return centerShows(tree) === 'work' && pane?.tab === activeTab(read.spaces) && (pane.zoomed || all.filter((p) => p.tab === pane.tab).length === 1) ? view.id ?? null : null
}

/** Only an agent's own terminal in the work area gets the chat switch. */
export function terminalInFront() {
  const f = focused()
  if (centerShows() !== 'work' || !f?.pane || f.shown || chatInFront()) return null
  const mine = panes().filter((p) => p.tab === activeTab()), zoomed = mine.find((p) => p.zoomed)
  const kept = shared(VIEW)
  const visible = mine.filter((p) => (!zoomed || p.zoomed) && !(kept?.tab === p.tab && kept.shown === p.pane))
  const candidates = [...visible.filter((p) => p.pane === f.pane), ...visible.filter((p) => p.pane !== f.pane)]
  for (const pane of candidates) {
    const chat = terminalChat(pane.terminal)
    if (chat) return { ...chat, terminal: pane.terminal }
  }
  return null
}

export function here(read = {}) {
  const space = (read.spaces ?? spaces()).find((s) => s.active)
  const f = focused()
  const tab = activeTab(read.spaces)
  const all = read.terminals ?? terminals()
  const live = (address) => all.find((t) => t.address === address && t.state === 'live')
  const peeked = f && f.pane === null ? f.terminal : null
  const kept = shared(VIEW)?.tab === tab ? shared(VIEW) : null
  const sub = live(peeked ?? f?.shown ?? kept?.terminal)
  if (sub?.cwd) return { terminal: sub.address, name: nameOf(sub), parent: sub.parent ?? null, kept: !peeked, tab, on: machineOf(sub.address), cwd: sub.cwd }
  // A task whose agent is gone still has its folder.
  if (kept?.cwd) return { terminal: null, name: kept.name, parent: kept.parent ?? kept.name, kept: true, tab, on: machineOf(kept.terminal), cwd: kept.cwd }
  const pane = f?.pane ? (read.panes ?? panes()).find((p) => p.pane === f.pane) : null
  const own = live(f?.terminal)
  return { terminal: own?.address ?? null, name: own ? nameOf(own) : null, parent: null, kept: false, tab, on: space?.machine ?? null, cwd: pane?.cwd || f?.cwd || space?.folder || null }
}

/** Keeps panel ownership with the last opened item in this tab. */
function remember(entry, home = homePane()?.pane) {
  setShared(VIEW, entry && { ...entry, ...(home ? { home } : {}) })
}

function homePane() {
  const mine = panes().filter((p) => p.tab === activeTab()), pane = mine.find((p) => p.mod === 'factory-home')
  return pane?.zoomed || mine.length === 1 ? pane : null
}

function frontOf(pane, id = shared('factory.home.view')?.id ?? null) {
  return pane ? { pane: pane.pane, tab: pane.tab, id, session: shared('factory.home.session') } : null
}

function noteFront(front) {
  if (JSON.stringify(front) !== JSON.stringify(shared(FRONT))) setShared(FRONT, front)
}

/** Opening a chat seeds its folder once; later view/terminal/peek actions can replace it. */
export function chatFolder(id, tab) {
  const known = Object.entries(shared('factory.status')?.managers ?? {}).find(([, m]) => m.chat === id)
  const terminal = terminals().find((t) => t.state === 'live' && managerOf(t.address)?.chat === id)
  const manager = terminal ? managerOf(terminal.address) : known?.[1]
  const pane = panes().find((p) => p.tab === tab && p.mod === 'factory-home')
  noteFront(frontOf(pane, id))
  remember(manager ? { tab, terminal: terminal?.address ?? known[0], name: manager.name, cwd: terminal?.cwd ?? manager.cwd } : null, pane?.pane)
}

/** Keeps the sub-agent being peeked at, as on main. */
export function track() {
  const f = focused()
  if (!f || checking()) return
  let kept = shared(VIEW)
  if ((kept?.home && kept.home !== homePane()?.pane) || (kept?.shown === f.pane && !f.shown)) {
    remember(null)
    kept = null
  }
  const front = frontOf(homePane())
  if (JSON.stringify(front) !== JSON.stringify(shared(FRONT))) {
    if (front) chatFolder(front.id, front.tab)
    else noteFront(null)
    kept = shared(VIEW)
  }
  const sub = f.pane === null && terminals().find((x) => x.address === f.terminal && x.parent)
  if (sub) {
    if (kept?.terminal !== sub.address || kept.tab !== f.tab) remember({ tab: f.tab, terminal: sub.address, name: nameOf(sub), parent: sub.parent, cwd: sub.cwd })
  } else if (kept && f.tab && kept.tab !== f.tab) remember(null)
}

/** Shows a workspace in the Files or Changes panel. */
export function view({ terminal = null, parent = null, name, cwd }, child = 'changes') {
  track()
  remember({ tab: activeTab(), terminal, parent, name, cwd })
  run('layout.select', { stack: 'panel-body', child })
  run('layout.show', { id: 'panel' })
}

/** Back to the focused terminal, and to the pane's own one when a sub-agent took its place. */
export function leave() {
  remember(null)
  const f = focused()
  if (f?.shown && f.pane) run('terminal.show', { pane: f.pane })
}

/** Shows an agent in the center: a sub-agent takes the place of the agent that started it. */
export function showAgent(address, { terminal = false } = {}) {
  const chat = terminalChat(address)
  if (chat?.project) return run(`factory-status.${terminal ? 'code' : 'project'}/${chat.chat}`)
  if (chat && terminal) return run(`factory-status.code/${chat.chat}`)
  if (chat) return run(`factory-status.home/chat/${chat.chat}`)
  const all = terminals()
  let top = address
  const seen = new Set()
  while (top && !seen.has(top) && !panes().some((p) => p.terminal === top)) {
    seen.add(top)
    top = all.find((x) => x.address === top)?.parent
  }
  const pane = panes().find((p) => p.terminal === top)
  if (!pane) return run('terminal.peek', { terminal: address })
  const space = spaces().find((s) => s.tabs.some((x) => x.id === pane.tab))
  if (space && !space.active) run('space.select', { id: space.id })
  run('tab.select', { id: pane.tab })
  run('pane.focus', { pane: pane.pane })
  const sub = all.find((t) => t.address === address)
  remember(top === address ? null : { tab: pane.tab, terminal: address, name: nameOf(sub), parent: sub?.parent ?? top, cwd: sub?.cwd, shown: pane.pane }, null)
  run('terminal.show', top === address ? { pane: pane.pane } : { terminal: address, pane: pane.pane })
  if (find(layout(), 'main-stack') && centerShows() !== 'work') showWork()
}

// ---- the center: files and diffs open as tabs beside the session's terminal (layout herdr-factory)

const DOCS = 'factory.docs' // Herdr tab → { active, list: [doc] }
export const find = (node, id) => (node?.id === id ? node : (node?.children ?? []).reduce((hit, c) => hit ?? find(c, id), null))
/** Whether the shown layout has a center to open documents in. */
export const hasCenter = () => Boolean(find(layout(), 'viewer'))
/** What the center shows: work (the terminal), viewer or factory. */
export const centerShows = (tree = layout()) => find(tree, 'main-stack')?.active ?? null
export const docs = () => shared(DOCS)?.[activeTab()] ?? { active: null, list: [] }
export const activeDoc = () => (centerShows() === 'viewer' ? docs().list.find((d) => d.id === docs().active) ?? null : null)

function setDocs(next) {
  const ids = new Set(spaces().flatMap((s) => s.tabs.map((x) => x.id)))
  const all = Object.fromEntries(Object.entries(shared(DOCS) ?? {}).filter(([id]) => ids.has(id)))
  setShared(DOCS, { ...all, [activeTab()]: next })
}

/** Opens a document. One click reuses the preview tab; `pin` keeps the tab. */
export function openDoc(doc, pin = false) {
  const { list } = docs()
  const at = list.findIndex((d) => d.id === doc.id)
  const preview = list.findIndex((d) => !d.pinned)
  const next = { ...doc, pinned: pin || Boolean(list[at]?.pinned) }
  setDocs({ active: doc.id, list: at >= 0 ? list.map((d, i) => (i === at ? next : d)) : preview >= 0 ? list.map((d, i) => (i === preview ? next : d)) : [...list, next] })
  rememberCenter()
  run('layout.select', { stack: 'main-stack', child: 'viewer' })
}
export function rememberCenter() {
  const child = centerShows()
  if (child === 'work' || child === 'project') setShared('factory.center', { tab: activeTab(), child })
}
export const showWork = () => run('layout.select', { stack: 'main-stack', child: 'work' })
export function showTerminal() {
  const back = shared('factory.center')
  const child = ['viewer', 'factory'].includes(centerShows()) && back?.tab === activeTab() ? back.child : 'work'
  const manager = child === 'project' && shared('factory.project')?.mode === 'project-terminal' ? projectManager() : null
  if (manager?.live && !manager.live.status) return showWork()
  if (manager?.terminal) run('agent.focus', { terminal: manager.terminal })
  run('layout.select', { stack: 'main-stack', child })
  if (manager?.terminal) run('pane.focus', { terminal: manager.terminal })
}
export function showDoc(id) {
  setDocs({ ...docs(), active: id })
  rememberCenter()
  run('layout.select', { stack: 'main-stack', child: 'viewer' })
}
export const pinDoc = (id) => setDocs({ ...docs(), list: docs().list.map((d) => (d.id === id ? { ...d, pinned: true } : d)) })
export function closeDoc(id = docs().active) {
  const { active, list } = docs()
  const i = list.findIndex((d) => d.id === id)
  if (i < 0) return
  const rest = list.filter((d) => d.id !== id)
  setDocs({ active: active === id ? (rest[i] ?? rest[i - 1])?.id ?? null : active, list: rest })
  if (!rest.length && centerShows() === 'viewer') showTerminal()
}
