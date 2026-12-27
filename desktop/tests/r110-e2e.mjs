import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9110;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9761;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1500,900', '--user-data-dir=/tmp/r110e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 520) : '')); };

// T1 飞书「引用文档」多种序列化形态 → 蓝色文档链接（doc-ref-link），绝不生成人员胶囊
const t1 = await ev(`(()=>{
const html='<p>作为迭代方向；</p>'+
'<p><span class="docx-mention" data-doc-token="doxcnTes1">示例调研报告</span></p>'+
'<p><span class="docx-mention">示例调研报告（无属性）</span></p>'+
'<p><span class="mention" data-type="mention">301.4【示例专项】能源管理规则</span></p>'+
'<p><span class="docx-doc-link"><span class="docx-icon"></span>示例调研报告2</span></p>'+
'<p><span class="doc-ref" data-doc-url="https://x.feishu.cn/docx/doxcnAAA"><svg viewBox="0 0 24 24"><rect/></svg>需求评审文档</span></p>';
const tpl=document.createElement('div');tpl.innerHTML=sanitizeHTML(html);
const refs=[...tpl.querySelectorAll('.doc-ref-link')].map(x=>({t:x.textContent.trim(),ico:!!x.querySelector('.doc-ref-ico svg'),tag:x.tagName,href:x.getAttribute('href')||'',tok:x.getAttribute('data-doc-token')||''}));
const chips=[...tpl.querySelectorAll('.cc-person')].map(c=>c.dataset.person);
return{refs,chips};})()`);
ok('T1 飞书引用文档转蓝色文档链接、不转人员胶囊', t1 && t1.chips.length === 0 && t1.refs.length === 5
  && t1.refs.every(r => r.ico && r.t) && t1.refs.some(r => r.t === '示例调研报告' && r.tok === 'doxcnTes1')
  && t1.refs.some(r => r.t.includes('无属性')) && t1.refs.some(r => r.t.includes('能源管理'))
  && t1.refs.some(r => r.tag === 'A' && r.href.includes('docx/doxcnAAA')), JSON.stringify(t1));

// T2 真正的人员 @ 提及仍正常转人员胶囊（@文本 / data-user-id / 纯中文短名 / 联系人名单）
const t2 = await ev(`(()=>{
state.people=Array.isArray(state.people)?state.people:[];if(!state.people.includes('顾清和'))state.people.push('顾清和');
const html='<p><span class="docx-mention" data-user-id="u2">@李四</span> 负责，<span class="mention">@张三</span> 评审，'+
'<span class="mention">顾清和</span> 确认，<span class="docx-mention" data-user-id="u3">赵六</span> 审批。</p>';
const tpl=document.createElement('div');tpl.innerHTML=sanitizeHTML(html);
const chips=[...tpl.querySelectorAll('.cc-person')].map(c=>c.dataset.person+':'+(c.querySelector('.cc-avatar')?'av':''));
const refs=tpl.querySelectorAll('.doc-ref-link').length;
return{chips,refs};})()`);
ok('T2 真正的人员 @ 提及仍转人员胶囊', t2 && t2.refs === 0 && t2.chips.length === 4
  && ['李四:av','张三:av','顾清和:av','赵六:av'].every(x => t2.chips.includes(x)), JSON.stringify(t2));

// T3 粘贴到编辑器：引用文档出现在正文中呈现为文档链接，而不是联系人胶囊
const t3 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
newDoc(null);await w(350);const ed=document.querySelector('#editor');ed.focus();
const dt=new DataTransfer();
dt.setData('text/html','<p>作为迭代方向；</p><p><span class="docx-mention" data-doc-token="doxcnTes1">示例调研报告</span></p>');
ed.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:dt}));await w(500);
const ref=ed.querySelector('.doc-ref-link');
return{hasRef:!!ref,txt:ref?ref.textContent.trim():'',chip:ed.querySelectorAll('.cc-person').length,ico:!!(ref&&ref.querySelector('.doc-ref-ico'))};})()`);
ok('T3 粘贴后正文为文档链接而非联系人胶囊', t3 && t3.hasRef && t3.txt === '示例调研报告' && t3.chip === 0 && t3.ico, JSON.stringify(t3));

// T4 版本 V4.5.30 + 更新日志含「引用文档」说明
const t4 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await w(240);const v=document.querySelector('.ver-badge');const log=document.querySelector('.changelog');closeModal();
return{ver:v?v.textContent.trim():'',appVer:APP_VERSION,hasLog:!!(log&&log.textContent.includes('V4.5.30')),hasRef:!!(log&&log.textContent.includes('引用文档'))};})()`);
ok('T4 版本 V4.5.30 + 更新日志', t4 && t4.ver === 'V4.5.30' && t4.appVer === 'V4.5.30' && t4.hasLog && t4.hasRef, JSON.stringify(t4));

const pass = R.filter(x => x.p).length;
console.log(`\n结果 ${pass}/${R.length}` + (errs.length ? '\n异常: ' + errs.slice(0, 2).join(' | ') : ''));
server.kill(); chrome.kill(); process.exit(pass === R.length ? 0 : 1);