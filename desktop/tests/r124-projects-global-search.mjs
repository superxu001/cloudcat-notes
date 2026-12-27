// V4.19.0 项目模块全局搜索（放大镜 + 语雀式命令面板）回归测试
// 运行：node tests/r124-projects-global-search.mjs（需先 npm run prepare 生成 dist）
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9128;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(700);
const P = 9782;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1500,950', '--user-data-dir=/tmp/r124p' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/projects.html'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(250); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes('/projects.html')); if (t) break; } catch (e) { } }
if (!t) { console.error('无法连接 Chrome 调试端口'); server.kill(); chrome.kill(); process.exit(1); }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(1200);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 600) : '')); };
const key = k => ev(`document.dispatchEvent(new KeyboardEvent('keydown',{key:${JSON.stringify(k)},bubbles:true,cancelable:true})); 1`);
const typeQ = q => ev(`(()=>{const i=document.querySelector('#globalSearchInput'); i.value=${JSON.stringify(q)}; i.dispatchEvent(new Event('input',{bubbles:true})); return 1;})()`);

await ev(`(()=>{
  ProjectsModule.setCatalog({docs:[],people:[],tasks:[
    {id:'t1',title:'核对示例需求',done:false,due:'2026-12-30',priority:2,list:'收集箱'},
    {id:'t2',title:'完成示例接口联调',done:true,due:'2026-12-20',priority:3,list:'工作'},
    {id:'t3',title:'整理周报',done:false,due:null,priority:0,list:'收集箱'}
  ],events:[]});
  ProjectsModule.setData({version:1,projects:[
    {id:'p1',key:'DEMO-BILLING',name:'示例需求',desc:'示例需求结算与对账',color:'#3370ff',status:'active',health:'on_track',priority:'P0',owner:'周予安',members:[{name:'周予安',role:'负责人'}],taskIds:['t1'],requirements:[
      {id:'r1',title:'示例需求结算',desc:'',status:'developing',priority:'P1',people:['周予安']},
      {id:'r2',title:'示例规则配置',desc:'',status:'planned',priority:'P2',people:['周予安']}
    ]},
    {id:'p2',key:'DEMO-TRANS',name:'示例承运',desc:'示例承运业务管理',color:'#12a150',status:'active',health:'on_track',priority:'P1',owner:'周予安',members:[{name:'周予安',role:'负责人'}],taskIds:['t2'],requirements:[
      {id:'r3',title:'示例单据上传',desc:'',status:'testing',priority:'P1',people:['周予安']},
      {id:'r4',title:'示例接口联调',desc:'',status:'developing',priority:'P0',people:['周予安']}
    ]},
    {id:'p3',key:'DEMO-DAILY',name:'日常需求',desc:'日常零散需求',color:'#d97706',status:'planning',health:'on_track',priority:'P2',owner:'沈知夏',members:[{name:'沈知夏',role:'负责人'}],taskIds:[],requirements:[
      {id:'r5',title:'日常问题收集',desc:'',status:'backlog',priority:'P2',people:['沈知夏']}
    ]}
  ],ui:{filter:'all',search:'旧关键词',selectedId:'p1',tab:'overview'}});
})()`); await sleep(200);

const t1 = await ev(`(()=>{const b=document.querySelector('.side-search-btn'),r=b?.getBoundingClientRect();return {old:!document.querySelector('#projSearch'),btn:!!b,svg:!!b?.querySelector('svg'),txt:b?.textContent.trim(),w:r?.width,items:document.querySelectorAll('.p-item').length,search:ProjectsModule.getData().ui.search};})()`);
ok('T1 侧栏搜索框改为放大镜图标按钮，旧搜索框移除，旧关键词不再过滤项目', t1.old && t1.btn && t1.svg && t1.txt === '' && t1.w === 30 && t1.items === 3 && t1.search === '', JSON.stringify(t1));

