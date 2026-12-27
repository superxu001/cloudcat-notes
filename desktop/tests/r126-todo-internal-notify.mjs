// V4.22.0 待办到期提醒改为应用内通知回归测试
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIR = resolve(ROOT, 'dist');
const PORT = 9136;
const P = 9836;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const R = [];
const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 1200) : '')); };

// ---------- S0 静态检查：EventKit / 系统提醒权限已彻底移除 ----------
const plist = readFileSync(resolve(ROOT, 'src-tauri/Info.plist'), 'utf8');
const libRs = readFileSync(resolve(ROOT, 'src-tauri/src/lib.rs'), 'utf8');
const cargo = readFileSync(resolve(ROOT, 'src-tauri/Cargo.toml'), 'utf8');
const appSrc = readFileSync(resolve(ROOT, 'app.js'), 'utf8');
const htmlSrc = readFileSync(resolve(ROOT, '云猫笔记.html'), 'utf8');
ok('S1 Info.plist 不再声明系统「提醒事项」权限', !/NSReminders/i.test(plist), plist.replace(/\s+/g, ' '));
ok('S2 Rust 侧移除 EventKit 模块、命令与自测入口', !existsSync(resolve(ROOT, 'src-tauri/src/notifications.rs')) && !/notifications::|sync_todo_reminders|test_todo_reminder|CLOUDCAT_REMINDER_SELFTEST/.test(libRs));
const notifyRs = existsSync(resolve(ROOT, 'src-tauri/src/notify.rs')) ? readFileSync(resolve(ROOT, 'src-tauri/src/notify.rs'), 'utf8') : '';
ok('S3 Cargo.toml 引入 objc2，Rust 侧用 NSUserNotificationCenter 发送系统通知', /objc2/.test(cargo) && /NSUserNotificationCenter/.test(notifyRs) && /notify_todo/.test(libRs) && /schedule_todo_notifications/.test(libRs), notifyRs.slice(0, 80));
ok('S4 前端调用原生系统通知命令（立即通知 + 后台定时调度）', /tauriInvoke\('notify_todo'/.test(appSrc) && /tauriInvoke\('schedule_todo_notifications'/.test(appSrc) && /tauriInvoke\('notify_todo'/.test(readFileSync(resolve(DIR, 'app.js'), 'utf8')));
ok('S5 宿主 HTML 包含通知容器与样式', /id="notifyStack"/.test(htmlSrc) && /\.notify-stack\{/.test(htmlSrc) && /\.notify-card\{/.test(htmlSrc));
const notifyDesc = (appSrc.match(/<b>到期提醒<\/b><span>([^<]*)<\/span>/) || [])[1] || '';
ok('S6 设置文案说明系统通知（后台也提醒、含笔记日期）', notifyDesc.includes('系统通知') && notifyDesc.includes('后台') && notifyDesc.includes('笔记') && !notifyDesc.includes('不调用系统'), notifyDesc);

// ---------- 启动本地服务 + headless Chrome ----------
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
await sleep(1000);
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P,
  '--window-size=1500,950', '--user-data-dir=/tmp/r126todo-' + P + '-' + Date.now(),
  'http://127.0.0.1:' + PORT + '/'
], { stdio: 'ignore' });

let ws;
try {
  let t = null;
  for (let i = 0; i < 60; i++) {
    await sleep(300);
    try {
      const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json();
      t = l.find(x => x.type === 'page' && x.url.includes(String(PORT)));
      if (t) break;
    } catch (e) { }
  }
  if (!t) throw new Error('无法连接 headless Chrome 页面');
  ws = new WebSocket(t.webSocketDebuggerUrl);
  let id = 0; const pm = new Map(); const errs = [];
  ws.addEventListener('message', e => {
    const m = JSON.parse(e.data);
    if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text || '');
  });
  await new Promise(r => ws.addEventListener('open', r));
  const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
  const ev = async x => {
    const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true });
    if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text };
    return r.result?.result?.value;
  };
  await send('Runtime.enable');
  await sleep(2600);

  // T1 提醒构建：提前 30 分钟、全天 09:00、提前 10 分钟、完成/不提醒/无日期过滤
  const t1 = await ev(`(()=>{
    const now = new Date(2026, 11, 25, 14, 0, 0).getTime();
    state.todoData = { lists: [{ id: 'work', name: '工作' }, { id: 'inbox', name: '收集箱' }], tasks: [
      { id: 't_a', title: '待办 A', notes: '带电脑', listId: 'work', due: '2026-12-25T14:30', remindOffset: 30, done: false },
      { id: 't_b', title: '待办 B', notes: '', listId: 'inbox', due: '2026-12-25T00:00', remindOffset: 0, done: false },
      { id: 't_c', title: '已完成 C', notes: '', listId: 'inbox', due: '2026-12-25T14:10', remindOffset: 0, done: true },
      { id: 't_d', title: '不提醒 D', notes: '', listId: 'inbox', due: '2026-12-25T14:10', remindOffset: -1, done: false },
      { id: 't_e', title: '待办 E', notes: '', listId: 'inbox', due: '2026-12-25T14:10', remindOffset: 10, done: false },
      { id: 't_f', title: '无日期 F', notes: '', listId: 'inbox', due: null, remindOffset: 0, done: false }
    ] };
    const list = buildTodoReminders(now);
    const byId = Object.fromEntries(list.map(x => [x.taskId, x]));
    return { count: list.length, ids: list.map(x => x.taskId).sort(), a: byId.t_a, b: byId.t_b, e: byId.t_e };
  })()`);
  ok('T1 构建提醒：仅未完成且开启提醒的任务生成，字段与时间正确',
    t1 && !t1.__err && t1.count === 3 && t1.ids.join(',') === 't_a,t_b,t_e' &&
    t1.a && t1.a.title === '待办 A' && t1.a.label === '提前 30 分钟' && t1.a.at === new Date(2026, 11, 25, 14, 0, 0).getTime() &&
    t1.a.body.includes('[工作] 到期 2026-12-25 14:30') && t1.a.body.includes('带电脑') &&
    t1.b && t1.b.label === '到期提醒' && t1.b.at === new Date(2026, 11, 25, 9, 0, 0).getTime() && t1.b.body.includes('到期 2026-12-25 09:00') &&
    t1.e && t1.e.label === '提前 10 分钟' && t1.e.at === new Date(2026, 11, 25, 14, 0, 0).getTime() &&
    t1.a.key === 't_a|2026-12-25T14:30|30', JSON.stringify(t1));

  // T2 触发 + 去重 + 旧提醒只记已读不弹卡片
  const t2 = await ev(`(()=>{
    const now = new Date(2026, 11, 25, 14, 0, 0).getTime();
    localStorage.removeItem(TODO_NOTIFY_STORE_KEY); todoNotifySeenCache = null; clearInternalNotifications();
    state.settings.todoNotifyOn = true;
    const first = checkTodoReminders(now).map(x => x.taskId).sort();
    const cards1 = [...document.querySelectorAll('#notifyStack .notify-card')].map(c => c.dataset.key);
    const second = checkTodoReminders(now + 1000).map(x => x.taskId);
    const cards2 = document.querySelectorAll('#notifyStack .notify-card').length;
    const seen = JSON.parse(localStorage.getItem(TODO_NOTIFY_STORE_KEY) || '{}');
    const aCard = document.querySelector('#notifyStack .notify-card[data-key="t_a|2026-12-25T14:30|30"]');
    const ac = aCard ? {
      title: aCard.querySelector('.notify-title').textContent,
      kicker: aCard.querySelector('.notify-kicker').textContent,
      body: aCard.querySelector('.notify-body').textContent,
      btn: (aCard.querySelector('[data-notify-open]') || {}).textContent || '',
      close: (aCard.querySelector('[data-notify-close]') || {}).textContent || ''
    } : null;
    return { first, cards1, second, cards2, seenKeys: Object.keys(seen).sort(), seenCount: Object.keys(seen).length, ac };
  })()`);
  ok('T2 到点弹出内部提醒卡片：提前提醒与到期提醒各弹一次，满 2 小时的旧提醒仅记已读',
    t2 && !t2.__err && t2.first.join(',') === 't_a,t_e' && t2.cards1.length === 2 && t2.second.length === 0 && t2.cards2 === 2 &&
    t2.seenCount === 3 && !t2.cards1.some(k => k.startsWith('t_b|')) &&
    t2.ac && t2.ac.title === '待办 A' && t2.ac.kicker.includes('待办提醒') && t2.ac.kicker.includes('提前 30 分钟') &&
    t2.ac.body.includes('[工作] 到期 2026-12-25 14:30') && t2.ac.body.includes('带电脑') &&
    t2.ac.btn === '查看待办' && t2.ac.close === '知道了', JSON.stringify(t2));

  // T3 样式：右下角固定、极简卡片、浅色 / 深色主题适配
  const t3 = await ev(`(()=>{
    const stack = document.querySelector('#notifyStack');
    const card = document.querySelector('#notifyStack .notify-card');
    const ss = getComputedStyle(stack), cs = getComputedStyle(card);
    const rgb = c => (c.match(/\\d+/g) || []).map(Number);
    const light = { pos: ss.position, right: ss.right, bottom: ss.bottom, z: ss.zIndex, w: Math.round(stack.getBoundingClientRect().width), bg: cs.backgroundColor, border: cs.borderTopColor, radius: cs.borderTopLeftRadius, shadow: cs.boxShadow !== 'none' };
    const lightBorder = rgb(cs.borderTopColor);
    document.documentElement.dataset.theme = 'dark';
    const dk = getComputedStyle(card);
    const dark = { bg: dk.backgroundColor, border: dk.borderTopColor };
    const darkBg = rgb(dk.backgroundColor), darkBorder = rgb(dk.borderTopColor);
    document.documentElement.dataset.theme = 'light';
    const contrast = { lightBorderIsLight: lightBorder.length >= 3 && Math.min(...lightBorder.slice(0, 3)) >= 210, darkBgIsDark: darkBg.length >= 3 && Math.max(...darkBg.slice(0, 3)) <= 60, darkBorderIsDark: darkBorder.length >= 3 && Math.max(...darkBorder.slice(0, 3)) <= 80 };
    return { light, dark, contrast };
  })()`);
  ok('T3 内部通知样式：右下角固定 360px 卡片、圆角阴影、浅深主题均适配',
    t3 && !t3.__err && t3.light.pos === 'fixed' && t3.light.right === '18px' && t3.light.bottom === '22px' && t3.light.z === '290' &&
    t3.light.w === 360 && t3.light.bg === 'rgb(255, 255, 255)' &&
    t3.light.radius === '14px' && t3.light.shadow &&
    t3.contrast.lightBorderIsLight && t3.contrast.darkBgIsDark && t3.contrast.darkBorderIsDark, JSON.stringify(t3));

  // T4 点击「查看待办」：切到待办视图并打开对应任务；点击「知道了」可关闭
  const t4 = await ev(`(async()=>{
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const card = document.querySelector('#notifyStack .notify-card[data-key="t_a|2026-12-25T14:30|30"]');
    const cardE = document.querySelector('#notifyStack .notify-card[data-key="t_e|2026-12-25T14:10|10"]');
    state.settings.todoBoardOn = true;
    window.__openedTask = null;
    const oldApi = todoApi; todoFrameReady = true; todoApi = () => ({ openTask(id) { window.__openedTask = id; } });
    card.querySelector('[data-notify-open]').click();
    await wait(420);
    const afterOpen = { view: state.view, opened: window.__openedTask, aGone: !document.querySelector('#notifyStack .notify-card[data-key="t_a|2026-12-25T14:30|30"]'), todoHidden: document.querySelector('#todoPane').hidden };
    cardE.querySelector('[data-notify-close]').click();
    await wait(260);
    const afterClose = document.querySelectorAll('#notifyStack .notify-card').length;
    todoApi = oldApi;
    return { afterOpen, afterClose };
  })()`);
  ok('T4 通知卡片操作：「查看待办」切到待办视图并打开任务，「知道了」关闭卡片',
    t4 && !t4.__err && t4.afterOpen.view === 'todo' && t4.afterOpen.opened === 't_a' && t4.afterOpen.aGone && t4.afterOpen.todoHidden === false && t4.afterClose === 0, JSON.stringify(t4));

  // T5 设置页：文案、测试提醒、开关、关闭清空
  const t5 = await ev(`(async()=>{
    const wait = ms => new Promise(r => setTimeout(r, ms));
    closeModal && closeModal();
    openSettings(); await wait(220);
    const sw = document.querySelector('#todoNotifySw'), testBtn = document.querySelector('#todoNotifyTest');
    const rowText = [...document.querySelectorAll('.set-row')].map(r => r.textContent).find(s => s.includes('到期提醒')) || '';
    const init = { sw: !!sw && sw.checked, test: !!testBtn, text: rowText.slice(0, 160) };
    testBtn.click(); await wait(120);
    const test1 = document.querySelectorAll('#notifyStack .notify-card.is-test').length;
    const testTitle = (document.querySelector('#notifyStack .notify-card.is-test .notify-title') || {}).textContent || '';
    const testKicker = (document.querySelector('#notifyStack .notify-card.is-test .notify-kicker') || {}).textContent || '';
    testBtn.click(); await wait(80);
    const test2 = document.querySelectorAll('#notifyStack .notify-card.is-test').length;
    const toastTxt = document.querySelector('#toast').textContent;
    const label5 = todoRemindLabel(5);
    document.querySelector('#notifyStack .notify-card.is-test [data-notify-close]').click(); await wait(260);
    const testClosed = document.querySelectorAll('#notifyStack .notify-card.is-test').length;
    sw.checked = false; sw.dispatchEvent(new Event('change')); await wait(80);
    const off = { val: state.settings.todoNotifyOn, cards: document.querySelectorAll('#notifyStack .notify-card').length, toast: document.querySelector('#toast').textContent };
    sw.checked = true; sw.dispatchEvent(new Event('change')); await wait(80);
    const on = { val: state.settings.todoNotifyOn, toast: document.querySelector('#toast').textContent };
    return { init, test1, testTitle, testKicker, test2, toastTxt, testClosed, off, on, label5 };
  })()`);
  ok('T5 设置页「测试提醒」弹出提醒卡片（不重复叠加）、支持提前 5 分钟，开关可关闭并清空卡片',
    t5 && !t5.__err && t5.init.sw && t5.init.test && t5.init.text.includes('系统通知') && t5.init.text.includes('后台') && t5.init.text.includes('笔记') &&
    t5.test1 === 1 && t5.testTitle === '待办到期提醒测试' && t5.testKicker.includes('待办提醒') && t5.testKicker.includes('系统通知') &&
    t5.test2 === 1 && t5.toastTxt.includes('已弹出测试提醒') && t5.testClosed === 0 &&
    t5.off.val === false && t5.off.cards === 0 && t5.off.toast.includes('已关闭待办到期提醒') &&
    t5.on.val === true && t5.on.toast.includes('系统通知') && !t5.on.toast.includes('提醒事项') && t5.label5 === '提前 5 分钟', JSON.stringify(t5));

  // T6 关闭开关后不再触发提醒
  const t6 = await ev(`(()=>{
    const now = new Date(2026, 11, 25, 14, 0, 0).getTime();
    state.settings.todoNotifyOn = false;
    localStorage.removeItem(TODO_NOTIFY_STORE_KEY); todoNotifySeenCache = null; clearInternalNotifications();
    const fresh = checkTodoReminders(now);
    const cards = document.querySelectorAll('#notifyStack .notify-card').length;
    state.settings.todoNotifyOn = true;
    return { fresh: fresh.length, cards };
  })()`);
  ok('T6 关闭「待办到期提醒」开关后不再弹出通知', t6 && !t6.__err && t6.fresh === 0 && t6.cards === 0, JSON.stringify(t6));

  ok('T7 运行期无未捕获异常', errs.length === 0, errs.join(' | '));

  const pass = R.filter(x => x.p).length;
  console.log(`\n结果：${pass}/${R.length} 通过`);
  if (pass !== R.length) process.exitCode = 1;
} catch (e) {
  console.error('测试异常：', e);
  process.exitCode = 1;
} finally {
  try { ws && ws.close(); } catch (e) { }
  try { chrome.kill('SIGTERM'); } catch (e) { }
  try { server.kill('SIGTERM'); } catch (e) { }
}