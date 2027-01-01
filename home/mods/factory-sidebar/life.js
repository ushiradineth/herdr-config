// Life: a private Claude session with its own launcher. This finds its terminal or starts one, and
// never types into it.
//
// tab.new would run the command inside a login shell, so hc runs it as the terminal's own process
// and Herdr gives a tab to the terminal that carries these labels.

import { hc, home, openOverlay, panes, run, shared, spaces, terminals } from "herdr";

export const lifeCommand = () => `/etc/profiles/per-user/${home().split("/").pop()}/bin/life`;
const lifeFolder = () => `${home()}/.local/state/life/start`;

// Claude's own words when --continue has nothing to continue.
const NOTHING_TO_CONTINUE = "No conversation found to continue";
// The launcher's refusals that name the command which settles them.
const REMEDIES = { "Life has no configuration; use life setup.": "setup", "Life is not signed in; use life login.": "login" };

// Shared by every copy of the mod: one start at a time.
let opening = false;
// Ended terminals Herdr's list may still call live.
const ended = new Set();
// The command the open refusal dialog offers.
let offered = null;

// Started as `life` itself, or a program standing in Life's folder (`exec life` in a shell). A shell
// there is not Life: it is what a restart leaves behind.
export function lifeTerminals(read = {}) {
  const folders = new Map((read.panes ?? panes()).map((p) => [p.terminal, p.cwd]));
  return (read.terminals ?? terminals()).filter((x) => x.state === "live" && !x.address.includes("/") && !ended.has(x.address) && !x.program?.shell
    && (x.argv?.[0] === lifeCommand() || (folders.get(x.address) ?? x.foreground?.cwd) === lifeFolder()));
}

export function isLifeChat(terminal) {
  const argv = terminal.argv?.[0] === lifeCommand() ? terminal.argv : terminal.foreground?.argv;
  if (!argv?.length) return false;
  const program = argv[0].split("/").pop();
  if (program === "life") return argv.length === 1 || argv.length === 2 && argv[1] === "--continue";
  return program === "claude" && !argv.slice(1).some((arg) => ["auth", "login", "setup", "check"].includes(arg));
}

const newId = (prefix) => prefix + Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join("");

async function terminal(address) {
  const r = await hc(["get", address, "--json"]);
  return r.code === 0 ? JSON.parse(r.stdout) : null;
}

// Starts `life` in a tab of Jiyu's space, or of its own, then opens the requested view.
async function start(cx, show, args) {
  const jiyu = shared("factory.status")?.jiyu?.space;
  const own = !spaces().some((s) => s.id === jiyu);
  const r = await hc(["run", "--bg", "--json", "--no-parent", "--cwd", home(),
    "--label", `herdr.space=${own ? newId("sp") : jiyu}`, "--label", `herdr.tab=${newId("tb")}`,
    "--", lifeCommand(), ...args]);
  if (r.code !== 0) throw new Error(r.stderr.trim());
  const { address } = JSON.parse(r.stdout);
  const pane = () => panes().find((p) => p.terminal === address);
  // Herdr gives it a tab a moment after the core starts it; a refusal can come first.
  for (let i = 1; i <= 50 && !pane(); i++) {
    await cx.sleep(100);
    if (i % 5 === 0 && (await terminal(address))?.state !== "live") return address;
  }
  const tab = pane()?.tab;
  if (tab) {
    run("tab.rename", { id: tab, name: "Life" });
    if (own) run("space.rename", { id: spaces().find((s) => s.tabs.some((x) => x.id === tab)).id, name: "Life" });
  }
  show(address, args.length === 0 || args[0] === "--continue");
  return address;
}

// The terminal's record once its program is over, null if it was removed.
async function over(cx, address) {
  for (;;) {
    if (!terminals().some((x) => x.address === address && x.state === "live")) {
      const found = await terminal(address);
      if (found?.state !== "live") return found;
    }
    await cx.sleep(500);
  }
}

// The launcher's sentence stays readable after its tab has closed.
function refused(said) {
  const step = Object.entries(REMEDIES).find(([sentence]) => said.endsWith(sentence))?.[1] ?? null;
  offered = step;
  openOverlay({ mod: "confirm", kind: "dialog", width: 380, height: 170, props: {
    title: step ? `Run life ${step}?` : "Life", detail: step ? `Life needs ${step}.` : "Life couldn’t start.",
    command: { name: `factory-sidebar.life-${step ?? "seen"}` },
  } });
}

/** Goes to Life, starting it when absent. `show` selects its chat or its setup/login terminal. */
export async function openLife(cx, show, args = ["--continue"]) {
  if (opening) return;
  const running = lifeTerminals()[0];
  if (running) return show(running.address, isLifeChat(running));
  opening = true;
  try {
    let address;
    try {
      address = await start(cx, show, args);
    } finally {
      opening = false;
    }
    const end = await over(cx, address);
    // Closed by the person, or quit: nothing to say.
    if (end?.reason !== "exited" || !end.exit_code) return;
    ended.add(address);
    // Once Claude has reported status, an exit belongs to the session, not the launcher.
    if (end.reported && (args.length === 0 || args[0] === "--continue")) return;
    const said = (await hc(["read", address])).stdout.trim().split("\n").pop();
    const fresh = args[0] === "--continue" && said.includes(NOTHING_TO_CONTINUE);
    await hc(["rm", address]);
    if (fresh) return openLife(cx, show, []);
    refused(said);
  } catch (e) {
    refused(String(e?.message ?? e));
  }
}

/** The refusal dialog's Confirm, which reaches the mod as a command. */
export function confirmed(cx, show, command) {
  const step = offered;
  offered = null;
  if (step && command === `life-${step}`) openLife(cx, show, [step]);
}
