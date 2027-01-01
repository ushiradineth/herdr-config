import assert from 'node:assert/strict';
import { world, settle, command, click, byId, find, ROOT } from './world.mjs';
const { showAgent, chatInFront } = await import(`${ROOT}/factory-home/where.js`);
const W = await world();
const { theme } = await import('herdr');
assert.equal(W.stack,'project');
assert.equal(find(W.layout,'project-mode').active,'project-terminal');
assert.ok(!W.commands.some(name => ['pane.close','pane.swap','tab.close','terminal.kill'].includes(name)));
console.log('PASS reload: existing manager work tab gains composition without pane edits');
const shared = key => JSON.parse(W.shared.get(key) ?? 'null');
const mode = () => find(W.layout, 'project-mode').active;
const open = async id => { await command(`project/${id}`); await settle(); };
const swap = async () => {
  const node = byId(W.headerTree, 'terminal-chat-switch');
  assert.ok(node);
  await W.turn(() => node.handlers.on_click({}, W.status.cx));
  await settle(150);
};
const type = async (view, id, text) => W.turn(() => {
  const input = view.replies.get(id);
  assert.ok(input, `input ${id}`);
  input.set_value(text); input.changed(view.cx);
});
const report = name => console.log(`PASS ${name}`);

// Rule 2: both entry points use the project space; Home is not selected.
await W.turn(() => W.sidebar.openProject(W.spaces().find(s => s.id === 'sp-shop')));
await settle();
assert.equal(W.stack, 'project'); assert.equal(mode(), 'project-chat');
assert.equal(W.active.space, 'sp-shop'); assert.equal(chatInFront(), 'shop/manager');
assert.equal(W.sidebar.chatting(W.spaces().find(s => s.id === 'sp-shop')),true);
assert.ok(!byId(W.sidebar.navPart(theme(),false),'factory-home').styles.some(([name,[value]]) => name === 'bg' && value === 'selected'));
await W.turn(() => showAgent('m-blog')); await settle();
assert.equal(W.active.space, 'sp-blog'); assert.equal(shared('factory.project').chat, 'blog/manager');
report('rule 2: project name and manager row route to project chat');

// Rule 3: real chat renderer draws the same messages/input, beside an independent board.
await open('shop/manager');
assert.ok(byId(W.chatTree, 'home-thread-shop/manager'));
assert.ok(W.conversation.replies.get('shop/manager'));
const project = find(W.layout, 'project');
assert.deepEqual(project.children.map(n => n.id), ['project-left', 'project-right']);
assert.deepEqual(find(W.layout, 'project-left').children.map(n => n.id), ['project-header', 'project-mode']);
assert.equal(find(W.layout, 'project-right').border.width, 1);
assert.equal(find(W.layout, 'project-board').content.props.project, 'shop');
assert.ok(W.board.current()?.project === 'shop');
W.shared.set('factory.docs',JSON.stringify({proj:{active:'file',list:[{id:'file',name:'file'}]}}));
find(W.layout,'center-tabs').hidden = false;
await settle(150);
assert.equal(find(W.layout,'center-tabs').hidden,true);
W.shared.delete('factory.docs');
report('rule 3: shared managerChat, left-only header and full-height board');

// Rules 1 and 4: live, unsaved draft and the board instance survive both directions.
await type(W.conversation, 'shop/manager', 'half a message');
const board = W.board, mounts = W.boardMounts, closes = W.boardCloses;
const right = structuredClone(find(W.layout, 'project-right'));
const sources = structuredClone(W.tabs);
const from = W.commandArgs.length;
await swap(); assert.equal(mode(), 'project-terminal');
assert.equal(W.focused().pane, null); assert.equal(W.focused().terminal, 'm-shop');
await swap(); assert.equal(mode(), 'project-chat');
assert.equal(W.conversation.replies.get('shop/manager').value(), 'half a message');
assert.equal(W.board, board); assert.equal(W.boardMounts, mounts); assert.equal(W.boardCloses, closes);
assert.deepEqual(find(W.layout, 'project-right'), right);
assert.deepEqual(W.tabs, sources);
assert.ok(W.commandArgs.slice(from).every(([name,args]) => name === 'layout.select' && args.stack === 'project-mode' || name === 'pane.focus' && args.terminal === 'm-shop'));
report('rules 1, 4: draft retained; swap only selects left stack and focuses display');

// Rule 5: Cmd-W from Claude Code returns to chat, without a destructive command.
await swap();
const beforeClose = W.commandArgs.length;
await command('close'); await settle();
assert.equal(mode(), 'project-chat');
assert.ok(W.commandArgs.slice(beforeClose).every(([name]) => !['tab.close','pane.close','terminal.kill'].includes(name)));
assert.deepEqual(W.tabs, sources);
report('rule 5: Cmd-W keeps every terminal pane intact');

