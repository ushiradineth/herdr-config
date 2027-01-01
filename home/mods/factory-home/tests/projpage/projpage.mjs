import assert from 'node:assert/strict';
import { world, settle, command, click, byId, find, texts, ROOT } from './world.mjs';
import { NODE } from './kit.mjs';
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
  const node = byId(W.headerTree, 'home-chat-terminal');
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
assert.ok(!byId(W.drawn(() => W.sidebar.navPart(theme(),false)),'factory-home').styles.some(([name,[value]]) => name === 'bg' && value === 'selected'));
await W.turn(() => showAgent('m-blog')); await settle();
assert.equal(W.active.space, 'sp-blog'); assert.equal(shared('factory.project').chat, 'blog/manager');
report('rule 2: project name and manager row route to project chat');

// Rule 3: real chat renderer draws the same messages/input, beside an independent board.
await open('shop/manager');
assert.ok(byId(W.chatTree, 'home-thread-shop/manager'));
assert.ok(W.conversation.replies.get('shop/manager'));
const project = find(W.layout, 'project-card');
assert.deepEqual(project.children.map(n => n.id), ['project-left', 'project-right']);
assert.deepEqual(find(W.layout, 'project-left').children.map(n => n.id), ['project-header', 'project-mode']);
assert.deepEqual(project.divider, {width:1,color:'border'});
assert.deepEqual(find(W.layout, 'project-board').content.props, {follow:true});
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
assert.ok(W.commandArgs.slice(from).every(([name,args]) => name === 'factory-status.swap-conversation' || name === 'layout.select' && args.stack === 'project-mode' || ['pane.focus','agent.focus'].includes(name) && args.terminal === 'm-shop'));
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
await open('shop/gone'); assert.equal(W.active.space,'sp-shop'); assert.equal(mode(), 'project-chat'); assert.equal((await import(`${ROOT}/factory-home/where.js`)).projectManager().terminal, null);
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
assert.deepEqual(find(W.layout,'project-terminal').content,{agent:'focused'}); assert.equal(W.board.current().project,'blog');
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
assert.equal(mode(),'project-chat'); assert.equal(chatInFront(),'shop/manager'); assert.equal(W.active.space,'sp-shop');
assert.equal((await import(`${ROOT}/factory-home/where.js`)).projectManager().terminal,null);
assert.equal(W.board.current().project,'shop');
await swap(); assert.equal(mode(),'project-chat');
assert.ok(!W.calls.some(([cmd,args]) => cmd.endsWith('/factory') && args[0] === 'open'));
report('edge case: stopped lead without a source pane still has a project chat and board');

