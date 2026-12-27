import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const sleep = ms => new Promise(r => setTimeout(r, ms)); const P = 9642;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars', '--remote-debugging-port=' + P, '--window-size=1440,900', '--user-data-dir=/tmp/s50' + P + '-' + Date.now(), 'file:///path/to/cloudcat/desktop/dist/index.html'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page'); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map();
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return r.result?.result?.value; };
const shot = async path => { const s = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(path, Buffer.from(s.result.data, 'base64')); };
await send('Runtime.enable'); await send('Page.enable'); await sleep(2200);

// 1) 收起态 + hover 标签图标：只应有一个提示
await ev(`(()=>{document.querySelector('.app').classList.add('collapsed');renderSidebar();})()`);
await sleep(300);
const box = await ev(`(()=>{const b=document.querySelector('#miniRail .mr-btn[data-mr="tags"]');const r=b.getBoundingClientRect();return{x:r.left+r.width/2,y:r.top+r.height/2}})()`);
await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y });
await sleep(350); await shot('/tmp/ui-v32-rail-tip.png');

// 2) 展开态：工作区栏目收起（露出 chevron）+ 标签筛选的横向清除按钮
await ev(`(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
document.querySelector('.app').classList.remove('collapsed');
const g=document.querySelector('.nav-group[data-group="workspace"]');g.querySelector('.nav-group-hd').click();
state.tagFilter='';state.view='all';renderSidebar();await wait(200);})()`);
await sleep(300);
const hdBox = await ev(`(()=>{const r=document.querySelector('.nav-group[data-group="tools"] .nav-group-hd').getBoundingClientRect();return{x:r.left+60,y:r.top+r.height/2}})()`);
await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: hdBox.x, y: hdBox.y });
await sleep(300); await shot('/tmp/ui-v32-groups.png');

// 3) 设置面板里的删除历史版本
await ev(`(()=>{openSettings();})()`); await sleep(350);
await ev(`(()=>{const el=[...document.querySelectorAll('.set-nav *')].find(x=>x.textContent.trim()==='备份与版本');if(el)el.click();})()`);
await sleep(300);
await shot('/tmp/ui-v32-settings.png');
await ev(`(()=>{closeModal();})()`);

// 4) 悬停大纲与顶栏融合
await ev(`(()=>{state.settings.outlinePinned=false;$('#outlinePeek').dispatchEvent(new MouseEvent('mouseenter',{bubbles:false}));})()`);
await sleep(350); await shot('/tmp/ui-v32-outline.png');
console.log('saved 4 shots');
ws.close(); chrome.kill(); process.exit(0);
