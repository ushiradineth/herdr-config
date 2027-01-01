export const NODE = Symbol("node");
// Herdr refuses state changes while a view draws, and so does the stand-in.
export const reads = (name) => { if (globalThis.W?.drawing) throw new Error(`${name}() during render`); };
const guard = (object, names) => { for (const name of names) { const fn = object[name]; object[name] = (...args) => { reads(name); return fn.apply(object, args); }; } return object; };
export function el(type, arg) {
  const node = { type, arg, id: null, children: [], handlers: {}, styles: [] };
  const add = (c) => { if (c === null || c === undefined || c === false) throw new Error(`child(${c}) on ${node.type}#${node.id}`); node.children.push(c); };
  const proxy = new Proxy({}, { get(_t, name) {
    if (name === NODE) return node;
    if (name === "then" || typeof name === "symbol") return undefined;
    return (...args) => {
      if (name === "child") add(args[0]);
      else if (name === "children") args[0].forEach(add);
      else if (name === "when") return args[0] ? args[1](proxy) : proxy;
      else if (name === "id") node.id = args[0];
      else if (name.startsWith("on_")) node.handlers[name] = args[0];
      else node.styles.push([name, args]);
      return proxy;
    };
  } });
  return proxy;
}
export class View {}
export const div = () => el("div");
export const image = (p) => el("image", p);
// The real app resolves an asset path from the config root; a ".." segment is not a path it can read.
export const svg = (p) => { if (String(p).includes("..")) throw new Error(`svg(${p}) refuses ..`); return el("svg", p); };
export const v_flex = () => el("v_flex");
export const h_flex = () => el("h_flex");
export const Textarea = { new: (input) => el("textarea", input) };
export const TextView = { markdown: (id, text) => el("markdown", text).id(id) };
export const ScrollHandle = { new: () => {
  reads("ScrollHandle.new");
  const h = { y: 0, offset: () => ({ x: 0, y: h.y }), content_size: () => ({ height: 2000 }), viewport_size: () => ({ height: 500 }), scroll_to_item: () => { h.y = 1500; } };
  return guard(h, ["scroll_to_item"]);
} };
export const TextareaState = { new: ({ placeholder } = {}) => {
  reads("TextareaState.new");
  let value = "", tokens = [], selection = {start:0,end:0};
  const handlers = {};
  const snapshot = () => structuredClone(tokens);
  const replace = text => {
    const {start,end} = selection, delta = text.length - (end - start);
    tokens = tokens.filter(t => t.range.end <= start || t.range.start >= end).map(t => t.range.start >= end ? {...t,range:{start:t.range.start + delta,end:t.range.end + delta}} : t);
    value = value.slice(0,start) + text + value.slice(end);
    selection = {start:start + text.length,end:start + text.length};
  };
  return guard({
    placeholder, handlers, set_auto_grow() {},
    set_value(v) { value = v; tokens = []; selection = {start:v.length,end:v.length}; },
    value: () => value, content: () => ({text:value,tokens:snapshot()}), tokens: snapshot,
    on(name, fn) { handlers[name] = fn; }, focus() { globalThis.W.keyboard = this; },
    selected_range: () => ({...selection}), set_selected_range(r) { selection = {...r}; }, replace,
    replace_with_token(token) { const start = selection.start; replace(token.text); tokens.push({token:{...token},range:{start,end:start + token.text.length}}); tokens.sort((a,b) => a.range.start - b.range.start); },
    release() {},
  }, ["set_auto_grow", "set_value", "on", "focus", "set_selected_range", "replace", "replace_with_token", "release"]);
} };

export const InputState = TextareaState;
export const Input = Textarea;
export const Scrollbar = { vertical: (id) => el("scrollbar", id) };
export const Editor = Textarea;
export const EditorState = TextareaState;
export const uniform_list = () => el('uniform_list');
export const PathBuilder = {};