// Review regressions use a fresh runtime with the same production modules.
{
  const { world, settle, command, byId, find, ROOT } = await import('./world.mjs');
  const { openDoc, closeDoc, projectManager } = await import(`${ROOT}/factory-home/where.js`);
  const { Tabs, Center } = await import(`${ROOT}/factory-changes/center.js`);
  const { NODE } = await import('./kit.mjs');
  const { walk } = await import('./world.mjs');
  const W = await world();
  const t = (await import('herdr')).theme();
  const shared = key => JSON.parse(W.shared.get(key) ?? 'null');
  const mode = () => shared('factory.project').mode;
  const open = async (id = 'shop/manager', terminal = false) => { await command(`${terminal ? 'code' : 'project'}/${id}`); await settle(); };
  const swap = async () => { await W.turn(() => byId(W.headerTree, 'home-chat-terminal').handlers.on_click({}, W.header.cx)); await settle(150); };

  // Guide contract: no runtime command can save private navigation into a layout.
  await open();
  const layoutContent = () => ['project-terminal','project-board','project-header'].map(id => find(W.layout,id).content);
  const fixed = structuredClone(layoutContent());
  const board = W.board;
  await open('blog/manager', true); await swap(); await open();
  assert.deepEqual(layoutContent(), fixed);
  assert.deepEqual(shared('factory.project'), {chat:'shop/manager',mode:'project-chat'});
  assert.equal(W.board, board); assert.equal(W.boardMounts,1); assert.equal(W.boardCloses,0);
  assert.ok(!W.commands.includes('layout.set'));
  console.log('PASS review 1: fixed public layout, shared runtime choice, one board mount across projects');

  // All three return paths preserve the selected project and the left mode.
  for (const terminal of [false,true]) for (const via of ['factory','sidebar','close','escape','strip']) {
    await open('shop/manager', terminal);
    const before = mode(), tab = W.focused().tab;
    if (via === 'factory' || via === 'sidebar') {
      if (via === 'factory') await command('factory');
      else await W.turn(() => byId(W.drawn(() => W.sidebar.navPart(t,false)),'factory-board').handlers.on_click());
      await settle(); if (terminal) W.agentChoice = 'm-blog'; await command('factory');
    }
    else {
      await W.turn(() => openDoc({id:'shop-file',kind:'file',title:'shop.txt'})); await settle(150);
      if (terminal) W.agentChoice = 'm-blog';
      if (via === 'close') await command('close');
      else if (via === 'strip') {
        const tabs = new Tabs(W.status.cx);
        await W.turn(() => byId(W.drawn(() => tabs.render()),'ct-terminal').handlers.on_click({click_count:1}));
      } else {
        const center = Object.create(Center.prototype);
        Object.assign(center,{sync(){},handle:W.status.cx.focus_handle(),draft:null,doc:null});
        const tree = W.drawn(() => center.render(W.status.cx));
        await W.turn(() => byId(tree,'factory-center').handlers.on_key_down({key:'escape'},W.status.cx));
      }
      if (via !== 'close') await W.turn(() => closeDoc('shop-file'));
    }
    await settle();
    assert.equal(W.stack,'project',`${via}/${before}`); assert.equal(mode(),before);
    if (terminal) assert.equal(W.focused().agent,'m-shop');
    assert.equal(shared('factory.project').chat,'shop/manager'); assert.equal(W.focused().tab,tab);
    await command('close'); await settle(); assert.equal(mode(),'project-chat');
  }
  console.log('PASS review 2: Factory, file close, Esc and file strip return in both modes');

  // Click a real issue row in the dashboard copy beside Jiyu's terminal.
  await open('jiyu',true);
  const dashboardTree = W.drawn(() => W.dashboard.render(W.dashboard.cx));
  const issue = byId(dashboardTree,'home-issue-7');
  assert.ok(issue?.handlers.on_click);
  await W.turn(() => issue.handlers.on_click({},W.dashboard.cx)); await settle();
  assert.equal(W.stack,'work'); assert.equal(W.home.open,7); assert.equal(W.home.shown().id,7);
  console.log('PASS review 3: dashboard issue click keeps the numeric issue id');

  // Status updates, rather than another navigation, replace the selected terminal.
  await open('shop/manager',true);
  const previous = W.terminals.find(t => t.address === 'm-shop'); previous.state = 'exited';
  W.terminals.push({...previous,address:'m-shop-new',state:'live',status:'blocked'});
  W.tabs.proj.panes.find(p => p.terminal === 'm-shop').terminal = 'm-shop-new';
  W.data.projects.find(p => p.project === 'shop').manager.terminal = 'm-shop-new';
  W.status.loadFactory(W.status.cx); await settle();
  assert.equal(projectManager().terminal,'m-shop-new'); assert.equal(W.focused().agent,'m-shop-new');
  let blockedDots = 0;
  walk(W.headerTree, n => { if (n.styles.some(([k,a]) => k === 'size' && a[0] === 6) && n.styles.some(([k,a]) => k === 'bg' && a[0] === 'blocked')) blockedDots++; });
  assert.equal(blockedDots,1);
  const header = byId(W.headerTree,'home-chat-terminal');
  assert.ok(header.styles.some(([key,args]) => key === 'tooltip' && args[0].includes('Needs permission')));
  await swap(); await swap(); assert.equal(W.focused().terminal,'m-shop-new');
  await open('shop/gone');
  assert.ok(byId(W.headerTree,'home-chat-terminal').styles.some(([key,args]) => key === 'tooltip' && args[0].includes('Not running')));
  W.terminals.push({address:'m-gone-new',state:'live',status:'idle',argv:['agent'],cwd:'/scratch/shop'});
  W.tabs.gone = {space:'sp-shop',panes:[{pane:'G',terminal:'m-gone-new'}],focus:'G',zoomed:null};
  W.data.projects.find(p => p.project === 'shop').managers.find(m => m.id === 'gone').terminal = 'm-gone-new';
  W.status.loadFactory(W.status.cx); await settle();
  await swap(); assert.equal(mode(),'project-terminal'); assert.equal(W.focused().terminal,'m-gone-new');
  console.log('PASS review 4: running restart, stopped start, live status dot and tooltip');

  // A foreign selection is corrected once; a refused command is never retried in a loop.
  W.agentChoice = 'm-blog'; await settle(150);
  assert.equal(W.focused().agent,'m-gone-new'); await settle(150);
  W.refuseAgentFocus = true; W.agentChoice = 'm-blog';
  const start = W.commandArgs.length; await settle(1000);
  assert.equal(W.commandArgs.slice(start).filter(([name]) => name === 'agent.focus').length,1);
  W.refuseAgentFocus = false; W.agentChoice = 'm-gone-new'; await settle(150);
  console.log('PASS selection: foreign agent corrected once without a retry loop');

  // A live terminal with no agent status must use its existing tab.
  await open('shop/manager');
  W.terminals.find(t => t.address === 'm-shop-new').status = null;
  await swap(); assert.equal(W.stack,'work'); assert.equal(W.focused().terminal,'m-shop-new');
  assert.ok(!W.commandArgs.slice(start).some(([name]) => ['pane.swap','pane.close','terminal.kill','tab.close'].includes(name)));
  console.log('PASS fallback: non-agent manager uses its existing terminal tab');

  // Frame and header metrics match Home's card and first header row.
  const page = find(W.layout,'project'), card = find(W.layout,'project-card');
  assert.deepEqual(page.padding,find(W.layout,'work-panes').padding);
  assert.deepEqual(find(W.layout,'project-gap').size,find(W.layout,'work-gap').size);
  assert.deepEqual(card.border,find(W.layout,'work-panes').content.pane.border);
  assert.equal(card.radius,find(W.layout,'work-panes').content.pane.radius);
  assert.deepEqual(card.divider,{width:1,color:'border'});
  assert.equal(find(W.layout,'project-header').size.px,58);
  await open();
  const homeHeader = W.drawn(() => W.home.managerHeader(t,projectManager()));
  const signature = el => {
    if (!el?.[NODE]) return el;
    const n = el[NODE];
    return {type:n.type,arg:n.arg,id:n.id,styles:n.styles.filter(([key]) => key !== 'hover'),children:n.children.filter(c => c?.[NODE]?.id !== 'home-close').map(signature)};
  };
  assert.deepEqual(signature(homeHeader),signature(W.headerTree[NODE].children[0]));
  console.log('PASS frame: Home inset, border, radius and shared header metrics');

  // A reload can retain the old page selection; adopt it without touching a source pane.
  await open('blog/manager', true);
  const tabsBefore = structuredClone(W.tabs);
  W.shared.set('factory.project',JSON.stringify({chat:'blog/manager',terminal:'stale'}));
  W.agentChoice = 'm-gone-new'; await settle(300);
  assert.deepEqual(shared('factory.project'),{chat:'blog/manager',mode:'project-terminal'});
  assert.equal(W.focused().agent,'m-blog'); assert.deepEqual(W.tabs,tabsBefore);
  find(W.layout,'project-mode').active = 'project-chat'; await settle(300);
  assert.equal(find(W.layout,'project-mode').active,'project-terminal');
  assert.deepEqual(W.tabs,tabsBefore);
  console.log('PASS reload: old shared selection adopts fixed agent block without pane edits');

  // Opening Home or a worker while a file is visible is navigation, not return-to-project.
  await open('jiyu',true);
  await W.turn(() => openDoc({id:'shop-file',kind:'file',title:'shop.txt'})); await settle(150);
  await command('contact/shop/manager'); await settle();
  assert.equal(W.stack,'work'); assert.equal(W.home.open,'shop/manager');
  await W.turn(() => closeDoc('shop-file'));
  await open();
  await W.turn(() => openDoc({id:'shop-file',kind:'file',title:'shop.txt'})); await settle(150);
  W.terminals.push({address:'worker',state:'live',status:'idle',argv:['agent'],cwd:'/scratch/shop'});
  W.tabs.proj.panes.push({pane:'WORK',terminal:'worker'});
  await W.turn(() => showAgent('worker')); await settle();
  assert.equal(W.stack,'work'); assert.equal(W.focused().terminal,'worker');
  console.log('PASS navigation: Home and worker entry from viewer choose their requested surface');

}

