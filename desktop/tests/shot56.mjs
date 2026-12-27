import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const sleep = ms => new Promise(r => setTimeout(r, ms)); const P = 9657;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars', '--remote-debugging-port=' + P, '--window-size=1440,900', '--user-data-dir=/tmp/s56' + P + '-' + Date.now(), 'file:///path/to/cloudcat/desktop/dist/index.html'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page'); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map();
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return r.result?.result?.value; };
const shot = async path => { const s = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(path, Buffer.from(s.result.data, 'base64')); };
await send('Runtime.enable'); await send('Page.enable'); await sleep(2200);

// 新面板布局（普通笔记光标处呼出）
await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));newDoc(null);await wait(300);
const ed=document.querySelector('#editor');ed.innerHTML='<p>产品规划</p>';placeCaretAtEnd(ed.firstElementChild);
openSlash();await wait(300);})()`);
await sleep(400); await shot('/tmp/ui-v37-slash.png');

// 底部呼出：向上翻
await ev(`(()=>{const old=caretRect;caretRect=()=>({top:innerHeight-70,bottom:innerHeight-50,left:420,right:420});
positionSlash();caretRect=old;})()`);
await sleep(300); await shot('/tmp/ui-v37-slash-bottom.png');
await ev(`closeSlash()`);

// 画板笔记：功能按钮区 + 标签 / 更新时间 + 设置页宽
await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));newBoardDoc(null);await wait(1700);
const d=getDoc(activeDocId);d.tags=['流程图','产品'];renderMeta();await wait(200);})()`);
await sleep(400); await shot('/tmp/ui-v37-board.png');

// 思维笔记：功能按钮区 + 标签 / 更新时间
await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));newMindNote(null);await wait(1500);
const w=document.querySelector('#mindnote iframe').contentWindow;
w.MindNote.setData({title:'产品构想 · 思维笔记',root:{text:'产品构想',children:[
{text:'目标用户',children:[{text:'中小企业',children:[]},{text:'个人用户',children:[]}]},
{text:'核心功能',children:[{text:'大纲与脑图同步',children:[]},{text:'本地离线',children:[]}]},
{text:'下一步',children:[{text:'可用性测试',children:[]}]}]}});w.MindNote.setView('split');
const d=getDoc(activeDocId);d.tags=['构思'];renderMeta();await wait(600);})()`);
await sleep(400); await shot('/tmp/ui-v37-mindnote.png');

// 设置「功能」分区文案
await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));closeSlash();openSettings();await wait(250);
const nav=[...document.querySelectorAll('.set-nav-item')].find(x=>x.textContent.trim()==='功能');if(nav)nav.click();await wait(250);})()`);
await sleep(300); await shot('/tmp/ui-v37-settings.png');
console.log('saved 5 shots');
ws.close(); chrome.kill(); process.exit(0);
