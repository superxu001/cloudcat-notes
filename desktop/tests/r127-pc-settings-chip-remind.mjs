// V4.26.0 PC 设置精简 / OSS 只读编辑 / 同步日志 / 笔记日期提醒系统通知 回归测试
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { readFileSync } from 'node:fs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIR = resolve(ROOT, 'dist');
const PORT = 9137;
const P = 9837;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const R = [];
const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 1000) : '')); };

const appSrc = readFileSync(resolve(ROOT, 'app.js'), 'utf8');
const htmlSrc = readFileSync(resolve(ROOT, '云猫笔记.html'), 'utf8');
const projSrc = readFileSync(resolve(ROOT, 'projects.html'), 'utf8');

ok('S1 设置左侧/分组：快捷键替代「桌面与提醒」，提醒移入「功能」', /<h4>快捷键<\/h4>/.test(appSrc) && !/<h4>桌面与提醒<\/h4>/.test(appSrc) && /<h4>功能<\/h4>\s*<div class="set-row">\s*<div class="st"><b>到期提醒<\/b>/.test(appSrc));
ok('S2 数据占用：保存版本数量与保存频次均有说明', /<b>保存版本数量<\/b><span>[^<]+<\/span>/.test(appSrc) && /<b>保存频次<\/b><span>[^<]+<\/span>/.test(appSrc));
ok('S3 OSS 三态结构存在：只读视图 / 编辑视图 / 只读操作区', /id="ossReadonlyView"/.test(appSrc) && /id="ossEditView"/.test(appSrc) && /id="ossEditBtn"/.test(appSrc) && /id="ossReadonlyActions"/.test(appSrc));
ok('S4 设置-手机同步包含同步日志入口与记录函数', /id="syncLogBtn"/.test(appSrc) && /function openSyncLogModal/.test(appSrc) && /function appendSyncLog/.test(appSrc));
ok('S5 自动上传不再在笔记中弹「OSS 增量已上传」toast，且写入同步日志', !/toast\('OSS 增量已上传/.test(appSrc) && /appendSyncLog\('oss', '自动上传'/.test(appSrc));
ok('S6 项目看板打开按钮改为纯图标（带 title/aria-label）', !/待办中查看<\/button>|日程中查看<\/button>/.test(projSrc) && (projSrc.match(/class="open-btn"[^>]*title="在/g) || []).length >= 3 && /\.open-btn\{height:26px;width:26px/.test(projSrc));
ok('S7 提醒改为数据驱动扫描全部文档', /function buildChipReminders/.test(appSrc) && /function parseChipRemindersFromHtml/.test(appSrc) && /function openChipFromNotification/.test(appSrc) && /notify-flash/.test(htmlSrc));

const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
await sleep(900);
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P,
  '--window-size=1500,960', '--user-data-dir=/tmp/r127set-' + P + '-' + Date.now(),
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
  await sleep(2400);

  // T1 设置页：文案长度、分组、同步日志、OSS 只读/编辑
  const t1 = await ev(`(async()=>{
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const calls = [];
    const cfg0 = { endpoint: 'oss-cn-beijing.aliyuncs.com', bucket: 'cloudcat-sync', prefix: 'cloudcat/', syncPrefix: '', accessKeyId: 'TEST_ACCESS_KEY_ID', accessKeySecret: 'TEST_ACCESS_KEY_SECRET', syncAuto: true, syncMode: 'oss' };
    window.__TAURI__ = { core: { invoke: async (cmd, args) => {
      calls.push({ cmd, args });
      if (cmd === 'get_config') return { ...cfg0 };
      if (cmd === 'save_config') return true;
      if (cmd === 'get_db_info') return {};
      if (cmd === 'get_stats') return {};
      return {};
    } } };
    localStorage.removeItem('ym_sync_log_v1');
    try { closeModal && closeModal(); } catch(e) {}
    openSettings(); await wait(320);
    const h4s = [...document.querySelectorAll('.set-sec h4')].map(h => h.textContent.trim());
    const descs = [...document.querySelectorAll('.set-row .st span')].map(s => s.textContent.trim()).filter(Boolean);
    const longest = descs.slice().sort((a,b)=>b.length-a.length).slice(0,4);
    const readonlyShown = !!document.querySelector('#ossReadonlyView') && document.querySelector('#ossReadonlyView').hidden === false;
    const editHidden = !!document.querySelector('#ossEditView') && document.querySelector('#ossEditView').hidden === true;
    const grid = document.querySelector('#ossInfoGrid') ? document.querySelector('#ossInfoGrid').textContent : '';
    const gridMasked = grid.includes('••••') && !grid.includes('TEST_ACCESS_KEY_SECRET') && grid.includes('cloudcat-sync');
    document.querySelector('#ossEditBtn').click(); await wait(60);
    const editShown = document.querySelector('#ossEditView').hidden === false && document.querySelector('#ossReadonlyView').hidden === true;
    const ep = document.querySelector('#ossEndpoint'); ep.value = 'changed.example.com';
    document.querySelector('#ossSyncCancelBtn').click(); await wait(60);
    const cancelBack = document.querySelector('#ossReadonlyView').hidden === false && document.querySelector('#ossInfoGrid').textContent.includes('oss-cn-beijing') && !document.querySelector('#ossInfoGrid').textContent.includes('changed.example');
    document.querySelector('#ossEditBtn').click(); await wait(40);
    document.querySelector('#ossEndpoint').value = 'oss-cn-hangzhou.aliyuncs.com';
    document.querySelector('#ossSyncSaveBtn').click(); await wait(160);
    const savedCall = calls.find(c => c.cmd === 'save_config' && c.args && c.args.config && c.args.config.endpoint === 'oss-cn-hangzhou.aliyuncs.com');
    const afterSaveRO = document.querySelector('#ossReadonlyView').hidden === false && document.querySelector('#ossEditView').hidden === true && document.querySelector('#ossInfoGrid').textContent.includes('oss-cn-hangzhou');
    const editTitle = (document.querySelector('#ossEditTitle')||{}).textContent || '';
    document.querySelector('#syncLogBtn').click(); await wait(120);
    const logRows = [...document.querySelectorAll('.sync-log-row')].map(r => r.textContent);
    const logHasSave = logRows.some(s => s.includes('保存 OSS 配置'));
    try { closeModal && closeModal(); } catch(e) {}
    return { h4s, descsCount: descs.length, longest, readonlyShown, editHidden, gridMasked, editShown, cancelBack, saved: !!savedCall, afterSaveRO, editTitle, logHasSave, logRows: logRows.slice(0,2) };
  })()`);
  ok('T1 设置：左侧分组与文案精简（全部说明 ≤ 40 字）',
    t1 && !t1.__err && t1.h4s.includes('快捷键') && t1.h4s.includes('功能') && !t1.h4s.includes('桌面与提醒') && t1.longest.every(s => s.length <= 40), JSON.stringify(t1 && { h4s: t1.h4s, longest: t1.longest, err: t1.__err }));
  ok('T2 OSS 配置完整时只读展示（AK/SK 脱敏），点编辑可修改，取消还原、保存后回到只读',
    t1 && t1.readonlyShown && t1.editHidden && t1.gridMasked && t1.editShown && t1.cancelBack && t1.saved && t1.afterSaveRO && t1.editTitle.includes('编辑'), JSON.stringify(t1 && { readonlyShown: t1.readonlyShown, editHidden: t1.editHidden, gridMasked: t1.gridMasked, editShown: t1.editShown, cancelBack: t1.cancelBack, saved: t1.saved, afterSaveRO: t1.afterSaveRO }));
  ok('T3 同步日志可打开并记录 OSS 配置保存', t1 && t1.logHasSave, JSON.stringify(t1 && t1.logRows));

  // T2 笔记日期提醒：跨文档扫描、提前/到点、系统通知、去重、点击定位
  const t2 = await ev(`(async()=>{
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const calls = [];
    window.__TAURI__ = { core: { invoke: async (cmd, args) => { calls.push({ cmd, args: args ? JSON.parse(JSON.stringify(args)) : args }); return {}; } } };
    const oldDocs = state.docs;
    const mk = (id, title, date, time, remind) => ({ id, title, mode: 'doc', deleted: false, updated: 1, content: '<p>计划 <span class="cc-chip cc-date" contenteditable="false" data-date="' + date + '" data-time="' + time + '" data-remind="' + remind + '"><span class="cc-txt">' + date + '</span></span> 安排</p>' });
    activeDocId = '';
    state.docs = [ mk('d1', '项目计划', '2026-12-27', '10:00', '5m'), mk('d2', '会议纪要', '2026-12-27', '10:30', 'at') ];
    state.settings.todoNotifyOn = true;
    try { localStorage.removeItem('ym_chip_internal_notified_v1'); } catch(e) {}
    chipNotifySeenCache = null; clearInternalNotifications();
    const now0 = new Date(2026, 11, 27, 10, 0, 0).getTime();
    const list = buildChipReminders(now0);
    const d1 = list.find(x => x.docId === 'd1'), d2 = list.find(x => x.docId === 'd2');
    const fresh1 = checkChipReminders(now0);
    const fresh2 = checkChipReminders(now0);
    const cards = [...document.querySelectorAll('#notifyStack .notify-card.is-chip')].map(c => c.textContent);
    const notifyCall = calls.find(c => c.cmd === 'notify_todo' && c.args && c.args.taskId === 'chip|d1|2026-12-27|10:00|0');
    state.settings.todoNotifyOn = false;
    const offList = checkChipReminders(now0);
    state.settings.todoNotifyOn = true;
    // 后台调度合并 chip 提醒
    scheduleNativeTodoNotifications(); await wait(520);
    const sched = calls.filter(c => c.cmd === 'schedule_todo_notifications').pop();
    const schedChip = sched && sched.args && sched.args.items && sched.args.items.find(i => i.taskId === 'chip|d1|2026-12-27|10:00|0');
    // 点击通知打开对应笔记并闪烁 chip
    handleSystemNotificationClick('chip|d1|2026-12-27|10:00|0'); await wait(520);
    const opened = { active: activeDocId, text: document.querySelector('#editor') ? document.querySelector('#editor').textContent.slice(0,80) : '', flash: !!document.querySelector('#editor .cc-date.notify-flash') };
    state.docs = oldDocs;
    return {
      count: list.length,
      d1: d1 && { at: d1.at, label: d1.label, taskId: d1.taskId, title: d1.title },
      d2: d2 && { at: d2.at, label: d2.label },
      expectAt1: now0 - 5*60000, expectAt2: new Date(2026, 11, 27, 10, 30, 0).getTime(),
      fresh1: fresh1.map(x => x.docId), fresh2: fresh2.length, cards, notifyOk: !!notifyCall, offCount: offList.length,
      schedChip: schedChip ? { title: schedChip.title, subtitle: schedChip.subtitle, at: schedChip.at } : null, opened
    };
  })()`);
  ok('T4 日期提醒扫描全部文档：提前 5 分钟与事件发生时均生成，字段正确',
    t2 && !t2.__err && t2.count === 2 && t2.d1 && t2.d1.at === t2.expectAt1 && t2.d1.label === '提前 5 分钟' && t2.d2 && t2.d2.at === t2.expectAt2 && t2.d2.label === '事件发生时', JSON.stringify(t2 && { count: t2.count, d1: t2.d1, d2: t2.d2, err: t2.__err }));
  ok('T5 到点弹笔记提醒卡片（含系统通知调用），重复检查不重复弹，关闭开关后不触发',
    t2 && t2.fresh1 && t2.fresh1.join(',') === 'd1' && t2.fresh2 === 0 && t2.cards.some(s => s.includes('笔记提醒') && s.includes('项目计划') && s.includes('打开笔记')) && t2.notifyOk && t2.offCount === 0, JSON.stringify(t2 && { fresh1: t2.fresh1, fresh2: t2.fresh2, cards: t2.cards, notifyOk: t2.notifyOk, offCount: t2.offCount }));
  ok('T6 系统后台调度包含笔记日期提醒；点击系统通知打开对应笔记并高亮日期',
    t2 && t2.schedChip && t2.schedChip.title === '笔记提醒' && t2.schedChip.subtitle === '项目计划' && t2.opened && t2.opened.active === 'd1' && t2.opened.text.includes('10:00') && t2.opened.flash, JSON.stringify(t2 && { schedChip: t2.schedChip, opened: t2.opened }));

  ok('T7 运行期无未捕获异常', errs.length === 0, errs.join(' | '));
  const pass = R.filter(x => x.p).length;
  console.log('SUMMARY ' + pass + '/' + R.length + ' passed');
  if (pass !== R.length) process.exitCode = 1;
} finally {
  try { ws && ws.close(); } catch (e) { }
  try { chrome.kill('SIGKILL'); } catch (e) { }
  try { server.kill('SIGKILL'); } catch (e) { }
}