// Picture and palette review regressions use the real renderers and paste path.
{
  const { walk } = await import('./world.mjs');
  const Palette = (await import(`${ROOT}/factory-palette/main.js`)).default;
  const W = await world();
  const open = async () => { await command('project/shop/manager'); await settle(); };
  const path = '/scratch/home/.local/state/factory/images/123.png';
  await open();
  const board = W.board, right = structuredClone(find(W.layout,'project-right'));
  W.data.projects.find(p => p.project === 'shop').chat.push({manager:'manager',by:'manager',at:60,text:path});
  W.conversation.reload(W.conversation.cx); W.home.reload(W.home.cx); await settle();
  await W.turn(() => { for (const view of [W.conversation,W.home]) view.previews.set(path,{file:'pictures/shop.png',w:800,h:600}); });
  let pictureId;
  walk(W.chatTree,n => { if (n.id?.startsWith('home-pill-shop/manager-')) pictureId = n.id; });
  const picture = byId(W.chatTree,pictureId);
  assert.ok(picture?.handlers.on_click,`message picture ${pictureId}`);
  await W.turn(() => picture.handlers.on_click({},W.conversation.cx));
  assert.ok(byId(W.chatTree,'home-full'),'project chat displays the enlarged picture');
  assert.equal(W.board,board); assert.deepEqual(find(W.layout,'project-right'),right);
  await W.turn(() => byId(W.chatTree,'home-full').handlers.on_click({},W.conversation.cx));
  assert.ok(!byId(W.chatTree,'home-full'));
  await W.turn(() => byId(W.chatTree,pictureId).handlers.on_click({},W.conversation.cx));
  await command('close'); await settle(150);
  assert.equal(W.conversation.full,null); assert.ok(!byId(W.chatTree,'home-full'));
  assert.equal(find(W.layout,'project-mode').active,'project-chat');
  assert.equal(W.stack,'project'); assert.equal(W.board,board); assert.deepEqual(find(W.layout,'project-right'),right);
  await W.turn(() => byId(W.chatTree,pictureId).handlers.on_click({},W.conversation.cx));
  await command('project/blog/manager'); await settle();
  assert.equal(W.conversation.full,null); assert.ok(byId(W.chatTree,'home-thread-blog/manager'));
  await open();
  console.log('PASS picture preview: project message opens, click/Cmd-W close it, board stays fixed');

  // A clipboard write stays pending through several of the other copy's sync ticks.
  W.data.projects.find(p => p.project === 'shop').chat.push({manager:'manager',by:'manager',at:61,text:'',card:'picture-card',questions:[{id:'detail',question:'Which picture?'}]});
  W.conversation.reload(W.conversation.cx); W.home.reload(W.home.cx); await settle();
  const exec = W.exec;
  let finish, savingPath;
  W.exec = (cmd,args,opts) => {
    if (cmd === '/bin/sh' && args[1].includes('osascript')) {
      savingPath = args[4];
      return new Promise(resolve => { finish = () => { W.files.set(savingPath,'picture'); resolve({code:0,stdout:savingPath,stderr:''}); }; });
    }
    if (cmd === '/bin/sh' && args[1].includes('pixelWidth')) {
      W.calls.push([cmd,args]);
      const made = [];
      for (let i = 4; i < args.length; i += 2) if (W.files.has(args[i+1])) made.push(`${args[i]} 800 600`);
      return Promise.resolve({code:0,stdout:made.join('\n'),stderr:''});
    }
    if (cmd === '/bin/test') {
      W.calls.push([cmd,args]);
      return new Promise(resolve => W.home.cx.timer.after(5, () => resolve({code:W.files.has(args[1]) ? 0 : 1,stdout:'',stderr:''})));
    }
    return exec(cmd,args,opts);
  };
  for (const card of [false,true]) for (const [from,to] of [[W.conversation,W.home],[W.home,W.conversation]]) for (const otherCopy of [false,true]) {
    const source = card ? from.cards.get('picture-card').inputs[0] : from.replies.get('shop/manager');
    const target = card ? to.cards.get('picture-card').inputs[0] : to.replies.get('shop/manager');
    await W.turn(() => { source.set_value('shop '); source.changed(from.cx); });
    await settle(150);
    await W.turn(() => source.handlers.paste_other({},from.cx));
    assert.ok(finish); assert.equal(source.value(),'shop [Image]');
    await settle(500);
    await W.turn(() => { from.preview(from.cx); to.preview(to.cx); });
    assert.ok(!W.files.has(savingPath));
    assert.ok(!W.calls.some(([cmd,args]) => cmd === '/bin/test' && args[1] === savingPath),'lookup waits for the clipboard write');
    assert.ok(!from.previews.has(savingPath)); assert.ok(!to.previews.has(savingPath));
    await W.turn(() => {
      const input = otherCopy ? target : source, view = otherCopy ? to : from;
      input.set_selected_range({start:input.value().length,end:input.value().length}); input.replace(' at the door'); input.changed(view.cx); finish();
    });
    await settle(10);
    const latest = card ? JSON.parse(from.drafts['card/picture-card']).answers.detail.text : from.drafts['shop/manager'];
    assert.equal(latest,`shop ${savingPath} at the door`,'late lookup must retain typing before the next sync tick');
    await settle(300);
    assert.equal(source.value(),'shop [Image] at the door'); assert.equal(target.value(),'shop [Image] at the door');
    for (const input of [source,target]) {
      assert.equal(input.tokens().length,1); assert.equal(input.tokens()[0].token.id,savingPath);
    }
    assert.ok(from.previews.has(savingPath)); assert.ok(to.previews.has(savingPath));
    const saved = card ? JSON.parse(from.drafts['card/picture-card']).answers.detail.text : from.drafts['shop/manager'];
    assert.equal(saved,`shop ${savingPath} at the door`);
    assert.ok(!saved.includes('[Image]'));
  }
  console.log('PASS picture drafts: slow save becomes tokens on both surfaces, messages/cards in both directions');

  // Each question of one card has its own picture; a refresh for either must keep the other's marker.
  W.data.projects.find(p => p.project === 'shop').chat.push({manager:'manager',by:'manager',at:62,text:'',card:'two-pictures',questions:[{id:'front',question:'Front?'},{id:'back',question:'Back?'}]});
  W.conversation.reload(W.conversation.cx); W.home.reload(W.home.cx); await settle();
  for (const [from,to] of [[W.conversation,W.home],[W.home,W.conversation]]) {
    const boxes = view => view.cards.get('two-pictures').inputs;
    await W.turn(() => { for (const box of boxes(from)) { box.set_value(''); box.changed(from.cx); } });
    await settle(300);
    const paths = [];
    const paste = async i => {
      await W.turn(() => boxes(from)[i].handlers.paste_other({},from.cx));
      paths.push(savingPath);
    };
    await paste(0); await W.turn(() => finish()); await settle(300);
    await paste(1);
    await settle(500); // the other copy takes the draft and waits for the picture's file
    await W.turn(() => { const box = boxes(from)[1]; box.set_selected_range({start:box.value().length,end:box.value().length}); box.replace(' at the door'); box.changed(from.cx); finish(); });
    await settle(3000);
    for (const view of [from,to]) {
      assert.deepEqual(boxes(view).map(box => box.value()),['[Image]','[Image] at the door']);
      assert.deepEqual(boxes(view).map(box => box.tokens().map(({token}) => token.id)),paths.map(x => [x]));
    }
    const saved = JSON.parse(from.drafts['card/two-pictures']).answers;
    assert.deepEqual([saved.front.text,saved.back.text],[paths[0],`${paths[1]} at the door`]);
  }
  W.exec = exec;
  console.log('PASS card pictures: a refresh restores the markers of every question, from either surface');

  const palette = new Palette(); palette.input = {value:() => ''};
  await W.turn(() => palette.go(palette.items().find(x => x.id === 'project-sp-shop'))); await settle();
  assert.equal(W.stack,'project'); assert.equal(find(W.layout,'project-mode').active,'project-chat');
  assert.equal(JSON.parse(W.shared.get('factory.project')).chat,'shop/manager');
  W.tabs.other = {space:'sp-other',panes:[{pane:'O',terminal:'shell'}],focus:'O',zoomed:null};
  W.tabIn['sp-other'] = 'other';
  await W.turn(() => palette.go(palette.items().find(x => x.id === 'project-sp-other'))); await settle();
  assert.equal(W.active.space,'sp-other'); assert.equal(W.stack,'work');
  await W.turn(() => palette.go(palette.items().find(x => x.id === 'project-sp-jiyu'))); await settle();
  assert.equal(W.active.space,'sp-jiyu'); assert.equal(W.stack,'work');
  console.log('PASS palette: project names open project chat, ordinary spaces keep existing routing');
}

