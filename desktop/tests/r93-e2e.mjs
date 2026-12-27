import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9093;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(1200);
const P = 9739;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1500,900', '--user-data-dir=/tmp/r93e' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes(String(PORT))); if (t) break; } catch (e) { } }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(3200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 520) : '')); };

// T1 豆包风浮动工具栏验收（computed style）
const t1 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));
state.settings=state.settings||{};delete state.settings.lastTextColor;delete state.settings.lastHighlight;
renderBubble();bubble().classList.add('show');await w(200);
const b=bubble();const cs=getComputedStyle(b);
const q=s=>b.querySelector(s);const rect=e=>e?e.getBoundingClientRect():null;
const btns=[...b.querySelectorAll(':scope > button')];const first=btns[0];
const bold=q('[data-b="bold"]'),s=q('[data-b="strikeThrough"]'),it=q('[data-b="italic"]'),u=q('[data-b="underline"]');
const list=q('[data-b="list"]'),align=q('[data-b="align"]'),block=q('[data-b="block"]');
const link=q('[data-b="link"]'),code=q('[data-b="code"]'),size=q('[data-b="size"]');
const lsvg=q('[data-b="list"] svg:not(.caret)'),caret=q('[data-b="list"] svg.caret');
const seps=[...b.querySelectorAll('.bsep')];
const order=[...b.querySelectorAll('button')].map(x=>x.dataset.b);
const cA=q('.b-color-a');const hi=q('[data-b="highlight-apply"] path[fill]');
const bb=bold.querySelector('b');const csb=bb?getComputedStyle(bb):null;
const sepRect=seps[0]?rect(seps[0]):null;
const b1=rect(bold),s1=rect(s);
const btnCs=getComputedStyle(bold);
return{
 h:cs.height,radius:cs.borderRadius,bw:cs.borderTopWidth,bc:cs.borderTopColor,bg:cs.backgroundColor,bs:cs.boxShadow,pl:cs.paddingLeft,pr:cs.paddingRight,gap:cs.gap,
 firstW:Math.round(rect(first).width),firstH:Math.round(rect(first).height),color:btnCs.color,
 boldW:Math.round(b1.width),boldH:Math.round(b1.height),centerDist:Math.round(rect(s).left+rect(s).width/2-(b1.left+b1.width/2)),
 listW:Math.round(rect(list).width),listH:Math.round(rect(list).height),alignW:Math.round(rect(align).width),blockW:Math.round(rect(block).width),sizeW:Math.round(rect(size).width),
 svgW:Math.round(rect(lsvg).width),svgStroke:getComputedStyle(lsvg).strokeWidth,caretW:Math.round(rect(caret).width),caretColor:getComputedStyle(caret).color,caretStroke:getComputedStyle(caret).strokeWidth,
 seps:seps.length,sepW:sepRect?Math.round(sepRect.width):0,sepH:sepRect?Math.round(sepRect.height):0,sepBg:seps[0]?getComputedStyle(seps[0]).backgroundColor:'',
 order:order.join(','),bWeight:csb?csb.fontWeight:'',bSize:csb?csb.fontSize:'',
 aColor:cA?getComputedStyle(cA).color:'',aDeco:cA?getComputedStyle(cA).textDecorationLine:'',hiFill:hi?hi.getAttribute('fill'):'',
 menuBefore:false};})()`);
const orderOk = t1 && t1.order === 'size,block,list,align,bold,strikeThrough,italic,underline,link,code,color-apply,color,highlight-apply,highlight';
ok('T1 BT-3.2 浮动工具条：容器 40/圆角10/按钮32/下拉40/分割线16/顺序（无小笔）',
  t1 && t1.h === '40px' && t1.radius === '10px' && t1.bw === '1px' && t1.bc === 'rgb(224, 229, 239)' && t1.bg === 'rgb(255, 255, 255)'
  && /rgba\(31, 35, 41, 0\.06\)/.test(t1.bs) && t1.pl === '6px' && t1.pr === '6px' && t1.gap === '2px'
  && t1.firstW === 32 && t1.firstH === 32 && t1.color === 'rgb(32, 41, 65)' && t1.boldW === 32 && t1.boldH === 32 && t1.centerDist === 34
  && t1.listW === 40 && t1.listH === 32 && t1.alignW === 40 && t1.blockW === 54 && t1.sizeW === 32
  && t1.svgW === 16 && t1.svgStroke === '1.7px' && t1.caretW === 12 && t1.caretColor === 'rgb(105, 118, 141)' && t1.caretStroke === '1.6px'
  && t1.seps === 1 && t1.sepW === 1 && t1.sepH === 16 && t1.sepBg === 'rgb(224, 229, 239)'
  && orderOk && t1.bWeight === '600' && t1.bSize === '15px'
  && t1.aColor === 'rgb(217, 62, 49)' && t1.aDeco === 'none' && t1.hiFill === '#FFC60A', JSON.stringify(t1));

// T2 回收站右键「清空回收站」：空白右键 → 菜单 → 确认 → 永久删除
const t2 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));newDoc(null);await w(400);
const now=Date.now();
state.docs.push({id:'d_trash_a',title:'待清空A',content:'<p>a</p>',deleted:true,created:now,updated:now});
state.docs.push({id:'d_trash_b',title:'待清空B',content:'<p>b</p>',deleted:true,created:now,updated:now});
state.docs.push({id:'d_keep_1',title:'保留文档K',content:'<p>k</p>',created:now,updated:now});
state.view='trash';renderSidebar();await w(250);
const sb=document.querySelector('#sbList');
sb.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:120,clientY:300}));await w(200);
const menu=document.querySelector('.ctx-menu');
const hasEmpty=!!menu&&/清空回收站/.test(menu.textContent||'');
let okBtn=false;
if(menu){const item=[...menu.querySelectorAll('*')].find(x=>x.children.length===0&&/清空回收站/.test(x.textContent||''));
  if(item){item.click();await w(260);const cf=document.querySelector('#modalRoot,.modal');
    const b=document.querySelector('[data-ok]');if(b){okBtn=true;b.click();await w(500);}}}
const tail={a:!!state.docs.find(d=>d.id==='d_trash_a'),b:!!state.docs.find(d=>d.id==='d_trash_b'),keep:!!state.docs.find(d=>d.id==='d_keep_1'),view:state.view};
state.docs=state.docs.filter(d=>d.id!=='d_keep_1');persist();
return{hasEmpty,okBtn,tail};})()`);
ok('T2 回收站右键清空回收站', t2 && t2.hasEmpty && t2.okBtn && t2.tail && !t2.tail.a && !t2.tail.b && t2.tail.keep && t2.tail.view === 'all', JSON.stringify(t2));

// T3 版本 V4.5.30
const t3 = await ev(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));openSettings();await w(240);const v=document.querySelector('.ver-badge');closeModal();return{v:v?v.textContent.trim():''};})()`);
ok('T3 版本 V4.5.30', t3 && t3.v === 'V4.5.30', JSON.stringify(t3));

const pass = R.filter(x => x.p).length;
console.log(`\n结果 ${pass}/${R.length}` + (errs.length ? '\n异常: ' + errs.slice(0, 2).join(' | ') : ''));
server.kill(); chrome.kill(); process.exit(pass === R.length ? 0 : 1);
