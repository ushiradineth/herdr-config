import { appHome, readTextFile, exec } from "herdr";

const file = () => `${appHome()}/data/factory-home/drafts.json`;
const write = 'umask 077; mkdir -p "${1%/*}" || exit; tmp=$(mktemp "${1%/*}/drafts.XXXXXX") || exit; printf %s "$2" > "$tmp" && mv "$tmp" "$1"';
export const drafts = { texts: {}, pictures: new Map(), edited: new Set(), ready: false, error: "", loading: null, saving: null };

export function loadDrafts() {
  return drafts.loading ??= (async () => {
    try {
      const saved = JSON.parse(await readTextFile(file()) ?? "{}");
      if (!saved || typeof saved !== "object" || Array.isArray(saved) || Object.values(saved).some((text) => typeof text !== "string")) throw new Error("Invalid drafts file.");
      for (const [key, text] of Object.entries(saved)) if (!drafts.edited.has(key)) drafts.texts[key] = text;
    } catch (e) { drafts.error = `${file()}: ${e?.message ?? e}`; }
    drafts.ready = true;
  })();
}

export function saveDrafts() {
  if (!drafts.ready || drafts.error) return;
  return drafts.saving ??= (async () => {
    try {
      let text;
      do {
        text = JSON.stringify(drafts.texts);
        const r = await exec("/bin/sh", ["-c", write, "sh", file(), text]);
        if (r.code !== 0) throw new Error(r.stderr || r.stdout);
      } while (text !== JSON.stringify(drafts.texts));
    } finally { drafts.saving = null; }
  })();
}
