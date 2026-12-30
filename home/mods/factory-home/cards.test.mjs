import assert from 'node:assert/strict';
import { readFile, mkdtemp, rm, mkdir, writeFile, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import vm from 'node:vm';

// Run the mod's methods and event handlers with native widgets replaced by inspectable nodes.
const scratch = await mkdtemp(join(tmpdir(), 'herdr-cards-'));
await mkdir(join(scratch, '.local/bin'), { recursive: true });
await writeFile(join(scratch, '.local/bin/factory'), '#!/bin/sh\n[ "$1 $2 $4 $5" = "home answer --answers -" ] || exit 7\ncat > "$0.receipt"\n');
await chmod(join(scratch, '.local/bin/factory'), 0o700);
const queue = [], calls = [];
let check = true, refusal = false, hold;
const cx = { notify() {}, spawn(fn) { queue.push(() => fn(cx)); }, timer: { after(_ms, fn) { queue.push(() => fn(cx)); }, every() {} } };
async function drain() { while (queue.length) await queue.shift()(); }
function node() {
  const data = { kids: [], handlers: {} };
  let proxy;
  proxy = new Proxy(data, { get(obj, key) {
    if (key in obj) return obj[key];
    if (key === 'then') return undefined;
    return (...args) => {
      if (key === 'child') obj.kids.push(args[0]);
      else if (key === 'children') obj.kids.push(...args[0]);
      else if (key === 'when') { if (args[0]) args[1](proxy); }
      else if (key === 'on_click') obj.handlers.click = args[0];
      else obj[key + 'Value'] = args[0];
      return proxy;
    };
  } });
  return proxy;
}
class Input {
  constructor(props) { this.props = props; this.text = ''; this.handlers = {}; this.at = 0; }
  set_auto_grow() {} set_value(v) { this.text = v; this.at = v.length; } value() { return this.text; }
  on(event, fn) { this.handlers[event] = fn; } selected_range() { return { start: this.at }; }
  set_selected_range(r) { this.range = r; } replace(v) { this.text = this.text.slice(0, this.range.start) + v + this.text.slice(this.range.end); }
  content() { return { text: this.text, tokens: [] }; } tokens() { return []; } focus() {} release() {}
}
const sandbox = { console, View: class {}, div: node, image: node, svg: node, v_flex: node, h_flex: node,
  ScrollHandle: { new: () => ({}) }, TextareaState: { new: (p) => new Input(p) }, Textarea: { new: node }, TextView: { markdown: (_id, text) => node().child(text) },
  appHome: () => scratch, home: () => scratch, checking: () => check,
  readTextFile: (path) => readFile(path, 'utf8').catch(() => null), watchFolder: async () => { throw Error('scratch only'); },
  exec: async (cmd, args) => {
    assert.ok(!args.some((arg) => String(arg).includes('/Users/shu/.local/state') || String(arg).includes('/Users/shu/.config/herdr-app')));
    if (args[1]?.includes('home answer')) {
      calls.push(args); if (hold) await hold;
      if (refusal) return { code: 1, stderr: 'Refused fixture' };
    }
    const r = spawnSync(cmd, args, { encoding: 'utf8' });
    return { code: r.status, stdout: r.stdout, stderr: r.stderr };
  }, terminals: () => [], shared: () => null, panes: () => [], focused: () => null, window: () => null };
let source = await readFile(new URL('./main.js', import.meta.url), 'utf8');
source = source.replace(/^import .*;\n/gm, '').replace('export default class FactoryHome', 'globalThis.FactoryHome = class FactoryHome');
vm.runInNewContext(source, sandbox);
const make = () => { const app = new sandbox.FactoryHome(); app.init({}, cx); app.reload = () => {}; return app; };
const options = [{ id: 'a', label: 'A'.repeat(60), then: 'Consequence '.repeat(10), suggested: true }, { id: 'b', label: 'B' }];
const question = (id, more = {}) => ({ id, question: `Question ${id} ${'long text '.repeat(25)}`, options, ...more });
const card = (id, questions) => ({ card: id, questions, introduction: 'Before you choose', text: 'fallback', by: 'jiyu', at: 1 });
const app = make();
const one = card('one', [question('single')]);
const eight = card('eight', [question('single'), question('multi', { multiple: true }), question('open', { options: undefined }), question('approval', { approval: true, options: [{ id: 'yes', label: 'Yes' }, { id: 'no', label: 'No' }] }), ...[4, 5, 6, 7].map((i) => question(String(i)))]);
const load = (a, messages) => { a.page = { chat: messages, issues: [] }; a.projects = []; a.prepareCards(); };
const text = (tree) => typeof tree === 'string' ? tree : tree.kids.map(text).join('\n');
const find = (tree, id) => typeof tree === 'string' ? null : tree.idValue === id ? tree : tree.kids.map((c) => find(c, id)).find(Boolean);
const draw = (m) => app.questionCard({}, m);
try {
  load(app, [one, eight]);
  const c = app.cards.get('eight'), s = app.cards.get('one');
  app.drafts.jiyu = 'Ordinary unsent reply';
  app.open = 'other'; app.open = 'jiyu'; load(app, [one, eight]); assert.equal(app.cards.get('eight'), c);
  assert.equal(c.inputs[2].props.placeholder, 'Your answer');
  assert.equal(c.inputs[0].props.placeholder, 'Add something');
  assert.match(text(draw(one)), /Send/); assert.doesNotMatch(text(draw(one)), /1 of 1/);
  assert.match(text(draw(eight)), /1 of 8/); assert.match(text(draw(eight)), /Suggested/);
  find(draw(eight), 'home-card-eight-single-a').handlers.click({}, cx);
  assert.match(text(draw(eight)), /✓/); assert.equal(c.index, 0);
  app.pickCard(c, c.message.questions[0], 'b', cx);
  assert.deepEqual([...c.answers.single.picks], ['b']);
  app.advanceCard(c, cx); app.pickCard(c, c.message.questions[1], 'a', cx); app.pickCard(c, c.message.questions[1], 'b', cx);
  assert.deepEqual([...c.answers.multi.picks], ['a', 'b']);
  app.moveCard(c, 0, cx); app.pickCard(c, c.message.questions[0], 'a', cx);
  assert.deepEqual([...c.answers.single.picks], ['a']);
  app.moveCard(c, 2, cx); c.inputs[2].set_value('Context\n');
  c.inputs[2].handlers.submit({ shift: true }, cx); assert.equal(c.index, 2);
  c.inputs[2].handlers.submit({ shift: false }, cx); assert.equal(c.index, 3); assert.equal(c.answers.open.text, 'Context');
  assert.deepEqual(c.answers.approval, undefined); assert.match(text(draw(eight)), /Yes\nNo/);
  for (let i = 3; i < 8; i++) app.advanceCard(c, cx);
  assert.equal(c.index, 8); assert.match(text(draw(eight)), /No/); assert.match(text(draw(eight)), /Skipped/);
  find(draw(eight), 'home-card-eight-summary-0').handlers.click({}, cx); assert.equal(c.index, 0);
  await drain();
  const persisted = JSON.parse(await readFile(join(scratch, 'data/factory-home/drafts.json'), 'utf8'));
  assert.ok(persisted['card/eight']);
  check = false; const restored = make(); await drain(); check = true;
  load(restored, [one, eight]);
  assert.equal(restored.cards.get('eight').answers.open.text, 'Context');
  assert.equal(restored.cards.get('eight').index, 0);
  assert.equal(restored.drafts.jiyu, 'Ordinary unsent reply');
  refusal = true; app.sendCard(c, cx); app.sendCard(c, cx); await drain();
  assert.equal(calls.length, 1); assert.equal(app.error, 'Refused fixture'); assert.equal(c.answers.open.text, 'Context');
  refusal = false; let release; hold = new Promise((resolve) => { release = resolve; });
  app.sendCard(c, cx); const sending = queue.shift()(); app.sendCard(c, cx); assert.equal(calls.length, 2);
  release(); await sending; hold = null; await drain(); assert.equal(c.sent, true);
  app.sendCard(c, cx); assert.equal(calls.length, 2);
  assert.equal(JSON.parse(calls[1][3]).open.text, 'Context');
  assert.equal(calls[1][5], 'eight');
  assert.equal(JSON.parse(await readFile(join(scratch, '.local/bin/factory.receipt'), 'utf8')).open.text, 'Context');
  load(app, [one, { ...eight, closedAt: 10 }]);
  assert.doesNotMatch(text(draw({ ...eight, closedAt: 10 })), /Context/);
  assert.match(text(draw({ ...eight, closedAt: 10 })), /Answered in the chat/);
  assert.equal(app.drafts['card/eight'], undefined);
  assert.equal(app.cardAnswer({ approval: true }, { skipped: true, picks: ['no'] }), 'No');
  const allSkipped = card('skipped', eight.questions); load(app, [one, allSkipped]);
  const skipped = app.cards.get('skipped'); for (let i = 0; i < 8; i++) app.advanceCard(skipped, cx);
  assert.equal((text(draw(allSkipped)).match(/Skipped/g) ?? []).length, 7);
  app.advanceCard(s, cx); await drain(); assert.equal(s.sent, true);
  const answered = { ...one, answeredAt: 20, answers: { single: { picks: ['b'] } } };
  load(app, [answered]); assert.match(text(draw(answered)), /B/); assert.doesNotMatch(text(draw(answered)), /Send/);
  app.page.picture = null; app.face = node; app.mark = node; app.issueWork = () => []; app.isOn = () => false;
  const transcript = `${one.questions[0].id}: ${JSON.stringify(one.questions[0].question)}\n  b: B`;
  const conversation = app.conversation({}, { id: 'jiyu', thread: [answered, { by: 'person', text: transcript, at: 21 }, { by: 'person', text: 'Normal reply', at: 22 }] });
  assert.equal((text(conversation).match(/Question single/g) ?? []).length, 1);
  assert.match(text(conversation), /Normal reply/);
  const no = { ...card('no', [eight.questions[3]]), answeredAt: 10, answers: { approval: { picks: ['no'], text: 'literal (no approval given)' } } };
  const noText = `${no.questions[0].id}: ${JSON.stringify(no.questions[0].question)}\n  no: No; literal (no approval given)`;
  assert.ok(app.cardReplyPattern(no).test(noText));
  assert.ok(app.cardReplyPattern(no).test(noText + ' (no approval given)'));
  for (const thread of [{ id: 'p/manager', manager: {}, project: {}, thread: [answered, allSkipped] }, { id: 25, text: 'Issue', by: 'person', at: 0, thread: [answered, allSkipped] }]) {
    const rendered = text(app.conversation({}, thread));
    assert.match(rendered, /Question single/); assert.match(rendered, /Send/);
  }
  const approval = eight.questions[3];
  assert.equal(app.cardAnswer(approval, { text: 'Context' }), 'No; Context');
  const approvalCard = card('approval', [approval]); load(app, [approvalCard]);
  const ac = app.cards.get('approval');
  app.pickCard(ac, approval, 'yes', cx); assert.equal(app.cardAnswer(approval, ac.answers.approval), 'Yes');
  app.pickCard(ac, approval, 'no', cx); assert.equal(app.cardAnswer(approval, ac.answers.approval), 'No');
  app.pickCard(ac, approval, 'no', cx); assert.equal(ac.answers.approval.picks.length, 0);
  ac.inputs[0].set_value('Shell text: $(touch never) `never` "quotes"\nsecond line');
  ac.inputs[0].handlers.change({}, cx); app.sendCard(ac, cx); await drain();
  assert.equal(JSON.parse(await readFile(join(scratch, '.local/bin/factory.receipt'), 'utf8')).approval.text, ac.inputs[0].value());
  const commandSource = await readFile(new URL('../../../factory/factory.mjs', import.meta.url), 'utf8');
  const command = { object: (value) => value !== null && typeof value === 'object' && !Array.isArray(value), refuse: (message) => { throw Error(message); }, readJSON: () => command.input };
  vm.runInNewContext(commandSource.slice(commandSource.indexOf('function answerSet('), commandSource.indexOf('function closeIssueCards(')), command);
  for (const input of [{}, { approval: { text: 'literal (no approval given)' } }, { single: { picks: ['a'] }, multi: { picks: ['a', 'b'] }, open: { text: 'Line one\nLine two' }, approval: { picks: ['yes'] } }]) {
    command.input = input;
    const result = command.answerSet(eight, '-'), complete = { ...eight, ...result };
    assert.ok(app.cardReplyPattern(complete).test(result.text));
    load(app, [complete]);
    const rendered = text(app.conversation({}, { id: 'jiyu', thread: [complete, { by: 'person', text: result.text, at: result.answeredAt + 1 }] }));
    assert.equal((rendered.match(/Question single/g) ?? []).length, 1);
  }
  let statusSource = await readFile(new URL('../factory-status/main.js', import.meta.url), 'utf8');
  statusSource = statusSource.replace(/^import .*;\n/gm, '').replace('export default class FactoryStatus', 'globalThis.FactoryStatus = class FactoryStatus');
  vm.runInNewContext(statusSource, sandbox);
  assert.equal(sandbox.questionText({ questions: [{ question: '**Pick** `one`' }, {}, {}] }), 'Pick one and 2 more');
  assert.match(sandbox.questionText(eight), /and 7 more$/);
  assert.equal(sandbox.questionText({ text: '**Normal** notice' }), 'Normal notice');
  await drain();
  console.log('PASS: actual mod card handlers, rendering, draft file/reload, refusal, duplicate send, transcripts, and all requested fixture types');
} finally { await rm(scratch, { recursive: true, force: true }); }
