set -euo pipefail
alejandra --check .
deadnix --fail .
statix check .
find . -type f \( -name '*.md' -o -name '*.json' -o -name '*.yaml' -o -name '*.yml' \) \
  ! -path './home/*' ! -path './factory/*' -print0 | xargs -0 prettier --check --ignore-unknown
typos .
while IFS= read -r -d '' file; do
  node --input-type=module --check < "$file"
done < <(find . -type f \( -name '*.mjs' -o -path './home/mods/*/main.js' \) -print0)
while IFS= read -r -d '' file; do
  node -e 'JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8"))' "$file"
done < <(find . -type f -name '*.json' -print0)

node --input-type=module <<'WORKTIME'
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { spawnSync, spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'factory-worktime-'));
const source = path.resolve('factory/factory.mjs');
const stateDir = path.join(root, 'state'), bin = path.join(root, 'bin');
const file = (p, v) => fs.writeFileSync(p, JSON.stringify(v));
const read = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
for (const p of [stateDir, bin, path.join(root, 'projects'), path.join(root, 'trees'), path.join(root, 'codex', 'sessions')]) fs.mkdirSync(p, { recursive: true });
const config = { projectsDir: path.join(root, 'projects'), workspacesDir: path.join(root, 'trees'), stateDir,
  sectors: { projects: 'Projects', work: 'Work' }, stopAt: { five_hour: 80, seven_day: 90 },
  jiyu: { model: 'haiku' }, roles: { manager: { cli: 'claude', model: 'haiku', effort: 'low' }, worker: { cli: 'claude', model: 'haiku', effort: 'low', prompt: 'worker' }, reviewer: { cli: 'claude', model: 'haiku', effort: 'low' } },
  work: { sector: 'work', days: [1,2,3,4,5], from: '07:30', to: '15:30', zone: 'Asia/Dubai', others: { seven_day: 70, before: { from: '05:30', five_hour: 40 } } } };
const configFile = path.join(root, 'config.json'); file(configFile, config);
const clockFile = path.join(root, 'clock');
const at = (time) => Date.parse(`2027-01-04T${time}:00+04:00`);
const setTime = (time) => fs.writeFileSync(clockFile, String(typeof time === 'number' ? time : at(time)));
setTime('08:00');
// Mail claims use filesystem time: keep their age on the real elapsed clock while wall time is injected.
fs.writeFileSync(path.join(root, 'clock.mjs'), `import fs from 'node:fs'; import {syncBuiltinESMExports} from 'node:module';
const realNow=Date.now, stat=fs.statSync;
Date.now = () => Number(fs.readFileSync(process.env.TEST_CLOCK, 'utf8'));
fs.statSync = (file,...args) => { const s=stat(file,...args); if(String(file).includes('-claim-')) s.mtimeMs=Date.now()-(realNow()-s.mtimeMs); return s; };
syncBuiltinESMExports();
`);
const executable = (name, text) => fs.writeFileSync(path.join(bin, name), `#!${process.execPath}\n${text}`, { mode: 0o755 });
const log = path.join(root, 'hc.log'), liveFile = path.join(root, 'live.json');
const live = (worker = true, manager = true, jiyu = false) => file(liveFile, { terminals: [
  ...(manager ? [{ address: 'boss', status: 'idle', turn: 1 }] : []),
  ...(worker ? [{ address: 'worker', status: 'idle', turn: 1 }] : []),
  ...(jiyu ? [{ address: 'jiyu', status: 'idle', turn: 1 }] : []),
] });
live();
executable('hc', `const fs = require('node:fs'); const args = process.argv.slice(2);
if(args[0]==='send' && args[1]===(process.env.TEST_BLOCK_TERMINAL || 'worker') && process.env.TEST_BLOCK) { fs.writeFileSync(process.env.TEST_BLOCK,'entered'); while(fs.existsSync(process.env.TEST_BLOCK))Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,20); }
fs.appendFileSync(process.env.TEST_LOG, JSON.stringify({args, terminal: process.env.HC_TERMINAL_ID})+'\\n');
if (args[0] === 'ls') { const live = JSON.parse(fs.readFileSync(process.env.TEST_LIVE, 'utf8')); if (process.env.TEST_AGENT_CALLER) { const caller = live.terminals.find(t => t.address === process.env.HC_TERMINAL_ID); if (caller) caller.agent = process.env.TEST_AGENT_CALLER; } console.log(JSON.stringify(live)); }
else if (args[0] === 'get') console.log(JSON.stringify({state:'live', status:'working', turn:1, pid:process.ppid}));
else if (args[0] === 'run') console.log(JSON.stringify({address:'fresh'}));
else if (args[0] === 'read') console.log('ready');
`);
// Automatic delivery children see an existing delivery. Explicit test deliveries remove its lock.
executable('ps', `const args=process.argv.slice(2);
if (args.includes('-axo')) console.log(process.ppid+' '+process.env.TEST_PARENT+' '+(process.env.TEST_AGENT_CALLER||'node')+'\\n'+process.env.TEST_PARENT+' 1 '+(process.env.TEST_AGENT_CALLER?'node':'/Applications/Herdr.app/Contents/MacOS/Herdr'));
else if (args.includes('-p')) { const pid=Number(args[args.indexOf('-p')+1]); try { if(pid!==1)process.kill(pid,0); else require('node:fs').appendFileSync(process.env.TEST_LOG,JSON.stringify({args:['delivery-skipped']})+'\\n'); console.log('factory jiyu deliver'); } catch {} }
`);
const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, FACTORY_CONFIG: configFile, CODEX_HOME: path.join(root, 'codex'),
  CLAUDE_CONFIG_DIR: path.join(root, 'claude'), GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
  HC_TERMINAL_ID: 'boss', TEST_PARENT: String(process.pid), TEST_CLOCK: clockFile, TEST_LOG: log, TEST_LIVE: liveFile,
  NODE_OPTIONS: `--import=${path.join(root, 'clock.mjs')}`, TZ: 'Pacific/Honolulu' };
Object.assign(process.env, env);
await import(pathToFileURL(path.join(root,'clock.mjs')));
const module = await import(pathToFileURL(source));
const stateFile = (p) => path.join(stateDir, p, 'state.json');
const homeFile = path.join(stateDir, 'home.json');
const task = (status = 'queued', id = 'one') => ({ id, status, title: 'Build a page', spec: 'Make a page', role: 'worker', after: [], rounds: 0, terminal: 'worker', issue: 2 });
const issue = (id = 1) => ({ id, title: id === 1 ? 'Shop checkout' : 'Blog page', text: 'Fix a page', status: 'handed', thread: [], at: 1 });
const state = (project, sector, tasks = []) => ({ project, sector, repo: path.join(root, 'projects', project), main: 'main',
  status: 'active', manager: { terminal: 'boss' }, tasks, runs: 0, maxWorkers: 4, maxRuns: 40, handed: project === 'shop' ? [{issue:1, at:10, text:'Shop page'}] : [{issue:2, at:20, text:'Blog page'}] });