await ev(`document.querySelector('.side-search-btn').click()`); await sleep(150);
const t2 = await ev(`(()=>{const l=document.querySelector('#searchLayer'),p=document.querySelector('.search-panel'),i=document.querySelector('#globalSearchInput'),r=p?.getBoundingClientRect();return {layer:!!l,panelW:r?.width,top:r?.top,focused:document.activeElement===i,ph:i?.placeholder,rows:document.querySelectorAll('.search-row').length,groups:[...document.querySelectorAll('.search-sec')].map(x=>x.textContent.trim()),foot:document.querySelector('.search-foot')?.textContent||''};})()`);
ok('T2 点击放大镜弹出居中搜索面板，空关键词显示项目列表，输入框自动聚焦', t2.layer && t2.panelW > 600 && t2.panelW <= 640 && t2.top >= 80 && t2.focused && t2.rows === 3 && t2.groups[0].startsWith('项目') && t2.foot.includes('全局搜索项目、编号、需求与待办'), JSON.stringify(t2));

await typeQ('tms-bill'); await sleep(100);
const t3 = await ev(`(()=>{const r=document.querySelector('.search-row');return {groups:document.querySelectorAll('.search-group').length,t:r?.querySelector('.search-row-title')?.textContent,key:r?.querySelector('.search-key')?.textContent,mark:r?.querySelector('.search-key mark')?.textContent,on:r?.classList.contains('on')};})()`);
ok('T3 支持按项目编号模糊搜索并高亮命中', t3.groups === 1 && t3.t === '示例需求' && /tms-bill/i.test(t3.mark || '') && t3.on, JSON.stringify(t3));
await key('Enter'); await sleep(130);
const t3b = await ev(`({closed:!document.querySelector('#searchLayer'),sel:document.querySelector('.p-item.on .p-key')?.textContent,tab:document.querySelector('.tab.on')?.dataset.tab})`);
ok('T3b 回车打开项目结果回到项目概览', t3b.closed && t3b.sel === 'DEMO-BILLING' && t3b.tab === 'overview', JSON.stringify(t3b));

