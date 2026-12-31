import { randomUUID } from "crypto";
import { TextareaState } from "gpui-base";
import { exec, home, panes, terminals, writeTextFile } from "herdr";

const outbox = () => `${home()}/.local/state/life/outbox`;
const lifeCommand = () => `/etc/profiles/per-user/${home().split("/").pop()}/bin/life`;
export const PREPARE = 'umask 077; [ ! -L "$1" ] || exit 1; mkdir -p "$1" && chmod 700 "$1" && find "$1" -type f -mmin +1 -delete';
export const DELIVER = 'trap \'rm -f "$1"\' EXIT; trap \'exit 1\' HUP INT TERM; unset HC_TERMINAL_ID; chmod 600 "$1" && hc connect < "$1"';

export function lifeTerminals() {
  const folder = `${home()}/.local/state/life/start`, command = lifeCommand();
  return terminals().filter((x) => x.state === "live" && !x.address.includes("/") && !x.program?.shell
    && (x.argv?.[0] === command || (panes().find((p) => p.terminal === x.address)?.cwd ?? x.foreground?.cwd) === folder));
}

export function isLifeChat(terminal) {
  const argv = terminal.argv?.[0] === lifeCommand() ? terminal.argv : terminal.foreground?.argv;
  if (!argv?.length) return false;
  const program = argv[0].split("/").pop();
  if (program === "life") return argv.length === 1 || argv.length === 2 && argv[1] === "--continue";
  return program === "claude" && !argv.slice(1).some((arg) => ["auth", "login", "setup", "check"].includes(arg));
}

export async function deliver(terminal, text) {
  const file = `${outbox()}/${randomUUID()}.jsonl`;
  const chat = () => lifeTerminals().some((x) => x.address === terminal && isLifeChat(x));
  try {
    if (!chat()) return false;
    if ((await exec("/bin/sh", ["-c", PREPARE, "sh", outbox()])).code !== 0) return false;
    await writeTextFile(file, JSON.stringify({ jsonrpc: "2.0", id: 1, method: "terminal.send", params: { terminal, text } }) + "\n", null);
    if (!chat()) return false;
    const r = await exec("/bin/sh", ["-c", DELIVER, "sh", file], { timeout: 120000 });
    if (r.code !== 0) return false;
    for (const line of r.stdout.split("\n")) {
      let answer;
      try { answer = JSON.parse(line); } catch { continue; }
      if (answer.id === 1 && answer.jsonrpc === "2.0") return !answer.error && Number.isSafeInteger(answer.result?.turn);
    }
    return false;
  } catch { return false; }
  finally { await exec("/bin/rm", ["-f", file]).catch(() => {}); }
}

// Only the bounded tail crosses into the view; unchanged logs return metadata alone.
export const READ = `import json, sys
from pathlib import Path
folder = Path(sys.argv[1])
files = []
if folder.is_dir():
    for p in folder.glob('*.jsonl'):
        if not p.is_symlink() and p.is_file():
            s = p.stat()
            files.append((s.st_mtime_ns, p.name, p, s))
if not files:
    print(json.dumps({'stamp': ''}))
else:
    _, name, p, s = max(files)
    stamp = str((name, s.st_ino, s.st_size, s.st_mtime_ns))
    print(json.dumps({'stamp': stamp}))
    if stamp != sys.argv[2]:
        with p.open('rb') as f:
            start = max(0, s.st_size - 3 * 1024 * 1024)
            f.seek(start)
            raw = f.read(3 * 1024 * 1024)
        if start:
            raw = raw.partition(b'\\n')[2]
        sys.stdout.flush()
        sys.stdout.buffer.write(raw)
`;

const personText = (text) => text.replace(/^[\t ]*(?:<pasted_content id="[^"\r\n]+">|<\/pasted_content(?: id="[^"\r\n]+")?>)[\t ]*(?:\r?\n|$)/gm, "").trim();
const matchingText = (text) => personText(text).split("\n").map((line) => line.trimEnd()).join("\n");