const reset = (tasks = [task()]) => {
  for (const p of ['shop', 'blog']) fs.mkdirSync(path.dirname(stateFile(p)), {recursive:true});
  file(stateFile('shop'), state('shop', 'work'));
  file(stateFile('blog'), state('blog', 'projects', tasks));
  file(homeFile, { issues: [issue(), issue(2)] });
  fs.writeFileSync(`${stateDir}-deliver.lock`, '1');
  fs.writeFileSync(log, ''); live(); setTime('08:00');
};
const change = (p, fn) => { const s = read(stateFile(p)); fn(s); file(stateFile(p), s); };
const home = (fn) => { const h = read(homeFile); fn(h); file(homeFile, h); };
const cli = (...args) => spawnSync(process.execPath, [source, ...args], { env, encoding: 'utf8', timeout: 15_000 });
const agentCli = (terminal, ...args) => spawnSync(process.execPath, [source, ...args], { env: { ...env, HC_TERMINAL_ID: terminal, TEST_AGENT_CALLER: 'claude' }, encoding: 'utf8', timeout: 15_000 });
const ok = (...args) => { const r = cli(...args); assert.equal(r.status, 0, r.stderr || r.stdout); return r.stdout; };
const calls = () => fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
const saved = () => read(stateFile('blog')).tasks[0];
try {
  const questionFile = path.join(root, 'questions.json'), answersFile = path.join(root, 'answers.json');
  file(questionFile, [{ id: 'shop', question: 'What should the shop launch this week?' }]);
  file(answersFile, { shop: { text: 'The new checkout.' } });
  const seedManagerCard = ({ withJiyu = false, issueId, answeredAt, closedAt } = {}) => change('shop', s => {
    const card = { by: 'manager', manager: 'manager', card: 'shop-card-1234', questions: [{ id: 'shop', question: 'What should the shop launch this week?' }], text: 'What should the shop launch this week?', at: 10,
      ...(withJiyu ? { with: 'jiyu' } : {}), ...(issueId ? { issue: issueId } : {}), ...(answeredAt ? { answeredAt } : {}), ...(closedAt ? { closedAt } : {}) };
    s.chat = [card]; s.question = { ...card };
  });
  const seedIssueCard = issueId => home(h => h.issues.find(x => x.id === issueId).thread.push({ by: 'jiyu', card: `issue-card-${issueId}-1234`, questions: [{ id: 'shop', question: 'What should the shop launch this week?' }], text: 'What should the shop launch this week?', at: 10 }));
  const jiyu = () => { live(true, true, true); file(path.join(stateDir, 'jiyu.json'), { terminal: 'jiyu' }); };
  const newManagerCard = s => assert.ok(s.shop.chat.some(m => m.by === 'manager' && m.card && m.card !== 'shop-card-1234'));
  const stateSnapshot = () => ({ shop: read(stateFile('shop')), blog: read(stateFile('blog')), home: read(homeFile) });
  const cardCases = [
    { name: 'manager sends with no open card', terminal: 'boss', args: () => ['chat','--project','shop','--questions',questionFile], sent: true, verify:s => assert.ok(s.shop.chat[0].card) },
    { name: 'Jiyu Home first card sends', setup: jiyu, terminal:'jiyu', args:() => ['home','say','First question','--questions',questionFile], sent:true, verify:s => assert.ok(s.home.chat[0].card) },
    { name: 'manager second card refuses unchanged', setup: () => seedManagerCard(), terminal: 'boss', args: () => ['chat','--project','shop','--questions',questionFile], sent: false, unchanged: true, error: /What should the shop launch this week\?.*shop-card-1234/s },
    { name: 'Jiyu Home second card refuses unchanged', setup: () => { jiyu(); home(h => (h.chat??=[]).push({ by:'jiyu', card:'home-card-1234', questions:[{ id:'shop', question:'What should the shop launch this week?' }], text:'What should the shop launch this week?', at:10 })); }, terminal:'jiyu', args:() => ['home','say','Another question','--questions',questionFile], sent:false, unchanged:true, error:/What should the shop launch this week\?.*home-card-1234/s },
    { name: 'Jiyu reply card refuses in same thread', setup:() => { jiyu(); seedIssueCard(2); }, terminal:'jiyu', args:() => ['home','reply','2','Another question','--needs','--questions',questionFile], sent:false, unchanged:true },
    { name: 'Jiyu proposal card refuses in same thread', setup:() => { jiyu(); home(h => h.issues[0].status='jiyu'); seedIssueCard(1); }, terminal:'jiyu', args:() => ['home','propose','1','Another question','--questions',questionFile], sent:false, unchanged:true },
    { name: 'Jiyu reply sends when card is in another thread', setup:() => { jiyu(); seedIssueCard(2); }, terminal:'jiyu', args:() => ['home','reply','1','Separate issue question','--needs','--questions',questionFile], sent:true, verify:s => assert.ok(s.home.issues[0].thread.at(-1).card) },
    { name: 'Jiyu proposal sends with open Home card', setup:() => { jiyu(); home(h => { h.issues[0].status='jiyu'; (h.chat??=[]).push({ by:'jiyu', card:'home-card-5678', questions:[{ id:'shop', question:'Home question?' }], text:'Home question?', at:10 }); }); }, terminal:'jiyu', args:() => ['home','propose','1','Issue question','--questions',questionFile], sent:true, verify:s => assert.ok(s.home.issues[0].thread.at(-1).card) },
    { name: 'manager sends when card is with Jiyu', setup:() => seedManagerCard({ withJiyu:true }), terminal:'boss', args:() => ['chat','--project','shop','--questions',questionFile], sent:true, verify:s => { assert.equal(s.shop.chat[0].closedAt,undefined); newManagerCard(s); } },
    { name: 'manager sends after card answer', setup:() => { seedManagerCard(); const r=cli('home','answer','shop-card-1234','--answers',answersFile); assert.equal(r.status,0,r.stderr); }, terminal:'boss', args:() => ['chat','--project','shop','--questions',questionFile], sent:true, verify:s => { assert.ok(s.shop.chat.find(m => m.card === 'shop-card-1234').answeredAt); newManagerCard(s); } },
    { name: 'manager sends after named withdrawal', setup:() => { seedManagerCard(); const r=agentCli('boss','withdraw','shop-card-1234','--project','shop'); assert.equal(r.status,0,r.stderr); }, terminal:'boss', args:() => ['chat','--project','shop','--questions',questionFile], sent:true, verify:s => { assert.ok(s.shop.chat.find(m => m.card === 'shop-card-1234').closedAt); newManagerCard(s); } },
    { name: 'manager sends after issue closes linked card', setup:() => { seedManagerCard({ issueId:1 }); const r=cli('home','done','1'); assert.equal(r.status,0,r.stderr); }, terminal:'boss', args:() => ['chat','--project','shop','--questions',questionFile], sent:true, verify:s => { assert.ok(s.shop.chat.find(m => m.card === 'shop-card-1234').closedAt); assert.equal(s.home.issues[0].status,'complete'); newManagerCard(s); } },
    { name: 'plain manager message leaves card open', setup:() => seedManagerCard(), terminal:'boss', args:() => ['chat','--project','shop','A plain update'], sent:true, verify:s => { assert.equal(s.shop.chat[0].closedAt,undefined); assert.equal(s.shop.chat[1].text,'A plain update'); } },
  ];
  for (const row of cardCases) {
    reset(); row.setup?.();
    const before=stateSnapshot(), result=agentCli(row.terminal,...row.args());
    assert.equal(result.status===0,row.sent,`${row.name}: ${result.stderr||result.stdout}`);
    if(row.error) assert.match(result.stderr,row.error,row.name);
    if(row.unchanged) assert.deepEqual(stateSnapshot(),before,row.name);
    row.verify?.(stateSnapshot());
    if(row.sent) { const after=stateSnapshot(); assert.ok((after.shop.chat??[]).length > (before.shop.chat??[]).length || (after.home.chat??[]).length > (before.home.chat??[]).length || after.home.issues.some((issue,index) => (issue.thread??[]).length > (before.home.issues[index].thread??[]).length),row.name); }
  }
  console.log(`cards: ${cardCases.length} scratch CLI cases passed`);

  reset();
  assert.equal(module.workTime().on, true);
  assert.equal(module.workTime().until, at('15:30'));
  assert.equal(module.workTime().next, at('15:30'));
  assert.equal(module.workTime().clock, '15:30');
  assert.match(ok('work'),/Work hours: on until 15:30\. Ticket: 1: Shop checkout/);
  assert.equal(module.held('blog'), true); assert.equal(module.held('shop'), false);
  setTime('07:29'); assert.equal(module.workTime().on, false); assert.equal(module.workTime().next, at('07:30')); assert.equal(module.workTime().clock, null);
  setTime('07:30'); assert.equal(module.workTime().on, true);
  setTime('15:30'); assert.equal(module.workTime().on, false);
  setTime('16:00'); assert.equal(module.workTime().next, at('07:30')+86400000);
  setTime(Date.parse('2027-01-09T08:00:00+04:00')); assert.equal(module.workTime().on, false);
  setTime('08:00');
  for (const status of ['waiting','complete','archived','yours','review']) {
    home(h => h.issues[0].status = status); assert.equal(module.workTime().on, false, status);
  }
  home(h => h.issues[0].status = 'handed'); assert.equal(module.workTime().on, true);
  home(h => h.issues[0].hold = true); assert.equal(module.workTime().on, false);
  home(h => h.issues[0].hold = false); assert.equal(module.workTime().on, true);
  change('shop', s => s.handed[0].won = 1); assert.equal(module.workTime().on, false);
  change('shop', s => delete s.handed[0].won); assert.equal(module.workTime().on, true);
  change('shop', s => s.sector = 'projects'); assert.equal(module.workTime().on, false);
  change('shop', s => s.sector = 'work'); assert.equal(module.workTime().on, true);
  change('shop', s => s.handed = []); assert.equal(module.workTime().on, false);
  change('shop', s => s.handed = [{issue:1,at:10}]); assert.equal(module.workTime().on, true);
  home(h => h.issues.push({...issue(3), urgent:true, title:'Shop urgent'}));
  change('shop', s => s.handed.push({issue:3,at:30})); assert.equal(module.workTime().title, 'Shop urgent');
  home(h => delete h.issues[2].urgent); assert.equal(module.workTime().issue, 1);
  change('blog', s => delete s.sector); assert.equal(module.held('blog'), true);
  console.log('worktime: clock, zone, sleep boundaries, ticket lifecycle, sectors and priority passed');

  for (const [command, status] of [['start','queued'],['submit','working'],['review','submitted'],['rework','changes'],['sync','approved']]) {
    for (const alive of [true,false]) {
      reset([task(status)]); live(alive);
      const extra = command === 'rework' ? ['Use two words exactly'] : [];
      for (let i=0; i<2; i++) {
        setTime(at('08:00')+i*1000);
        const args = [command,'one',...extra,'--project','blog','--anyway',...(i ? ['--role','worker','--effort','low'] : [])];
        assert.match(ok(...args), /Held until 15:30.*end your turn/);
        assert.deepEqual(saved().held.argv, args.slice(1));
        assert.equal(saved().held.at,Date.now());
        assert.equal(saved().status, status); assert.equal(saved().held.command, command);
      }
      assert.equal(calls().filter(c => ['send','run','kill','rm','wait'].includes(c.args[0])).length, 0);
      assert.equal(read(stateFile('blog')).runs, 0);
      assert.match(ok('status','--project','blog'), /held until 15:30, starts by itself/);
    }
    reset([task('done')]); assert.notEqual(cli(command,'one','--project','blog').status, 0);
    assert.equal(saved().held, undefined);
  }
  reset(); ok('start','one','--project','blog'); assert.match(ok('wait','--project','blog'), /Only held tasks remain/);
  assert.equal(module.deliveryPause(),15_000);
  change('blog',s=>s.manager.mail=[{id:'missing',at:Date.now(),text:'Later'}]);live(true,false);
  assert.equal(module.deliveryPause(),15_000);live();assert.equal(module.deliveryPause(),3000);
  change('blog',s=>delete s.manager.mail);
  assert.equal(JSON.parse(ok('status','--all')).find(s => s.project==='blog').held, true);
  assert.equal(JSON.parse(ok('home')).work.on, true);
  for (const args of [['new','notes','--brief','A page'],['adopt','notes','--brief','A page'],['hire','editor','--title','Editor','--duty','Pages','--project','blog'],['dig','A page?','--project','blog']]) {
    for (let i=0;i<2;i++) { const r=cli(...args); assert.notEqual(r.status,0); assert.match(r.stderr,/Held until 15:30 because work comes first/); }
  }
  assert.equal(fs.existsSync(path.join(root,'projects','notes')),false);
  for (const args of [['stop','one'],['stop','--all'],['archive','one'],['edit','one','--title','Changed page']]) {
    reset(); ok('start','one','--project','blog'); ok(...args,'--project','blog'); assert.equal(saved().held,undefined);
  }
  for (const action of ['hold','done']) {
    reset(); ok('start','one','--project','blog');
    ok('home',action,'2'); assert.equal(saved().held,undefined);
    if(action==='hold') { ok('home','resume','2'); assert.equal(saved().held,undefined); }
  }
  console.log('worktime: held gates twice with live/gone agents, status, wait, refusal and cancellation passed');

  // A live rework exercises the normal command and its actual message transport.
  const prepareRelease = () => {
    reset([task('changes')]); change('blog',s=>s.tasks[0].notes='Fix the page');
    fs.mkdirSync(path.join(root,'trees','blog','one'),{recursive:true});
    ok('rework','one','Exact notes: keep spaces','--project','blog','--anyway');
  };
  for (const closed of ['complete','archived','hold']) {
    reset([task('changes')]);
    home(h => { if(closed==='hold')h.issues[1].hold=true;else h.issues[1].status=closed; });
    ok('rework','one','Requested follow-up','--project','blog');
    module.carry(); assert.ok(saved().held, `already ${closed}: keep the accepted command`);
    // An unrelated Home write must not sweep a command accepted after closure either.
    ok('home','hold','1'); assert.ok(saved().held);
    module.carry(); assert.equal(saved().status,'working'); assert.equal(saved().held,undefined);
    assert.equal(calls().filter(c=>c.args[0]==='send'&&c.args[1]==='worker'&&c.args[2].includes('Requested follow-up')).length,1);
  }
  reset(); ok('home','hold','2'); ok('start','one','--project','blog');
  ok('home','reject','2'); assert.equal(saved().held,undefined);
  console.log('worktime: only issue closure transitions cancel held commands; already closed issues replay');

  prepareRelease(); setTime('15:31'); live(true,false);
  ok('rework','one','NEW NOTES','--project','blog'); assert.equal(saved().held,undefined);
  change('blog',s=>s.tasks[0].status='approved');live();module.carry();
  assert.equal(saved().status,'approved');
  assert.equal(calls().filter(c=>c.args[0]==='send'&&c.args[1]==='worker').length,1);
  assert.match(calls().find(c=>c.args[0]==='send'&&c.args[1]==='worker').args[2],/NEW NOTES/);
  assert.equal(calls().filter(c=>c.args[2]?.includes('Work hours released')).length,0);
  for (const end of ['time','ticket','let']) {
    prepareRelease();
    if(end==='time')setTime('15:31');
    if(end==='ticket')home(h=>h.issues[0].status='complete');
    if(end==='let')ok('work','let','blog','Broken live service');else module.carry();
    assert.equal(saved().held,undefined); assert.equal(saved().status,'working');
    const sent=calls().filter(c=>c.args[0]==='send' && c.args[1]==='worker');
    assert.equal(sent.length,1,end); assert.match(sent[0].args[2],/Exact notes: keep spaces/); assert.equal(sent[0].terminal,'boss');
    assert.equal(calls().filter(c=>c.args[0]==='send' && c.args[2]?.includes('Work hours released')).length,1);
    module.carry(); assert.equal(calls().filter(c=>c.args[0]==='send' && c.args[1]==='worker').length,1);
  }
  prepareRelease(); setTime('15:31'); live(true,false);
  const folder=path.dirname(stateFile('blog'));
  const snapshot=()=>['',...fs.readdirSync(folder)].map(name=>{
    const p=path.join(folder,name),stat=fs.statSync(p,{bigint:true});
    return [name,String(stat.mtimeNs),stat.isFile()?fs.readFileSync(p,'utf8'):null];
  });
  const unchanged=snapshot();
  for(let i=0;i<3;i++) { module.carry(); assert.deepEqual(snapshot(),unchanged,'absent manager: no transient project lock or state writes'); }
  assert.ok(saved().held);
  live(); module.carry(); assert.equal(saved().held,undefined);
  prepareRelease(); ok('work','let','blog','Broken live service'); setTime(at('08:00')+86400000); assert.equal(module.held('blog'),true);
  assert.equal(JSON.parse(ok('home')).work.let.length,0);
  setTime('08:00'); ok('work','let','blog','Broken service'); ok('work','let','blog','--none'); assert.equal(module.held('blog'),true);
  // Replay rechecks dependencies, collects refusals with the reason, and claims oldest first.
  reset([task('queued','first'),task('queued','second')]);
  change('blog',s=>{s.tasks[0].after=['second'];s.tasks[1].after=['first'];});
  ok('start','second','--project','blog'); setTime(at('08:00')+1); ok('start','first','--project','blog');
  setTime('15:31'); module.carry();
  const summary=calls().find(c=>c.args[0]==='send' && c.args[2]?.includes('Work hours released')).args[2];
  assert.ok(summary.indexOf('second: start refused') < summary.indexOf('first: start refused')); assert.match(summary,/waits for/);
  reset(); change('blog',s=>s.tasks[0].heldRun={pid:2147483647,command:'start'}); module.carry();
  assert.match(calls().find(c=>c.args[0]==='send').args[2],/may not have started/); assert.equal(saved().heldRun,undefined);
  console.log('worktime: time/ticket/let release, exact arguments and caller, manager absence, expiry, refusal order and crash warning passed');

  const until = async (test) => { for(let i=0;i<200;i++) { if(test())return; await new Promise(r=>setTimeout(r,20)); } assert.fail('scratch process did not reach the expected state'); };
  const runner = path.join(root,'carry.mjs'); fs.writeFileSync(runner, `import {carry} from ${JSON.stringify(pathToFileURL(source).href)}; carry();`);
  prepareRelease(); setTime('15:31');
  const runCarry = () => new Promise((resolve,reject)=>{ const p=spawn(process.execPath,[runner],{env,stdio:'ignore'});p.on('error',reject);p.on('exit',code=>code===0?resolve():reject(new Error('carry exit '+code))); });
  await Promise.all([runCarry(),runCarry()]);
  assert.equal(calls().filter(c=>c.args[0]==='send'&&c.args[1]==='worker').length,1);
  assert.equal(calls().filter(c=>c.args[0]==='send'&&c.args[2]?.includes('Work hours released')).length,1);
  // Kill the real delivery loop while the command is held; the next CLI command restarts it.
  prepareRelease(); await until(()=>calls().some(c=>c.args[0]==='delivery-skipped')); fs.rmSync(`${stateDir}-deliver.lock`);
  const delivery=spawn(process.execPath,[source,'jiyu','deliver'],{env,stdio:'ignore'});
  await until(()=>fs.existsSync(`${stateDir}-deliver.lock`) && Number(fs.readFileSync(`${stateDir}-deliver.lock`,'utf8'))===delivery.pid);
  delivery.kill('SIGKILL'); await new Promise(r=>delivery.once('exit',r));
  setTime('15:31'); ok('status','--project','blog');
  await until(()=>saved().status==='working' && calls().some(c=>c.args[2]?.includes('Work hours released')));
  assert.equal(calls().filter(c=>c.args[0]==='send'&&c.args[1]==='worker').length,1);
  await until(()=>!fs.existsSync(`${stateDir}-deliver.lock`));
  console.log('worktime: simultaneous delivery claims and killed-loop restart through the next command passed');
  prepareRelease();setTime('15:31');
  const block=path.join(root,'block-send');
  const claimed=spawn(process.execPath,[runner],{env:{...env,TEST_BLOCK:block},stdio:'ignore'});
  await until(()=>fs.existsSync(block));assert.equal(saved().heldRun.pid,claimed.pid);assert.equal(saved().held,undefined);
  claimed.kill('SIGKILL');await new Promise(r=>claimed.once('exit',r));
  fs.rmSync(block);await until(()=>saved().status==='working');module.carry();
  assert.equal(saved().heldRun,undefined);assert.equal(calls().filter(c=>c.args[0]==='send'&&c.args[1]==='worker').length,1);
  assert.match(calls().find(c=>c.args[2]?.includes('may not have started')).args[2],/Check status before starting it again/);
  console.log('worktime: killed after claim, no duplicate replay, durable uncertainty notice passed');

  const repo = path.join(root,'projects','blog'), tree = path.join(root,'trees','blog','one');
  const git = (...args) => { const r=spawnSync('git',['-c','user.name=Factory Test','-c','user.email=factory@example.invalid','-c','commit.gpgsign=false',...args],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);return r.stdout; };
  git('init','-q','-b','main',repo); fs.writeFileSync(path.join(repo,'page.txt'),'Page\n');git('-C',repo,'add','.');git('-C',repo,'commit','-q','-m','test: add page');
  git('-C',repo,'config','user.name','Factory Test');git('-C',repo,'config','user.email','factory@example.invalid');
  fs.rmSync(tree,{recursive:true,force:true});git('-C',repo,'worktree','add','-q',tree,'-b','factory/one','main');
  for (const [command,status,expected] of [['start','queued','working'],['review','submitted','review'],['rework','changes','working'],['sync','approved','working'],['submit','working','review']]) for (const alive of [true,false]) {
    reset([task(status)]);
    live(alive);
    change('blog',s=>s.tasks[0].notes='Fix the page');
    fs.writeFileSync(path.join(stateDir,'blog','one.report.md'),'Page checked.');
    fs.writeFileSync(path.join(tree,'.factory-report.md'),'Page checked.');
    if(command==='submit')fs.writeFileSync(path.join(tree,'page.txt'),'Page changed\n');
    ok(command,'one','--project','blog','--anyway');setTime('15:31');module.carry();
    assert.equal(saved().status,expected,command);
    assert.equal(saved().held,undefined);
  }
  // maxWorkers is checked on replay, after the command was accepted as held.
  reset([task(),{...task('working','busy'),terminal:'busy'}]);change('blog',s=>s.maxWorkers=1);
  ok('start','one','--project','blog');setTime('15:31');
  file(liveFile,{terminals:[{address:'boss',status:'idle',turn:1},{address:'busy',status:'working',turn:1}]});
  module.carry();assert.equal(saved().status,'queued');assert.match(calls().find(c=>c.args[0]==='send').args[2],/1 agents are already working/);
  console.log('worktime: every held task command replayed through real scratch Git worktrees; maxWorkers rechecked');

  for (const command of ['start','submit','review','rework','sync']) {
    const status={start:'queued',submit:'working',review:'submitted',rework:'changes',sync:'approved'}[command];
    reset([task(status)]); change('blog',s=>s.tasks[0].notes='Fix the page');
    fs.writeFileSync(path.join(tree,'.factory-report.md'),'Page checked.');
    fs.writeFileSync(path.join(stateDir,'blog','one.report.md'),'Page checked.');
    ok(command,'one','--project','blog','--anyway');setTime('15:31');
    ok(command,'one','--project','blog','--anyway');assert.equal(saved().held,undefined,command);
  }
  reset([task('approved')]);ok('sync','one','--project','blog');
  change('blog',s=>s.tasks[0].reviewed=git('-C',tree,'rev-parse','HEAD').trim());
  ok('merge','one','--project','blog','--no-check');assert.equal(saved().status,'done');assert.equal(saved().held,undefined);
  assert.doesNotMatch(ok('status','--project','blog'),/held until/);
  setTime('15:31');module.carry();assert.equal(calls().filter(c=>c.args[2]?.includes('Work hours released')).length,0);
  if(!fs.existsSync(tree))git('-C',repo,'worktree','add','-q',tree,'factory/one');
  console.log('worktime: manual task commands supersede held commands; merge cancels a held sync');

  reset([task('queued','one'),task('queued','two'),task('queued','three'),task('queued','zzz')]);
  change('blog',s=>{s.managers=[{id:'editor',terminal:'editorboss'}];for(const t of s.tasks){t.after=['zzz'];if(t.id!=='three')t.manager='editor';}});
  const editorEnv={...env,HC_TERMINAL_ID:'editorboss'};
  for(const id of ['one','two']) {
    const r=spawnSync(process.execPath,[source,'start',id,'--project','blog'],{env:editorEnv,encoding:'utf8'});
    assert.equal(r.status,0,r.stderr);assert.equal(read(stateFile('blog')).tasks.find(t=>t.id===id).held.manager,'editor');
  }
  ok('start','three','--project','blog');setTime('15:31');
  file(liveFile,{terminals:[{address:'boss',status:'idle',turn:1},{address:'editorboss',status:'idle',turn:1}]});
  module.carry();module.carry();
  const notices=calls().filter(c=>c.args[0]==='send'&&c.args[2]?.includes('Work hours released'));
  assert.equal(notices.length,2);
  const editorNotice=notices.find(c=>c.args[1]==='editorboss').args[2];
  assert.match(editorNotice,/one: start refused: one waits for zzz/);assert.match(editorNotice,/two: start refused: two waits for zzz/);
  assert.doesNotMatch(editorNotice,/three:/);assert.match(notices.find(c=>c.args[1]==='boss').args[2],/three: start refused/);
  reset();change('blog',s=>{s.managers=[{id:'editor',terminal:'editorboss'}];s.tasks[0].heldRun={manager:'editor',pid:2147483647,command:'start'};});
  file(liveFile,{terminals:[{address:'editorboss',status:'idle',turn:1}]});module.carry();
  assert.equal(calls().find(c=>c.args[2]?.includes('may not have started')).args[1],'editorboss');
  reset();change('blog',s=>s.workResults=['one: start refused: one waits for zzz.']);module.carry();
  assert.match(calls().find(c=>c.args[1]==='boss').args[2],/one: start refused/);
  reset();change('blog',s=>{
    s.managers=[{id:'editor',terminal:'editorboss'}];s.tasks[0].manager='editor';
    s.tasks[0].heldRun={manager:'editor',pid:2147483647,command:'start'};
    s.workResults=[{manager:'editor',text:'two: start refused: two waits for zzz.'}];
  });
  ok('retire','editor','--project','blog');module.carry();
  const inherited=calls().find(c=>c.args[2]?.includes('Work hours released'));
  assert.equal(inherited.args[1],'boss');assert.match(inherited.args[2],/two: start refused/);assert.match(inherited.args[2],/may not have started/);
  console.log('worktime: one summary per originating manager, including crash warnings');

  reset([task('working')]);
  change('blog',s=>{
    s.tasks[0].sessions={terminal:{terminal:'worker',cli:'claude',id:'cut',at:at('07:00')}};
    s.tasks[0].runs=[{role:'worker',model:'haiku',effort:'low'}];
  });
  const sessionDir=path.join(env.CLAUDE_CONFIG_DIR,'projects',fs.realpathSync(tree).replace(/[^a-zA-Z0-9]/g,'-'));
  fs.mkdirSync(sessionDir,{recursive:true});
  fs.writeFileSync(path.join(sessionDir,'cut.jsonl'),JSON.stringify({type:'system',content:'Usage limit reached',timestamp:new Date(at('07:00')).toISOString()})+'\n');
  for(let i=0;i<2;i++)ok('start','one','--project','blog','--anyway');
  assert.equal(calls().filter(c=>c.args[0]==='send').length,0);
  setTime('15:31');module.carry();
  assert.equal(calls().filter(c=>c.args[0]==='send'&&c.args[1]==='worker').length,1);
  assert.equal(saved().sessions.terminal.told,Date.now());assert.equal(read(stateFile('blog')).runs,0);
  reset();live(false);
  change('blog',s=>{s.managers=[{id:'editor',terminal:'editorboss'}];s.tasks[0].manager='editor';});
  const hired=spawnSync(process.execPath,[source,'start','one','--project','blog','--manager','editor'],{env:{...env,HC_TERMINAL_ID:'editorboss'},encoding:'utf8'});
  assert.equal(hired.status,0,hired.stderr);assert.equal(saved().held.manager,'editor');
  ok('retire','editor','--project','blog');setTime('15:31');module.carry();
  assert.equal(saved().held,undefined);assert.equal(saved().status,'working');
  console.log('worktime: live cut-off resume and held work inherited from a retired manager passed');

  reset(); setTime('06:00');
  assert.equal(module.projectStopAt('blog','five_hour'),40); assert.equal(module.projectStopAt('blog','seven_day'),70);
  assert.equal(module.projectStopAt('shop','five_hour'),80); assert.equal(module.projectStopAt('shop','seven_day'),90);
  setTime('05:29'); assert.equal(module.projectStopAt('blog','five_hour'),80);
  setTime('07:30'); assert.equal(module.projectStopAt('blog','five_hour'),80);
  setTime(Date.parse('2027-01-09T06:00:00+04:00')); assert.equal(module.projectStopAt('blog','five_hour'),80);
  setTime('06:00'); fs.mkdirSync(`${stateDir}-limits`);
  file(path.join(`${stateDir}-limits`,'reading.json'),{at:Date.now(),five_hour:{used_percentage:45,resets_at:at('10:00')/1000}});
  live(false);assert.equal(module.nextReset(read(stateFile('blog')),'manager'),at('07:30')+60_000);live();
  const refused=cli('start','one','--project','blog'); assert.notEqual(refused.status,0); assert.match(refused.stderr,/before-work limit ends 07:30/);
  assert.match(ok('limits','--project','blog'),/5h 40%, week 70%/);
  assert.match(cli('dig','Which page?','--project','blog').stderr,/before-work limit ends 07:30/);
  reset();ok('start','one','--project','blog');
  file(path.join(`${stateDir}-limits`,'reading.json'),{at:Date.now(),seven_day:{used_percentage:75,resets_at:(at('15:30')+86400000)/1000}});
  setTime('15:31');module.carry();assert.equal(saved().status,'queued');assert.match(calls().find(c=>c.args[0]==='send').args[2],/75%.*weekly limit/);
  fs.rmSync(path.join(`${stateDir}-limits`,'reading.json'));
  // Rework remains at 100%, even before work.
  prepareRelease(); setTime('06:00');
  file(path.join(`${stateDir}-limits`,'reading.json'),{at:Date.now(),five_hour:{used_percentage:85,resets_at:at('10:00')/1000},seven_day:{used_percentage:95,resets_at:(at('15:30')+86400000)/1000}});
  ok('rework','one','Fix it','--project','blog'); assert.equal(saved().status,'working');
  console.log('worktime: lower project limits, before boundaries and refusal time, rework 100% passed');

  for (const [key,value] of [['sector','missing'],['days',[0]],['from','25:00'],['to','06:00'],['zone','Nowhere/Here'],['others',{seven_day:101}],['others',{seven_day:70,before:{from:'08:00',five_hour:40}}]]) {
    file(configFile,{...config,work:{...config.work,[key]:value}}); const r=cli('config'); assert.notEqual(r.status,0); assert.match(r.stderr,/Cannot read/);
  }
  const missingSectors = {...config}; delete missingSectors.sectors; file(configFile,missingSectors);
  assert.match(cli('config').stderr,/Work sector must be an id from sectors/);
  file(configFile,config);
  file(path.join(root,'config.local.json'),{work:{others:{seven_day:60}}});
  assert.equal(JSON.parse(ok('config')).work.others.seven_day,60);
  fs.rmSync(path.join(root,'config.local.json'));
  console.log('worktime: invalid settings refused');

  {
  // Held mail is exercised through CLI storage and the same carry loop as the delivery process.
  const mail = () => read(stateFile('blog')).manager.mail ?? [];
  const typed = () => calls().filter(c => c.args[0] === 'send' && c.args[1] === 'boss').map(c => c.args[2]);
  const chat = (text) => ok('chat','--project','blog',text);
  reset([]);
  assert.equal(chat('first'), 'Waits until 15:30.\n');
  assert.equal(chat('same words'), 'Waits until 15:30.\n');
  assert.equal(chat('same words'), 'Waits until 15:30.\n');
  assert.equal(mail().length,3); assert(mail().every(m=>m.work)); assert.equal(typed().length,0);
  let ids = mail().map(m=>m.id);
  let visible = JSON.parse(ok('status','--all')).find(s=>s.project==='blog');
  assert.deepEqual(visible.chat.map(m=>m.held),ids);
  assert(read(homeFile).news.every(n=>n.includes('Waits until 15:30.')));
  setTime('08:02'); assert.doesNotMatch(ok('status','--project','blog'),/messages? waits?/);
  assert.equal(module.carry(),true);assert.equal(module.deliveryPause(),15_000);
  assert.match(ok('tell','--project','blog','agent notice'),/Sent/);
  assert.match(ok('send','blog','another notice'),/Sent/);
  assert.equal(typed().length,2);assert.deepEqual(mail().map(m=>m.id),ids);
  assert.equal(ok('home','send',ids[1]),'Sent.\n');
  assert.equal(typed().length,3);assert.match(typed()[2],/same words/);
  assert.deepEqual(mail().map(m=>m.id),[ids[0],ids[2]]);
  visible=JSON.parse(ok('status','--all')).find(s=>s.project==='blog');
  assert.deepEqual(visible.chat.map(m=>m.held),[ids[0],undefined,ids[2]]);
  const unchanged=fs.readFileSync(stateFile('blog'),'utf8');
  assert.match(ok('home','send',ids[1]),/already.*sent/);assert.match(ok('home','send','missing'),/No waiting message/);
  assert.equal(fs.readFileSync(stateFile('blog'),'utf8'),unchanged);
  ok('work','let','blog','Restore the page');module.carry();
  assert.equal(mail().length,0);assert.match(typed()[3],/first/);assert.match(typed()[4],/same words/);
  assert(JSON.parse(ok('status','--all')).find(s=>s.project==='blog').chat.every(m=>!m.held));
  console.log('heldmail: marking, mixed delivery, middle override, ID links, no-op repeats, let release and slow healthy wait passed');

  reset([]);assert.equal(ok('chat','--project','shop','Work page'),'Sent.\n');
  assert.equal(typed().length,1);assert.equal(read(stateFile('shop')).manager.mail.length,0);

  // A hold is decided at delivery, including mail stored outside work hours, and sent-file recovery.
  for (const gone of [false,true]) {
    reset([]);setTime('07:29');
    file(liveFile,{terminals:gone?[]:[{address:'boss',status:'blocked',turn:1}]});
    assert.match(chat('before hours'),/Stored/);assert.equal(mail()[0].work,true);
    setTime('07:30');assert.equal(module.carry(),true);assert.equal(typed().length,0);
    assert.equal(module.deliveryPause(),15_000);
    setTime('15:30');module.carry();
    assert.equal(mail().length,1);assert.equal(typed().length,0);live(false,true);module.carry();
    assert.equal(mail().length,0);assert.equal(typed().length,1);
  }
  reset([]);chat('blocked override');ids=mail().map(m=>m.id);
  file(liveFile,{terminals:[{address:'boss',status:'blocked',turn:1}]});
  assert.match(ok('home','send',ids[0]),/Stored/);assert.equal(mail()[0].anyway,true);
  setTime('15:30');module.carry();assert.equal(typed().length,0);
  assert.equal(JSON.parse(ok('status','--all')).find(s=>s.project==='blog').chat[0].held,ids[0]);
  live(false,true);module.carry();assert.equal(typed().length,1);
  assert.equal(JSON.parse(ok('status','--all')).find(s=>s.project==='blog').chat[0].held,undefined);

  reset([]);chat('already typed');
  fs.writeFileSync(`${stateDir}-sent-blog.manager`,mail()[0].id);
  module.carry();assert.equal(mail().length,0);assert.equal(typed().length,0);
  console.log('heldmail: hold begins/ends while blocked or absent; sent-file recovery never types twice passed');

  reset([]);change('blog',s=>s.question={text:'Which page?',at:1});
  assert.equal(ok('answer','--project','blog','The blog page'),'Waits until 15:30.\n');
  assert.equal(read(stateFile('blog')).question,null);assert.equal(mail()[0].work,true);
  const card='11111111-2222-3333-4444-555555555555', answers=path.join(root,'answers.json');
  file(answers,{page:{text:'Use the front page'}});
  change('blog',s=>s.chat.push({by:'manager',manager:'manager',at:2,text:'Choose a page',card,questions:[{id:'page',question:'Which page?'}]}));
  assert.equal(ok('home','answer',card,'--answers',answers),'Waits until 15:30.\n');
  assert(read(stateFile('blog')).chat.find(m=>m.card===card).answeredAt);
  assert.equal(mail().length,2);assert(mail().every(m=>m.work));
  assert.notEqual(cli('home','answer',card,'--answers',answers).status,0);
  assert.match(cli('withdraw',card).stderr,/Only the card's owner/);
  // Test a manager's withdrawal through a faithful process ancestry, rather than a claimed env id.
  const originalPs=fs.readFileSync(path.join(bin,'ps'),'utf8');
  executable('ps',`const a=process.argv.slice(2);if(a.includes('-axo')) console.log(process.ppid+' '+process.env.TEST_PARENT+' node\\n'+process.env.TEST_PARENT+' 1 claude');else console.log('factory jiyu deliver');`);
  file(liveFile,{terminals:[{address:'boss',status:'idle',turn:1,pid:process.pid,agentProgram:true}]});
  assert.match(cli('withdraw',card,'--project','blog').stderr,/No matching open card/);
  assert.notEqual(cli('home','send',mail()[0].id).status,0);
  file(liveFile,{terminals:[{address:'helper',status:'idle',turn:1,pid:process.pid,agentProgram:true}]});
  const unrelated=spawnSync(process.execPath,[source,'home','send',mail()[0].id],{env:{...env,HC_TERMINAL_ID:'helper'},encoding:'utf8',timeout:15_000});
  assert.notEqual(unrelated.status,0);assert.match(unrelated.stderr,/Only the person and Jiyu/);
  fs.writeFileSync(path.join(bin,'ps'),originalPs);live(false,true);
  setTime('15:30');module.carry();assert.equal(typed().length,2);
  console.log('heldmail: plain/card answers close immediately; answered-card withdrawal and manager send-now are refused passed');

  reset([]);chat('receipt');chat('override');ids=mail().map(m=>m.id);
  fs.writeFileSync(`${stateDir}-sent-blog.manager`,ids[0]);
  ok('home','send',ids[1]);assert.equal(mail().length,0);assert.equal(typed().length,1);assert.match(typed()[0],/override/);

  // Jiyu is exempt, both as recipient and as sender; accepting and new issues ring as usual.
  reset([]);file(path.join(stateDir,'jiyu.json'),{terminal:'jiyu',session:'test'});
  file(liveFile,{terminals:[{address:'jiyu',status:'idle',turn:1},{address:'boss',status:'idle',turn:1}]});
  ok('home','say','Hello Jiyu');module.carry();
  assert(calls().some(c=>c.args[0]==='send'&&c.args[1]==='jiyu'&&c.args[2].includes('Hello Jiyu')));
  ok('home','issue','Another blog page');module.carry();
  assert(calls().some(c=>c.args[0]==='send'&&c.args[1]==='jiyu'&&c.args[2].includes('Another blog page')));
  home(h=>h.issues[1].status='review');ok('home','accept','2');assert.equal(read(homeFile).issues[1].status,'waiting');
  const personPs=fs.readFileSync(path.join(bin,'ps'),'utf8');
  executable('ps',`const a=process.argv.slice(2);if(a.includes('-axo')) console.log(process.ppid+' '+process.env.TEST_PARENT+' node\\n'+process.env.TEST_PARENT+' 1 claude');else console.log('factory jiyu deliver');`);
  file(liveFile,{terminals:[{address:'jiyu',status:'idle',turn:1,pid:process.pid,agentProgram:true},{address:'boss',status:'idle',turn:1}]});
  const agentCli=(...args)=>spawnSync(process.execPath,[source,...args],{env:{...env,HC_TERMINAL_ID:'jiyu'},encoding:'utf8',timeout:15_000});
  assert.equal(agentCli('answer','--project','blog','From Jiyu').stdout,'Sent.\n');
  assert.equal(mail().length,0);assert.match(typed().at(-1),/^From Jiyu:/);
  fs.writeFileSync(path.join(bin,'ps'),personPs);chat('Let Jiyu send this');
  const jiyuMail=mail()[0].id;
  executable('ps',`const a=process.argv.slice(2);if(a.includes('-axo')) console.log(process.ppid+' '+process.env.TEST_PARENT+' node\\n'+process.env.TEST_PARENT+' 1 claude');else console.log('factory jiyu deliver');`);
  assert.equal(agentCli('home','send',jiyuMail).status,0);assert.equal(mail().length,0);
  fs.writeFileSync(path.join(bin,'ps'),personPs);fs.rmSync(path.join(stateDir,'jiyu.json'));
  console.log('heldmail: older sent receipt plus targeted override; Jiyu inbox, new/accepted issues, answers and send-now passed');

  // New handovers wait; every stop removes only the issue notice, preserving the person's chat.
  for(const action of ['hold','reject','done','complete','report','move']) {
    reset([]);home(h=>{h.issues[1].status='waiting';});change('blog',s=>s.handed=[]);
    assert.match(ok('home','hand','2','--project','blog','Build the blog'),/Waits until 15:30/);
    const notice=mail()[0];assert.equal(notice.work,true);assert.equal(notice.workIssue,2);
    assert.deepEqual(JSON.parse(ok('home')).issues.find(i=>i.id===2).held,[{project:'blog',manager:'manager',id:notice.id}]);
    chat('Keep these words');
    if(action==='reject')ok('home','hold','2');
    if(action==='move')ok('home','hand','2','--project','shop','Move the blog');
    else if(action==='report')ok('report','win','Blog finished','--issue','2','--project','blog');
    else ok('home',action,'2',...(action==='complete'?['Finished the blog']:[]));
    assert.equal(mail().some(m=>m.workIssue===2),false,action);
    assert.equal(mail().filter(m=>m.work).length,1,action);assert.match(mail().find(m=>m.work).text,/Keep these words/);
    assert.equal(JSON.parse(ok('home')).issues.find(i=>i.id===2).held,undefined,action);
    assert.equal(typed().length>0,action!=='report',action);assert.equal(typed().filter(t=>t.includes('there is new work')).length,action==='move'?1:0,action);
  }
  console.log('heldmail: handover notices, all stop transitions and movement cancel notices but preserve chat passed');

  // Mail retains the existing finished-project and retired-manager behavior.
  reset([]);change('blog',s=>s.status='finished');assert.equal(chat('finished project'),'Waits until 15:30.\n');
  setTime('15:30');module.carry();assert.equal(typed().length,1);
  reset([]);change('blog',s=>s.managers=[{id:'editor',title:'Editor',terminal:'editor',mail:[]}]);
  assert.equal(ok('chat','--project','blog','--manager','editor','For the editor'),'Waits until 15:30.\n');
  const editorMail=read(stateFile('blog')).managers[0].mail[0].id;
  ok('retire','editor','--project','blog');
  assert.equal(JSON.parse(ok('status','--all')).find(s=>s.project==='blog').chat[0].held,editorMail);
  setTime('15:30');module.carry();assert.equal(typed().length,1);assert.match(typed()[0],/retired since/);

  reset([]);chat('one');chat('two');chat('three');ids=mail().map(m=>m.id);
  const cliAsync=(...args)=>new Promise((resolve,reject)=>{const p=spawn(process.execPath,[source,...args],{env,stdio:'ignore'});p.on('error',reject);p.on('exit',c=>c===0?resolve():reject(new Error('CLI exit '+c)));});
  await Promise.all([cliAsync('home','send',ids[1]),cliAsync('home','send',ids[1])]);
  assert.equal(typed().length,1);assert.match(typed()[0],/two/);
  setTime('15:30');await Promise.all([runCarry(),runCarry()]);
  assert.equal(typed().length,3);assert.match(typed()[1],/one/);assert.match(typed()[2],/three/);

  // A message already inside hc send completes if work hours start during typing.
  reset([]);setTime('07:29');file(liveFile,{terminals:[{address:'boss',status:'blocked',turn:1}]});chat('in flight');live(false,true);
  const flight=spawn(process.execPath,[runner],{env:{...env,TEST_BLOCK:block,TEST_BLOCK_TERMINAL:'boss'},stdio:'ignore'});
  const flightExit=new Promise(r=>flight.once('exit',r));
  await until(()=>fs.existsSync(block));setTime('07:30');fs.rmSync(block);assert.equal(await flightExit,0);
  module.carry();assert.equal(typed().length,1);assert.equal(mail().length,0);

  // Kill/restart the actual delivery process while only mail is held.
  reset([]);chat('after restart');await until(()=>calls().some(c=>c.args[0]==='delivery-skipped'));
  fs.rmSync(`${stateDir}-deliver.lock`);
  const mailDelivery=spawn(process.execPath,[source,'jiyu','deliver'],{env,stdio:'ignore'});
  const mailExit=new Promise(r=>mailDelivery.once('exit',r));
  await until(()=>fs.existsSync(`${stateDir}-deliver.lock`)&&Number(fs.readFileSync(`${stateDir}-deliver.lock`,'utf8'))===mailDelivery.pid);
  mailDelivery.kill('SIGKILL');await mailExit;
  setTime('15:30');ok('status','--project','blog');await until(()=>mail().length===0);
  assert.equal(typed().length,1);await until(()=>!fs.existsSync(`${stateDir}-deliver.lock`));
  console.log('heldmail: finished/retired managers, simultaneous overrides/deliveries, in-flight boundary and real delivery restart passed');

  }
  reset(); const plain={...config}; delete plain.work; file(configFile,plain);
  assert.equal(JSON.parse(ok('home')).work,null);
  assert.equal(Object.hasOwn(JSON.parse(ok('status','--all'))[0],'held'),false);
  assert.match(ok('limits','--project','blog'),/5h 80%, week 90%/);
  if (fs.existsSync('.git')) {
  const baseline=spawnSync('git',['show','main:factory/factory.mjs'],{encoding:'utf8'});
  assert.equal(baseline.status,0,baseline.stderr);
  const before=path.join(root,'before.mjs');fs.writeFileSync(before,baseline.stdout);
  // Compare command output, actual typed text and public status without a work setting.
  for(const blocked of [false,true]) for(const args of [
    ['chat','--project','blog','A page'],['answer','--project','blog','The page'],
    ['tell','--project','blog','Notice'],['send','blog','Notice'],
    ['home','hand','2','--project','blog','Build the blog'],
    ['home','answer','11111111-2222-3333-4444-555555555555','--answers',path.join(root,'plain-answers.json')],
  ]) {
    const outcomes=[];
    for(const version of [before,source]) {
      reset([]);home(h=>h.issues[1].status='waiting');change('blog',s=>{
        s.handed=[];s.chat=[{by:'manager',manager:'manager',text:'Which page?',at:1,card:'11111111-2222-3333-4444-555555555555',questions:[{id:'page',question:'Which page?'}]}];
      });
      file(path.join(root,'plain-answers.json'),{page:{text:'The front page'}});
      if(blocked)file(liveFile,{terminals:[{address:'boss',status:'blocked',turn:1}]});
      const r=spawnSync(process.execPath,[version,...args],{env,encoding:'utf8',timeout:15_000});
      const status=spawnSync(process.execPath,[version,'status','--all'],{env,encoding:'utf8',timeout:15_000});
      outcomes.push({code:r.status,out:r.stdout,err:r.stderr,typed:calls().filter(c=>c.args[0]==='send').map(c=>c.args),
        status:JSON.parse(status.stdout.replace(/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}/g,'mail-id'))});
    }
    assert.deepEqual(outcomes[1],outcomes[0],`${blocked?'blocked':'ready'} ${args.join(' ')}`);
  }
  reset([]);
  for(const args of [['config'],['limits','--project','blog'],['status','--project','blog'],['status','--all'],['wait','--project','blog']]) {
    const old=spawnSync(process.execPath,[before,...args],{env,encoding:'utf8',timeout:15_000}), now=cli(...args);
    assert.equal(now.status,old.status);assert.equal(now.stdout,old.stdout,args.join(' '));assert.equal(now.stderr,old.stderr);
  }
  const oldHome=spawnSync(process.execPath,[before,'home'],{env,encoding:'utf8'});
  const newHome=JSON.parse(ok('home'));assert.equal(newHome.work,null);delete newHome.work;
  const baselineHome=JSON.parse(oldHome.stdout);delete baselineHome.work;assert.deepEqual(newHome,baselineHome);
  console.log('heldmail: absent setting matches main output and typed text; random mail IDs normalized in queued status');
  } else console.log('worktime: absent setting invariants passed; byte comparison needs Git history and runs in the checkout');
} finally {
  fs.rmSync(root,{recursive:true,force:true});
}
WORKTIME

node home/mods/factory-home/tests/projpage/projpage.mjs