// Rule 6 and shared draft: Contacts stay on Home, its button opens project Claude Code.
await command('home'); await settle();
await click('home-contact-shop/manager'); await settle();
assert.equal(W.stack, 'work'); assert.equal(W.active.space, 'sp-jiyu');
assert.equal(W.home.open, 'shop/manager');
assert.equal(W.home.replies.get('shop/manager').value(), 'half a message');
await type(W.home, 'shop/manager', 'edited on Home');
await click('home-chat-terminal'); await settle();
assert.equal(W.stack, 'project'); assert.equal(mode(), 'project-terminal');
await swap(); assert.equal(W.conversation.replies.get('shop/manager').value(), 'edited on Home');
await command('home'); await settle(); await click('home-contact-jiyu'); await settle();
await click('home-chat-terminal'); await settle();
assert.equal(shared('factory.project').chat, 'jiyu'); assert.equal(mode(), 'project-terminal');
assert.equal(find(W.layout, 'project-right').active, 'project-home');
assert.equal(find(W.layout, 'project-home').content.mod, 'factory-home');
await command('close'); await settle();
assert.equal(W.stack, 'work'); assert.equal(W.home.open, 'jiyu');
assert.equal(find(W.layout, 'work-top'), undefined);
assert.deepEqual(find(W.layout,'work-panes').padding,[0,10]);
assert.deepEqual(find(W.layout,'work-gap'),{id:'work-gap',type:'row',size:{px:10},children:[]});
report('rule 6: Home contacts, terminal button and Jiyu left-only header');

// Rule 7: hired managers use project conversation; worker/plain routes stay terminal work.
await W.turn(() => showAgent('m-design')); await settle();
assert.equal(shared('factory.project').chat, 'shop/design'); assert.equal(mode(), 'project-chat');
W.terminals.push({address:'worker', state:'live', argv:['agent'], cwd:'/scratch/shop'});
W.tabs.worker = {space:'sp-shop', panes:[{pane:'WORKER',terminal:'worker'}],focus:'WORKER',zoomed:null};
await W.turn(() => showAgent('worker')); await settle();
assert.equal(W.stack, 'work'); assert.equal(W.focused().terminal, 'worker');
assert.equal(find(W.layout, 'work-panes').content.pane.header, undefined);
report('rule 7: hired manager page; workers and plain terminals have no header');

// Rule 8: notification actions match manager rows; actual markRead invokes factory home read.
await command('home/chat/shop/manager'); await settle();
assert.equal(W.stack, 'project'); assert.equal(chatInFront(), 'shop/manager');
const reads = W.calls.length;
W.conversation.markRead(); await settle(10);
assert.ok(W.calls.slice(reads).some(([,args]) => args.join(' ') === 'home read shop/manager'));
await swap(); assert.equal(chatInFront(), null);
const hiddenReads = W.calls.length; W.conversation.markRead();
assert.ok(!W.calls.slice(hiddenReads).some(([,args]) => args.join(' ') === 'home read shop/manager'));
report('rule 8: notification routing and visible-chat read ownership');

// Existing tabs need no board pane and stopped managers do not get restarted.
W.tabs.proj.panes = W.tabs.proj.panes.filter(p => p.mod !== 'factory-board');
await open('shop/manager'); assert.equal(W.board.current().project, 'shop');
assert.ok(!W.tabs.proj.panes.some(p => p.mod === 'factory-board'));
await open('shop/gone'); assert.equal(mode(), 'project-chat'); assert.equal(shared('factory.project').terminal, null);
await swap(); assert.equal(mode(), 'project-chat');
assert.ok(!W.calls.some(([cmd,args]) => cmd.endsWith('/factory') && args[0] === 'open'));
report('edge cases: missing board pane and manager not running');

// Open card state is retained on swaps and synchronized with the Home copy.
W.data.projects.find(p => p.project === 'shop').chat.push({manager:'manager',by:'manager',at:20,text:'',card:'shop-card',questions:[{id:'choice',question:'Which?',options:[{id:'a',label:'A'}]},{id:'text',question:'Why?'}]});
W.conversation.reload(W.conversation.cx); W.home.reload(W.home.cx); await settle();
await open('shop/manager');
const card = W.conversation.cards.get('shop-card');
await W.turn(() => { W.conversation.pickCard(card, card.message.questions[0], 'a', W.conversation.cx); W.conversation.moveCard(card, 1, W.conversation.cx); });
await W.turn(() => {card.inputs[1].set_value('a card draft'); card.inputs[1].changed(W.conversation.cx);});
await swap(); await swap();
assert.equal(W.conversation.cards.get('shop-card'),card); assert.equal(card.index,1);
assert.equal(card.inputs[1].value(),'a card draft');
await command('home'); await settle(); await click('home-contact-shop/manager'); await settle();
assert.equal(W.home.cards.get('shop-card').index,1); assert.equal(W.home.cards.get('shop-card').inputs[1].value(),'a card draft');
report('edge case: swap with open card and shared card draft');

