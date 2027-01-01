import { reads } from "./kit.mjs";
const W = () => globalThis.W;
// A test that sets W.counts sees how often each list is read.
const count = (name) => { const { counts } = W(); if (counts) counts[name] = (counts[name] ?? 0) + 1; };
export const appHome = () => "/scratch/app";
export const home = () => "/scratch/home";
export const checking = () => false;
export const window = () => ({ active: true, platform: "macos" });
export const theme = () => new Proxy({}, { get: (_t, k) => k });
export const layoutOptions = () => ({});
export const shared = (key) => (W().shared.has(key) ? JSON.parse(W().shared.get(key)) : undefined);
export const setShared = (key, value) => { reads("setShared"); if (value === undefined) throw new Error("undefined shared value"); W().shared.set(key, JSON.stringify(value)); W().draw(); return null; };
export const run = (name, args) => { reads("run"); if (!W().during(name, args)) W().pending.push([name, args]); return null; };
export const panes = () => { count("panes"); return W().panes(); };
export const focused = () => W().focused();
export const spaces = () => { count("spaces"); return W().spaces(); };
export const terminals = () => { count("terminals"); return W().terminals.map((t) => ({ ...t })); };
export const readTextFile = async (path) => (W().readFile ? W().readFile(path) : W().files.get(path) ?? null);
export const writeTextFile = async (path, text) => { reads("writeTextFile"); W().files.set(path, text); };
export const exec = (cmd, args, options) => { reads("exec"); return W().exec(cmd, args, options); };
export const hc = async () => ({ code: 0, stdout: "{}", stderr: "" });
export const openOverlay = () => { reads("openOverlay"); };
export const notify = (n) => { reads("notify"); W().notes.push(n); };
export const watchFolder = () => new Promise((resolve) => W().watchers.push(resolve));
export const nextCommand = () => new Promise((resolve) => { W().listener = resolve; });

export const layout = () => { count("layout"); return structuredClone(W().layout); };
export const machines = () => [];
export const props = () => W().part ?? {};
export const agents = () => { count("agents"); return W().terminals.filter(t => t.state === "live").flatMap(t => {
  const p = W().panes().find(p => p.terminal === t.address);
  return p ? [{...t, tab:p.tab}] : [];
}); };
export const setAgentOrder = () => { reads("setAgentOrder"); };
export const updates = () => ({});
export const settings = () => ({});
export const closeOverlay = () => { reads("closeOverlay"); };
export const setBadge = (text) => { reads("setBadge"); W().badge = text; };

export const keys = () => [];