// The mounted follow board forgets project-specific state; the Factory page retains its controls.
{
  const Board = (await import(`${ROOT}/factory-board/main.js`)).default;
  const W = await world();
  const open = async name => { await command(`project/${name}/manager`); await settle(150); };
  const board = W.board, mounts = W.boardMounts;
  for (const project of W.data.projects) {
    project.workspace = `/scratch/${project.project}`;
    project.tasks = [{id:'ui',title:'UI',status:'working',terminal:`worker-${project.project}`,since:1,after:[],spec:'UI brief'}];
    project.question = {text:`${project.project} question`};
    W.terminals.push({address:`worker-${project.project}`,state:'live',status:'working'});
    W.files.set(`/scratch/${project.project}/ui/.factory-report.md`,`${project.project} report`);
  }
  board.reload(board.cx); await settle(150); await open('shop');
  await W.turn(() => board.pick('ui',board.cx));
  assert.equal(board.report,'shop report');
  await W.turn(() => {
    board.message.set_value('shop only: drop the price table'); board.to='design';
    board.tab='review'; board.armed='stop-all'; board.archived=true; board.error='shop error'; board.creating=true;
  });
  // A redraw that arrives before the reset shows nothing of the project before, and writes nothing.
  const chosen = W.shared.get('factory.project');
  W.shared.set('factory.project',JSON.stringify({chat:'blog/manager',mode:'project-chat'}));
  W.draw();
  assert.equal(board.followed,'shop'); assert.equal(board.picked,'ui'); assert.equal(board.error,'shop error');
  const { NODE } = await import('./kit.mjs');
  assert.deepEqual(texts(W.boardTree[NODE]),['blog']);
  for (const id of ['task-details','columns','archived']) assert.ok(!byId(W.boardTree,id),`stale board shows ${id}`);
  W.shared.set('factory.project',chosen);
  await open('blog');
  await W.turn(() => board.message.handlers.submit({},board.cx));
  assert.ok(!W.calls.some(([cmd,args]) => cmd.endsWith('/factory') && args[0] === 'tell'));
  assert.equal(board.picked,null); assert.equal(board.report,null); assert.equal(board.tab,null);
  assert.equal(board.armed,null); assert.equal(board.to,'manager'); assert.equal(board.archived,false);
  assert.equal(board.error,''); assert.equal(board.creating,false);
  await W.turn(() => board.pick('ui',board.cx)); assert.equal(board.report,'blog report');
  await open('shop'); assert.equal(board.picked,null); assert.equal(board.report,null);
  assert.equal(W.board,board); assert.equal(W.boardMounts,mounts); assert.equal(W.boardCloses,0);
  assert.ok(!byId(W.boardTree,'send')); assert.ok(!byId(W.boardTree,'stop-all'));
  assert.ok(!byId(W.boardTree,'question-manager'));
  console.log('PASS follow board: reset on project switch and return, no recipient/report leaks, block stays mounted');

  // A report and a command can complete after switching away and back to the same project/task.
  const originalRead = W.readFile;
  let finishReport;
  W.readFile = path => path === '/scratch/shop/ui/.factory-report.md' ? new Promise(resolve => { finishReport=resolve; }) : W.files.get(path) ?? null;
  await W.turn(() => board.pick('ui',board.cx)); assert.ok(finishReport);
  await open('blog'); await open('shop');
  W.readFile = originalRead;
  await W.turn(() => board.pick('ui',board.cx)); assert.equal(board.report,'shop report');
  await W.turn(() => finishReport('old shop report')); await settle(10);
  assert.equal(board.report,'shop report');
  const exec = W.exec; let finishCommand, callbacks=0;
  W.exec = (cmd,args,options) => cmd.endsWith('/factory') && args[0] === 'stop' ? new Promise(resolve => {finishCommand=resolve;}) : exec(cmd,args,options);
  await W.turn(() => board.act(['stop','ui','--project','shop'],board.cx,() => { callbacks++; board.error='old command'; }));
  assert.ok(finishCommand); await open('blog'); await open('shop');
  await W.turn(() => finishCommand({code:0,stdout:'',stderr:''})); await settle(10);
  assert.equal(callbacks,0); assert.equal(board.error,''); assert.equal(board.busy,false);
  const completions=[];
  W.exec = (cmd,args,options) => cmd.endsWith('/factory') && args[0] === 'stop' ? new Promise((resolve,reject) => completions.push({resolve,reject})) : exec(cmd,args,options);
  await W.turn(() => board.act(['stop','ui','--project','shop'],board.cx));
  await open('blog');
  await W.turn(() => board.act(['stop','ui','--project','blog'],board.cx));
  assert.equal(completions.length,2);
  await W.turn(() => completions[0].reject(new Error('shop failure'))); await settle(10);
  assert.equal(board.error,''); assert.equal(board.busy,true);
  await W.turn(() => completions[1].resolve({code:0,stdout:'',stderr:''})); await settle(10);
  assert.equal(board.busy,false); await open('shop');
  W.exec=exec;
  console.log('PASS follow board: late command/report success and failure cannot alter another project or its pending command');

  // Mounting the board can race with the first project selection.
  let finishStatus, firstStatus=true;
  W.exec = (cmd,args,options) => {
    if (firstStatus && cmd.endsWith('/factory') && args[0] === 'status') {
      firstStatus=false;
      return new Promise(resolve => {finishStatus=resolve;});
    }
    return exec(cmd,args,options);
  };
  const mounting = W.mount(Board,{follow:true});
  assert.ok(finishStatus); await open('blog');
  await W.turn(() => finishStatus({code:0,stdout:JSON.stringify(W.data.projects),stderr:''})); await settle(10);
  assert.equal(mounting.current()?.project,'blog');
  W.exec=exec;
  console.log('PASS follow board: initial status lookup survives a project change without waiting for the next refresh');

  const page = W.mount(Board,{page:true}); await settle(1200);
  assert.equal(W.badge,'2'); // both projects have a question
  page.shown='shop';
  let tree; await W.turn(() => { W.part={page:true}; tree=W.drawn(() => page.render(page.cx)); W.part={}; });
  assert.ok(byId(tree,'send')); assert.ok(byId(tree,'stop-all'));
  assert.equal(byId(tree,'question-manager').arg,'shop question');
  page.to='design'; page.message.set_value('shop only');
  await W.turn(() => page.sendMessage(page.cx)); await settle(10);
  assert.ok(W.calls.some(([cmd,args]) => cmd.endsWith('/factory') && JSON.stringify(args) === JSON.stringify(['tell','--project','shop','--manager','design','--','shop only'])));
  assert.equal(page.message.value(),'');
  console.log('PASS Factory page: questions, message row, recipient selection and Stop all agents preserved');
}