// Two projects do not exchange drafts or terminal identities.
await open('blog/manager'); await type(W.conversation,'blog/manager','blog draft');
await open('shop/manager'); assert.equal(W.conversation.replies.get('shop/manager').value(),'edited on Home');
assert.equal(W.board.current().project,'shop');
await open('blog/manager'); assert.equal(W.conversation.replies.get('blog/manager').value(),'blog draft');
assert.equal(find(W.layout,'project-terminal').content.terminal,'m-blog'); assert.equal(W.board.current().project,'blog');
await W.conversation.saveDrafts();
const saved = JSON.parse(W.files.get('/scratch/app/data/factory-home/drafts.json'));
assert.equal(saved['shop/manager'],'edited on Home'); assert.equal(saved['blog/manager'],'blog draft');
report('edge case: two projects in turn and one persisted draft file');

// Sending from one surface must not clear a newer edit in the other, even before its next tick.
await command('home'); await settle(); await click('home-contact-shop/manager'); await settle();
await type(W.home,'shop/manager','send this');
const exec = W.exec;
let finish;
W.exec = (cmd,args,opts) => cmd.endsWith('/factory') && args[0] === 'chat' ? new Promise(resolve => { finish = resolve; }) : exec(cmd,args,opts);
await W.turn(() => W.home.replies.get('shop/manager').send(W.home.cx));
assert.ok(finish);
await W.turn(() => { const input = W.conversation.replies.get('shop/manager'); input.set_value('newer draft'); input.changed(W.conversation.cx); });
finish({code:0,stdout:'',stderr:''});
await settle(400);
assert.equal(W.conversation.drafts['shop/manager'],'newer draft');
assert.equal(W.home.replies.get('shop/manager').value(),'newer draft');
W.exec = exec;
report('race: completed send preserves a newer draft from the other surface');

// Closing/remounting Home leaves the project copy and its source terminal untouched.
await open('shop/manager');
const beforeReload = structuredClone(W.tabs);
await W.unmountHome(); W.mountHome(); await settle();
assert.equal(W.conversation.replies.get('shop/manager').value(),'newer draft');
assert.deepEqual(W.tabs,beforeReload);
assert.equal(W.keyboard,W.conversation.cards.get('shop-card').inputs[1]);
report('reload: existing panes and shared drafts survive Home remount');

// The canonical store merges edits made during its initial read and serializes overlapping saves.
const store = await import('../../drafts.js?store-proof');
const draftFile = '/scratch/app/data/factory-home/drafts.json';
let loaded;
W.files.set(draftFile, new Promise(resolve => { loaded = resolve; }));
const loading = store.loadDrafts();
store.drafts.texts['shop/manager'] = 'typed before loading'; store.drafts.edited.add('shop/manager');
loaded(JSON.stringify({'shop/manager':'older saved draft','blog/manager':'saved blog'}));
await loading;
assert.equal(store.drafts.texts['shop/manager'],'typed before loading');
assert.equal(store.drafts.texts['blog/manager'],'saved blog');
let releaseWrite, writes = 0, activeWrites = 0, maxWrites = 0;
W.exec = (cmd,args,opts) => {
  if(cmd !== '/bin/sh' || !args[1].includes('drafts')) return exec(cmd,args,opts);
  activeWrites++; maxWrites = Math.max(maxWrites,activeWrites); writes++;
  const gate = writes === 1 ? new Promise(resolve => { releaseWrite = resolve; }) : Promise.resolve();
  return gate.then(() => exec(cmd,args,opts)).finally(() => activeWrites--);
};
const saving = store.saveDrafts();
store.drafts.texts['blog/manager'] = 'edited during save';
assert.equal(store.saveDrafts(),saving);
releaseWrite(); await saving;
assert.equal(writes,2); assert.equal(maxWrites,1);
assert.equal(JSON.parse(W.files.get(draftFile))['blog/manager'],'edited during save');
W.exec = exec;
report('store: startup edits win and overlapping saves use one writer');

// A stopped lead with no source pane can still be read and answered without starting a process.
W.terminals.find(t => t.address === 'm-shop').state = 'exited';
W.tabs.proj.panes = W.tabs.proj.panes.filter(p => p.terminal !== 'm-shop');
W.tabs.proj.focus = W.tabs.proj.panes[0]?.pane;
await open('shop/manager');
assert.equal(mode(),'project-chat'); assert.equal(chatInFront(),'shop/manager');
assert.equal(shared('factory.project').terminal,null);
assert.equal(W.board.current().project,'shop');
await swap(); assert.equal(mode(),'project-chat');
assert.ok(!W.calls.some(([cmd,args]) => cmd.endsWith('/factory') && args[0] === 'open'));
report('edge case: stopped lead without a source pane still has a project chat and board');
