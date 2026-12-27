import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9116;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9767;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1500,900', '--user-data-dir=/tmp/r116e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 700) : '')); };

const probe = `(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
const top=document.querySelector('.topbar'),wrap=document.querySelector('#docWrap');
const box=document.querySelector('#dfInner'),save=document.querySelector('#dfSaveState'),studio=document.querySelector('#dfInner [data-mf="studio"]'),full=document.querySelector('#dfInner [data-mf="full"]');
const r=e=>e?e.getBoundingClientRect():null;const sr=r(save),st=r(studio),fr=r(full),wr=r(wrap);
const topVisible=getComputedStyle(top).display!=='none';
const moreVisible=getComputedStyle(top).display!=='none'&&document.querySelector('#btnMore').offsetParent!==null;
const saveTxt=save?save.textContent.trim():'';
const saveVisible=!!save&&getComputedStyle(save).display!=='none'&&save.offsetWidth>0;
return{topDisplay:getComputedStyle(top).display,mode:wrap.className,saveVisible,saveTxt,
  orderOk:!!(sr&&st&&fr&&sr.right<=st.left+1&&st.right<=fr.left+1),
  rightAligned:!!(fr&&wr)?Math.abs(wr.right-fr.right-18)<2.5:false,
  paddingRight:parseFloat(getComputedStyle(box).paddingRight),gap:sr&&st?Math.round(st.left-sr.right):0,
  titleRight:r(document.querySelector('#docTitle'))?Math.round(r(document.querySelector('#docTitle')).right):0,saveLeft:sr?Math.round(sr.left):0,
  saveWidth:sr?Math.round(sr.width):0,saveFits:!!save&&save.scrollWidth<=save.clientWidth+1,
  topVisible,moreVisible};})()`;

// T1 画板：顶栏隐藏，已保存移入按钮区最前，整体居右
const t1 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));newBoardDoc(null);await wait(1800);return await ${probe};})()`);
ok('T1 画板：隐藏右上区域，已保存→模板库→导出→全屏，整体居右',
  t1 && t1.topDisplay === 'none' && t1.saveVisible && t1.saveTxt.includes('已保存') && t1.orderOk && t1.rightAligned && Math.abs(t1.paddingRight - 18) < 1 && !t1.topVisible && !t1.moreVisible && t1.titleRight < t1.saveLeft && t1.saveWidth >= 58 && t1.saveFits, JSON.stringify(t1));

// T2 思维笔记：同样隐藏顶栏，已保存移入按钮区最前
const t2 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));newMindNote(null);await wait(1700);return await ${probe};})()`);
ok('T2 思维笔记：隐藏右上区域，已保存→模板库→导出→全屏，整体居右',
  t2 && t2.topDisplay === 'none' && t2.saveVisible && t2.saveTxt.includes('已保存') && t2.orderOk && t2.rightAligned && Math.abs(t2.paddingRight - 18) < 1 && !t2.topVisible && !t2.moreVisible && t2.titleRight < t2.saveLeft && t2.saveWidth >= 58 && t2.saveFits, JSON.stringify(t2));

// T3 保存状态同步 + 点击立即保存
const t3 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
setSaving();const a=document.querySelector('#dfSaveState').className+'|'+document.querySelector('#dfSaveState .txt').textContent;
setSaved('已保存 12:34');const b=document.querySelector('#dfSaveState').className+'|'+document.querySelector('#dfSaveState .txt').textContent;
document.querySelector('#dfSaveState').click();await wait(300);
const toastEl=document.querySelector('#toast');const c=document.querySelector('#dfSaveState .txt').textContent;
return{a,b,c,toast:toastEl?toastEl.textContent:''};})()`);
ok('T3 已保存状态与顶栏同步且可点击保存',
  t3 && t3.a.includes('saving') && t3.a.includes('保存中') && !t3.b.includes('saving') && t3.b.includes('已保存 12:34') && t3.c.includes('已保存') && t3.toast.includes('已保存'), JSON.stringify(t3));

// T4 普通笔记顶栏不受影响（仍显示原 top-actions）
const t4 = await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));newDoc(null);await wait(400);
const top=document.querySelector('.topbar');return{top:getComputedStyle(top).display,save:!!document.querySelector('#saveState'),more:getComputedStyle(document.querySelector('#btnMore')).display,dfSave:!!document.querySelector('#dfSaveState')};})()`);
ok('T4 普通笔记顶栏保持不变', t4 && t4.top !== 'none' && t4.save && t4.more !== 'none' && !t4.dfSave, JSON.stringify(t4));

// T5 版本 V4.5.30 + 更新日志
const t5 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await w(240);const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');closeModal();return{v:v?v.textContent.trim():'',appVer:APP_VERSION,hasLog:!!(log&&log.textContent.includes('V4.5.30')),hasItem:!!(log&&log.textContent.includes('顶栏精简'))};})()`);
ok('T5 版本 V4.5.30 + 更新日志', t5 && t5.v === 'V4.5.30' && t5.appVer === 'V4.5.30' && t5.hasLog && t5.hasItem, JSON.stringify(t5));

const pass = R.filter(x => x.p).length;
console.log(`\n结果 ${pass}/${R.length}` + (errs.length ? '\n异常: ' + errs.slice(0, 2).join(' | ') : ''));
server.kill(); chrome.kill(); process.exit(pass === R.length ? 0 : 1);