export function messages(raw) {
  const all = [], byId = new Map();
  for (const line of raw.split("\n").slice(0, -1)) {
    let m;
    try { m = JSON.parse(line); } catch { continue; }
    if (!m || m.isMeta || m.isSidechain || m.isCompactSummary) continue;
    const queued = m.type === "attachment" && m.attachment?.type === "queued_command" && m.attachment.commandMode === "prompt";
    if (!["user", "assistant"].includes(m.type) && !queued) continue;
    if (queued && m.attachment.isMeta) continue;
    const person = m.type === "user" || queued, content = queued ? m.attachment.prompt : m.message?.content;
    if (Array.isArray(content) && content.some((p) => p?.type === "tool_result" || p?.type === "tool_use")) continue;
    let text = typeof content === "string" && person ? content
      : Array.isArray(content) ? content.filter((p) => p?.type === "text" && typeof p.text === "string").map((p) => p.text).join("\n") : "";
    if (person) text = personText(text);
    if (!text.trim() || !Number.isFinite(Date.parse(m.timestamp))) continue;
    if (person && /<\/?(?:command-name|local-command-stdout|system-reminder)\b|^\s*\[Request interrupted by user|^\s*This session is being continued from a previous conversation/i.test(text)) continue;
    const previous = m.type === "assistant" && m.message.id && byId.get(m.message.id);
    if (previous) previous.text += "\n" + text;
    else {
      const item = { by: person ? "person" : "life", text, at: Date.parse(m.timestamp), uuid: m.uuid };
      all.push(item);
      if (m.type === "assistant" && m.message.id) byId.set(m.message.id, item);
    }
  }
  return all.slice(-200);
}

export class LifeChat {
  constructor() {
    this.active = false;
    this.thread = [];
    this.pending = [];
    this.stamp = "";
    this.error = "";
    this.readError = "";
    this.sending = false;
    this.input = TextareaState.new({ placeholder: "Message" });
    this.input.set_auto_grow(1, 12);
    this.input.on("change", (_e, cx) => cx.notify());
    this.input.on("submit", ({ shift }, cx) => {
      if (shift) return;
      const at = this.input.selected_range().start;
      if (this.input.value()[at - 1] === "\n") {
        this.input.set_selected_range({ start: at - 1, end: at }); this.input.replace("");
      }
      this.input.send(cx);
    });
  }

  leave() {
    this.active = false;
    this.thread = [];
    this.pending = [];
    this.stamp = "";
    this.error = "";
    this.readError = "";
    this.reading = null;
  }

  async read() {
    if (!this.active || this.reading) return false;
    const ticket = this.reading = {};
    try {
      const start = `${home()}/.local/state/life/start`, folder = `${home()}/.local/state/life/claude/projects/${start.replace(/[/.]/g, "-")}`;
      const r = await exec("/usr/bin/python3", ["-c", READ, folder, this.stamp]);
      if (!this.active || this.reading !== ticket) return false;
      if (r.code !== 0) throw new Error();
      const split = r.stdout.indexOf("\n"), meta = JSON.parse(r.stdout.slice(0, split));
      this.readError = "";
      if (meta.stamp === this.stamp) return false;
      const thread = messages(r.stdout.slice(split + 1));
      const remaining = thread.filter((m) => m.by === "person");
      this.pending = this.pending.filter((p) => {
        const text = matchingText(p.text);
        const i = remaining.findIndex((m) => matchingText(m.text) === text && m.at >= p.at - 1000 && !p.seen.has(m.uuid ?? m.at));
        if (i < 0) return true;
        remaining.splice(i, 1); return false;
      });
      this.thread = thread; this.stamp = meta.stamp;
      return true;
    } catch { if (this.active) this.readError = "Couldn’t read Life’s chat."; return false; }
    finally { if (this.reading === ticket) this.reading = null; }
  }
}