// What the real app does: a copy's props come only from props(), and a selection takes effect after the call.
{
  const W = await world();
  const { byId, find } = await import('./world.mjs');
  const shared = key => JSON.parse(W.shared.get(key) ?? 'null');
  const open = async (verb, id) => { await command(`${verb}/${id}`); await settle(); };
  await open('project', 'shop/manager');
  assert.ok(byId(W.headerTree, 'home-chat-terminal'));
  for (const tree of [W.headerTree, W.chatTree]) assert.ok(!byId(tree, 'factory-home'), 'a part drew the whole of Home');
  assert.ok(!byId(W.drawn(() => W.dashboard.render(W.dashboard.cx)), 'home-thread-shop/manager'));
  assert.equal(W.board.follow, true);
  assert.ok(!byId(W.boardTree, 'send'), 'the follow board drew the message row');
  // The conversation surface fills its column: the message box gets the whole width, as on Home.
  const surface = W.chatTree[NODE];
  assert.equal(surface.type, 'h_flex');
  assert.ok(surface.styles.some(([name]) => name === 'size_full'), 'conversation root is not full size');
  const column = surface.children[0][NODE];
  assert.ok(column.styles.some(([name]) => name === 'flex_1') && column.styles.some(([name, [px]]) => name === 'min_w' && px === 0));
  console.log('PASS parts: header, conversation, dashboard and follow board draw from their layout props');
  console.log('PASS conversation surface: root fills the column, message box gets its width');

  const shows = (id, mode) => {
    const project = id.split('/')[0];
    assert.equal(W.stack, 'project', `${mode} ${id}`);
    assert.equal(W.active.space, `sp-${project}`);
    assert.equal(W.focused().tab, project === 'shop' ? 'proj' : 'blog');
    assert.equal(find(W.layout, 'project-mode').active, mode);
    assert.equal(shared('factory.project').chat, id);
    assert.equal(W.board.current().project, project);
    if (mode === 'project-terminal') assert.equal(W.focused().agent, `m-${project}`);
  };
  for (const [verb, mode] of [['project', 'project-chat'], ['code', 'project-terminal']]) {
    for (const id of ['shop/manager', 'blog/manager', 'shop/manager', 'blog/manager', 'blog/manager']) {
      const from = W.commandArgs.length;
      await open(verb, id);
      shows(id, mode);
      assert.ok(!W.commandArgs.slice(from).some(([name, args]) => name === 'layout.select' && args.child === 'work'), `left the page for ${id}`);
    }
  }
  console.log('PASS late selects: two projects in turn and back, and one twice, in chat and Claude Code');

  // The person picks another tab once the page is there.
  W.active.space = 'sp-shop'; W.tabIn['sp-shop'] = 'design';
  await settle();
  assert.equal(W.stack, 'work'); assert.equal(W.focused().tab, 'design');
  console.log('PASS late selects: a tab picked after arriving still leaves the page');

  // The wanted tab goes before it is reached.
  await open('project', 'shop/manager');
  const blog = W.tabs.blog;
  await W.turn(() => W.pending.push(['factory-status.project/blog/manager']));
  assert.ok(W.late.length, 'the selects are still on their way');
  delete W.tabs.blog;
  W.late.splice(0, W.late.length, ...W.late.filter(([name, args]) => name !== 'tab.select' && args.id !== 'sp-blog'));
  const from = W.commandArgs.length;
  await settle();
  assert.equal(W.stack, 'project');
  assert.ok(W.commandArgs.length - from < 10, 'commands repeat');
  W.tabs.blog = blog;
  W.active.space = 'sp-shop'; W.tabIn['sp-shop'] = 'design';
  await settle();
  assert.equal(W.stack, 'work'); assert.equal(W.focused().tab, 'design');
  console.log('PASS late selects: a wanted tab closed on the way loops nothing, and leaving still works');
}