await ev(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'k',metaKey:true,bubbles:true,cancelable:true})); 1`); await sleep(130);
const opened = await ev(`!!document.querySelector('#searchLayer')`);
await typeQ('回单'); await sleep(100);
const t4 = await ev(`({reqs:[...document.querySelectorAll('.search-group[data-search-group="reqs"] .search-row')].map(r=>({t:r.querySelector('.search-row-title')?.textContent,sub:r.querySelector('.search-row-sub')?.textContent,key:r.querySelector('.search-key')?.textContent})),tasks:[...document.querySelectorAll('.search-group[data-search-group="tasks"] .search-row')].map(r=>({t:r.querySelector('.search-row-title')?.textContent,sub:r.querySelector('.search-row-sub')?.textContent}))})`);
ok('T4 全局搜索需求与待办：当前选中 DEMO-BILLING 仍可搜到 DEMO-TRANS 的需求和待办', opened && t4.reqs.length === 2 && t4.reqs.every(x => x.sub.includes('DEMO-TRANS')) && t4.tasks.some(x => x.t === '完成示例接口联调' && x.sub.includes('DEMO-TRANS')), JSON.stringify(t4));

await typeQ('示例单据回单'); await sleep(80);
await ev(`document.querySelector('.search-group[data-search-group="reqs"] .search-row').click()`); await sleep(180);
const t5 = await ev(`({closed:!document.querySelector('#searchLayer'),sel:document.querySelector('.p-item.on .p-key')?.textContent,tab:document.querySelector('.tab.on')?.dataset.tab,hit:document.querySelector('.req-card[data-id="r3"]')?.classList.contains('search-hit')})`);
ok('T5 点击需求结果跳转所属项目需求页并高亮目标卡片', t5.closed && t5.sel === 'DEMO-TRANS' && t5.tab === 'reqs' && t5.hit, JSON.stringify(t5));

await ev(`document.querySelector('.side-search-btn').click()`); await sleep(120); await typeQ('示例接口'); await sleep(80);
await ev(`document.querySelector('.search-group[data-search-group="tasks"] .search-row').click()`); await sleep(180);
const t6 = await ev(`({closed:!document.querySelector('#searchLayer'),sel:document.querySelector('.p-item.on .p-key')?.textContent,tab:document.querySelector('.tab.on')?.dataset.tab,hit:document.querySelector('.rel-row[data-task-id="t2"]')?.classList.contains('search-hit')})`);
ok('T6 点击已关联待办结果跳转所属项目待办页并高亮目标行', t6.closed && t6.sel === 'DEMO-TRANS' && t6.tab === 'tasks' && t6.hit, JSON.stringify(t6));

await ev(`document.querySelector('.side-search-btn').click()`); await sleep(120); await typeQ('REQ-02'); await sleep(100);
const t7 = await ev(`[...document.querySelectorAll('.search-group[data-search-group="reqs"] .search-row')].map(r=>({t:r.querySelector('.search-row-title')?.textContent,key:r.querySelector('.search-key')?.textContent,mark:r.querySelector('.search-key mark')?.textContent}))`);
ok('T7 支持按需求编号 REQ-02 跨项目搜索', t7.length === 2 && t7.every(x => x.key === 'REQ-02' && x.mark === 'REQ-02') && t7.some(x => x.t === '示例接口联调'), JSON.stringify(t7));

await typeQ('整理周报'); await sleep(100);
const t8 = await ev(`({sub:document.querySelector('.search-row-sub')?.textContent,groups:[...document.querySelectorAll('.search-group')].map(g=>g.dataset.searchGroup)})`);
await key('Escape'); await sleep(80);
const t8b = await ev(`!document.querySelector('#searchLayer')`);
await ev(`document.querySelector('.side-search-btn').click()`); await sleep(120); await typeQ('整理周报'); await sleep(80);
await key('Enter'); await sleep(120);
const t8c = await ev(`({closed:!document.querySelector('#searchLayer'),toast:document.querySelector('#toast')?.textContent||''})`);
ok('T8 未关联项目的全局待办可搜索；Esc 关闭；回车打开未关联待办给出宿主跳转提示', t8.groups.join() === 'tasks' && t8.sub.includes('未关联项目') && t8b && t8c.closed && t8c.toast.includes('跳转到待办'), JSON.stringify({ t8, t8b, t8c }));

await ev(`document.querySelector('.side-search-btn').click()`); await sleep(120);
const n0 = await ev(`document.querySelector('.search-row.on .search-row-title')?.textContent`);
await key('ArrowDown'); await sleep(50);
const n1 = await ev(`document.querySelector('.search-row.on .search-row-title')?.textContent`);
await key('ArrowUp'); await sleep(50);
const n2 = await ev(`document.querySelector('.search-row.on .search-row-title')?.textContent`);
await typeQ('zzzz'); await sleep(80);
const empty = await ev(`document.querySelector('.search-empty')?.textContent||''`);
await ev(`document.querySelector('#searchLayer').click()`); await sleep(80);
const backdrop = await ev(`!document.querySelector('#searchLayer')`);
ok('T9 ↑↓ 切换高亮、无结果空态、点击遮罩关闭', n0 === '示例需求' && n1 === '示例承运' && n2 === '示例需求' && empty.includes('没有找到「zzzz」') && backdrop, JSON.stringify({ n0, n1, n2, empty, backdrop }));

await ev(`ProjectsModule.setTheme('dark')`); await sleep(80);
await ev(`document.querySelector('.side-search-btn').click()`); await sleep(120); await typeQ('示例接口'); await sleep(80);
const t10 = await ev(`(()=>{const p=document.querySelector('.search-panel');return {theme:document.documentElement.dataset.theme,bg:p?getComputedStyle(p).backgroundColor:''};})()`);
ok('T10 深色主题下搜索面板样式正常', t10.theme === 'dark' && t10.bg !== 'rgb(255, 255, 255)', JSON.stringify(t10));

const passed = R.filter(x => x.p).length;
console.log('ERRS', errs);
console.log(`SUMMARY ${passed}/${R.length} passed`);
ws.close(); server.kill(); chrome.kill();
if (errs.length || passed !== R.length) process.exitCode = 1;
