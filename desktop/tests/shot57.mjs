import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const sleep = ms => new Promise(r => setTimeout(r, ms)); const P = 9659;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars', '--remote-debugging-port=' + P, '--window-size=1440,900', '--user-data-dir=/tmp/s57' + P + '-' + Date.now(), 'file:///path/to/cloudcat/desktop/dist/index.html'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page'); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map();
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return r.result?.result?.value; };
const shot = async path => { const s = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(path, Buffer.from(s.result.data, 'base64')); };
await send('Runtime.enable'); await send('Page.enable'); await sleep(2200);

// 1) 思维笔记：工具条 + 一屏高
await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));state.view='all';renderSidebar();
newMindNote(null);await wait(1500);
const w=document.querySelector('#mindnote iframe').contentWindow;
w.MindNote.setData({title:'产品构想 · 思维笔记',root:{text:'产品构想',children:[
{text:'目标用户',children:[{text:'中小企业',children:[]},{text:'个人用户',children:[]}]},
{text:'核心功能',children:[{text:'大纲与脑图同步',children:[]},{text:'本地离线',children:[]}]},
{text:'下一步',children:[{text:'可用性测试',children:[]}]}]}});w.MindNote.setView('split');
const d=getDoc(activeDocId);d.tags=['构思'];renderMeta();await wait(600);})()`);
await sleep(500); await shot('/tmp/ui-v38-mindnote.png');

// 2) 画板：工具条 + 导出菜单展开
await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));newBoardDoc(null);await wait(1700);
const d=getDoc(activeDocId);d.tags=['流程图'];renderMeta();
document.querySelector('#dfInner .df-export').click();await wait(250);})()`);
await sleep(400); await shot('/tmp/ui-v38-board-export.png');

// 3) 全屏状态
await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));closeModeExportMenu();toggleModeFull(true);await wait(400);})()`);
await sleep(400); await shot('/tmp/ui-v38-full.png');
await ev(`toggleModeFull(false)`);

// 4) 目录树图标（新建三种文档后看侧栏）
await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));state.view='all';renderSidebar();
newDoc(null);await wait(300);const d0=getDoc(activeDocId);d0.title='普通笔记示例';flushEditor();persist();
newMindNote(null);await wait(500);const d1=getDoc(activeDocId);d1.title='思维笔记示例';flushEditor();persist();
newBoardDoc(null);await wait(800);const d2=getDoc(activeDocId);d2.title='画板示例';persist();
state.view='all';renderSidebar();await wait(300);})()`);
await sleep(400); await shot('/tmp/ui-v38-tree.png');

// 5) 设置：数据占用（含备份与版本）
await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await wait(260);
const nav=[...document.querySelectorAll('.set-nav-item')].find(x=>x.textContent.trim()==='数据占用');if(nav)nav.click();await wait(260);})()`);
await sleep(300); await shot('/tmp/ui-v38-settings.png');
console.log('saved 5 shots');
ws.close(); chrome.kill(); process.exit(0);
