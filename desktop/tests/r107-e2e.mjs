import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9107;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9758;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1500,900', '--user-data-dir=/tmp/r107e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 520) : '')); };

// T1 飞书根容器包裹的文档：手柄按语义块精确对齐（标题/列表项/段落/ace-line）
const t1 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
newDoc(null);await w(350);
const ed=document.querySelector('#editor');
ed.innerHTML='<div data-lark-html-role="root"><h1 id="h1">一、需求背景</h1><ul><li id="li1"><div>需求编号：26113270</div></li><li id="li2"><div>提出部门：中台&amp;增值服务-示例项目</div></li><li id="li3"><div>业务期望上线时间：20270105</div></li></ul><p id="p1">普通段落</p><div id="ace" class="ace-line">飞书段落文本</div></div>';
initAllBlocks(ed);await w(160);
const handle=document.querySelector('#blkHandle');
const R=el=>{const r=el.getBoundingClientRect();return{top:+r.top.toFixed(1),cy:+((r.top+r.height/2)).toFixed(1),left:+r.left.toFixed(1),h:+r.height.toFixed(1)}};
const probe=(el)=>{const r=el.getBoundingClientRect();el.dispatchEvent(new MouseEvent('mousemove',{bubbles:true,clientX:Math.round(r.left+40),clientY:Math.round(r.top+r.height/2)}));};
const out={};
// 依次悬停 h1 / li2 / p1 / ace-line，记录手柄中心与目标块中心偏差、类型徽标
for(const [k,id] of [['h1','#h1'],['li2','#li2'],['p1','#p1'],['ace','#ace']]){
  const el=ed.querySelector(id);probe(el);await w(280);
  const hr=R(handle), er=R(el);const ty=document.querySelector('#bhType');
  out[k]={dy:+Math.abs(hr.cy-er.cy).toFixed(1),shown:handle.classList.contains('show'),type:(ty.textContent||'').trim(),cls:ty.className,
    handleH:hr.h,elH:er.h};
}
return out;})()`);
ok('T1 根容器文档下手柄与标题/列表项/段落/ace-line 居中对齐', t1 && ['h1','li2','p1','ace'].every(k=>t1[k]&&t1[k].shown&&t1[k].dy<=1.5)
  && t1.h1.type==='H1' && t1.li2.cls.includes('lst') && t1.p1.type==='T' && t1.ace.type==='T', JSON.stringify(t1));

// T2 悬停高亮也只作用于当前语义块
const t2 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
const ed=document.querySelector('#editor');const li=ed.querySelector('#li2');const wrap=ed.querySelector('[data-lark-html-role]');
const r=li.getBoundingClientRect();li.dispatchEvent(new MouseEvent('mousemove',{bubbles:true,clientX:Math.round(r.left+40),clientY:Math.round(r.top+r.height/2)}));
await w(120);document.querySelector('#blkHandle').dispatchEvent(new MouseEvent('mouseenter',{bubbles:true}));await w(100);
const res={li:li.classList.contains('blk-hover'),wrap:wrap.classList.contains('blk-hover'),bg:getComputedStyle(li).backgroundColor};
document.querySelector('#blkHandle').dispatchEvent(new MouseEvent('mouseleave',{bubbles:true}));
return res;})()`);
ok('T2 根容器文档悬停手柄只高亮当前列表项', t2 && t2.li && !t2.wrap && t2.bg !== 'rgba(0, 0, 0, 0)', JSON.stringify(t2));

// T3 版本 V4.5.30 + 更新日志
const t3 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await w(240);const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');closeModal();return{v:v?v.textContent.trim():'',appVer:APP_VERSION,hasLog:!!(log&&log.textContent.includes('V4.5.30')),hasFix:!!(log&&log.textContent.includes('语义块'))};})()`);
ok('T3 版本 V4.5.30 + 更新日志', t3 && t3.v === 'V4.5.30' && t3.appVer === 'V4.5.30' && t3.hasLog && t3.hasFix, JSON.stringify(t3));

const pass = R.filter(x => x.p).length;
console.log(`\n结果 ${pass}/${R.length}` + (errs.length ? '\n异常: ' + errs.slice(0, 2).join(' | ') : ''));
server.kill(); chrome.kill(); process.exit(pass === R.length ? 0 : 1);