// One click reaches the other project, from chat or Claude Code into either: whether Herdr selects after the
// call, or moves the focus during it. Focusing an agent brings its tab back.
{
  const W = await world();
  const { find } = await import('./world.mjs');
  const shared = key => JSON.parse(W.shared.get(key) ?? 'null');
  const projects = [{ space: 'sp-shop', tab: 'proj', chat: 'shop/manager', agent: 'm-shop' }, { space: 'sp-blog', tab: 'blog', chat: 'blog/manager', agent: 'm-blog' }];
  // The chat opens from the project's row, Claude Code from its terminal button.
  const click = async (to, mode) => {
    if (mode === 'project-chat') await W.turn(() => W.sidebar.openProject(W.spaces().find(s => s.id === to.space)));
    else await command(`code/${to.chat}`);
    await settle();
  };
  const modes = ['project-chat', 'project-terminal'], failed = [];
  for (const eager of [false, true]) for (const from of modes) for (const into of modes) for (const [a, b] of [projects, [...projects].reverse()]) {
    W.eager = false;
    await click(a, from);
    W.eager = eager;
    await click(b, into);
    const got = { stack: W.stack, space: W.active.space, tab: W.focused().tab, mode: find(W.layout, 'project-mode').active, chat: shared('factory.project').chat, agent: into === 'project-terminal' ? W.focused().agent : b.agent };
    const want = { stack: 'project', space: b.space, tab: b.tab, mode: into, chat: b.chat, agent: b.agent };
    if (JSON.stringify(got) !== JSON.stringify(want)) failed.push(`${eager ? 'eager' : 'late'} ${a.chat} ${from} -> ${b.chat} ${into}: ${JSON.stringify(got)}`);
  }
  assert.deepEqual(failed, []);
  console.log('PASS one click: every pair of chat, Claude Code and two projects ends on the wanted tab');
}

// A drawing of the sidebar reads each of Herdr's lists once at most: every read copies all terminals with
// their arguments, and Herdr stops a drawing that takes too long.
{
  const Sidebar = (await import(`${ROOT}/factory-sidebar/main.js`)).default;
  globalThis.localStorage ??= { getItem: () => null, setItem() {} };
  const W = await world();
  const { find } = await import('./world.mjs');
  await command('project/shop/manager'); await settle();
  const prompt = 'x'.repeat(30_000);
  for (let i = W.terminals.length; i < 45; i++) {
    const address = `t${i}`, paned = i % 3 === 0;
    W.terminals.push({ address, state: 'live', status: 'idle', argv: ['agent', prompt], cwd: '/scratch/shop', parent: i % 3 === 1 ? 'm-shop' : null, program: { name: 'OpenCode' } });
    if (paned) W.tabs[`tab-${i}`] = { space: `sp-${i % 5}`, panes: [{ pane: `p${i}`, terminal: address }], focus: `p${i}`, zoomed: null };
  }
  for (const t of W.terminals) t.argv = [...t.argv, prompt];
  // A lead without its board has a button for it.
  W.tabs.blog.panes = W.tabs.blog.panes.filter(p => p.mod !== 'factory-board');
  // The stand-in's sleep returns at once, so the Life row's repeating look for its command must not answer.
  const exec = W.exec;
  W.exec = (cmd, ...rest) => cmd === 'test' ? new Promise(() => {}) : exec(cmd, ...rest);
  const views = ['head', 'nav', 'list', 'foot'].map(part => W.mount(Sidebar, { part }));
  for (const view of views) view.hasLife = true;
  const draw = view => { W.part = view.part; try { return view.render(view.cx); } finally { W.part = {}; } };
  const over = [];
  for (const px of [268, 76]) {
    find(W.layout, 'sidebar').size = { px };
    for (const view of views) {
      draw(view); // the first one hands out the projects' colors
      W.counts = {};
      draw(view);
      const counts = W.counts;
      W.counts = null;
      for (const [name, n] of Object.entries(counts)) if (n > 1) over.push(`${view.part.part} at ${px}px: ${name}() ${n} times`);
    }
  }
  assert.equal(W.terminals.length, 45);
  assert.deepEqual(over, []);
  console.log('PASS sidebar drawing: 45 terminals, each list read once at most');
}
