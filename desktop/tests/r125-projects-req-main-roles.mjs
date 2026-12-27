// V4.21.2 项目/需求回归测试
// 覆盖：项目交互调整 + 需求维度主R（主R紧凑头像标识 / 可搜索主R选择 / 状态极浅边框与上下弧形状态线 / 卡片展示 / 多需求区分 / 搜索 / 批量导入 / 旧数据兼容 / 深色主题）
// 运行：node tests/r125-projects-req-main-roles.mjs（需先 node scripts/prepare-web.mjs 生成 dist）
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../dist'); const PORT = 9131;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', DIR], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); await sleep(700);
const P = 9784;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + P, '--window-size=1500,950', '--user-data-dir=/tmp/r125p' + P + '-' + Date.now(), 'http://127.0.0.1:' + PORT + '/projects.html'], { stdio: 'ignore' });
let t = null; for (let i = 0; i < 50; i++) { await sleep(250); try { const l = await (await fetch(`http://127.0.0.1:${P}/json`)).json(); t = l.find(x => x.type === 'page' && x.url.includes('/projects.html')); if (t) break; } catch (e) { } }
if (!t) { console.error('无法连接 Chrome 调试端口'); server.kill(); chrome.kill(); process.exit(1); }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pm = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pm.has(m.id)) { pm.get(m.id)(m); pm.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || ''); });
await new Promise(r => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise(r => { const i = ++id; pm.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return { __err: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(1100);
const R = []; const ok = (n, c, d) => { R.push({ n, p: !!c }); console.log((c ? '✓' : '✗') + ' ' + n + (d !== undefined ? ' | ' + String(d).slice(0, 700) : '')); };
const escClose = `document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); 1`;
const roleSearch = `(key, q, pick) => { const inp = document.querySelector('#reqRoleInput_' + key); inp.focus(); inp.value = q; inp.dispatchEvent(new Event('input', { bubbles: true })); return inp; }`;

await ev(`(()=>{
  ProjectsModule.setCatalog({docs:[{id:'d1',title:'需求文档',folder:'项目',updated:1}],people:[
    {id:'p1',name:'沈知夏',dept:'产品部',role:'产品经理'},
    {id:'p2',name:'周予安',dept:'研发部',role:'后端工程师'},
    {id:'p3',name:'苏明远',dept:'质量部',role:'测试工程师'},
    {id:'p4',name:'林知夏',dept:'产品部',role:'产品经理'}
  ],tasks:[{id:'t1',title:'联调待办',done:false,due:'2026-12-30',priority:2,list:'工作'}],events:[{id:'e1',title:'评审会',start:'2026-12-26 10:00',end:'2026-12-26 11:00'}]});
  ProjectsModule.setData({version:1,projects:[{id:'p1',key:'DEMO-SPRING03',name:'示例专项',desc:'春节专项',color:'#3370ff',status:'planning',health:'on_track',priority:'P0',owner:'林知夏',members:[{name:'林知夏',role:'负责人'},{name:'周予安',role:'研发'}],docIds:['d1'],taskIds:['t1'],eventIds:['e1'],requirements:[
    {id:'r1',title:'示例流程管理',desc:'',status:'developing',priority:'P0',people:['林知夏'],docId:'d1',link:'',startDate:'',endDate:'',expectedLaunchDate:''},
    {id:'r2',title:'示例管理',desc:'',status:'testing',priority:'P1',people:['周予安','苏明远'],mainRoles:{product:'沈知夏',dev:'周予安',qa:'苏明远'},docId:'',link:'',startDate:'',endDate:'',expectedLaunchDate:''}
  ]}],ui:{filter:'all',search:'',selectedId:'p1',tab:'overview'}});
})()`); await sleep(250);

// ---------- 项目交互（沿用上一轮） ----------
const res = await ev(`[...document.querySelectorAll('.res-row')].map(r=>{const b=r.querySelector('.res-main b'),sub=b?.querySelector('.sub'),sum=b?.nextElementSibling;const br=b?.getBoundingClientRect(),sr=sub?.getBoundingClientRect(),r2=sum?.getBoundingClientRect();return {label:b?.childNodes[0]?.textContent.trim(),count:sub?.textContent.trim(),display:sub?getComputedStyle(sub).display:'',sameLine:!!(br&&sr&&Math.abs((br.top+br.bottom)/2-(sr.top+sr.bottom)/2)<=2),summaryBelow:!!(sr&&r2&&r2.top>=sr.bottom-1)};})`);
ok('T1 概览-关联资源：需求/笔记/待办/日程/人员数量与标题同行，摘要换行', res.length === 5 && res.every(x => x.display === 'inline' && x.sameLine && x.summaryBelow) && res.map(x => x.label + ' ' + x.count).join('|') === '需求 0/2|笔记 1|待办 0/1|日程 1|人员 2', JSON.stringify(res));
const editBtn = await ev(`(()=>{const b=document.querySelector('.dh-acts [data-act="edit-project"]'),r=b.getBoundingClientRect();return {txt:b.textContent.trim(),svg:!!b.querySelector('svg'),title:b.title,aria:b.getAttribute('aria-label'),w:Math.round(r.width),h:Math.round(r.height)};})()`);
ok('T2 编辑项目按钮仅展示图标（30×30，保留 title/aria-label）', editBtn.txt === '' && editBtn.svg && editBtn.title === '编辑项目' && editBtn.aria === '编辑项目' && editBtn.w === 30 && editBtn.h === 30, JSON.stringify(editBtn));
await ev(`document.querySelector('.tab[data-tab="reqs"]').click()`); await sleep(220);
const imp = await ev(`(()=>{const b=document.querySelector('[data-act="req-import"]'),r=b.getBoundingClientRect();return {txt:b.textContent.trim(),svg:!!b.querySelector('svg'),title:b.title,aria:b.getAttribute('aria-label'),w:Math.round(r.width),h:Math.round(r.height),cards:document.querySelectorAll('.req-card').length};})()`);
ok('T3a 需求页批量导入按钮仅展示图标（33×33）', imp.txt === '' && imp.svg && imp.title === '批量导入需求' && imp.aria === '批量导入需求' && imp.w === 33 && imp.h === 33, JSON.stringify(imp));

// ---------- 主R紧凑头像标识（不单独占一行） ----------
const cards0 = await ev(`[...document.querySelectorAll('.req-card')].map(c=>{const meta=c.querySelector('.req-meta'),roles=[...c.querySelectorAll('.req-role')];return {id:c.dataset.id,metaRoles:!!meta?.querySelector('.req-roles'),directRoles:!!c.querySelector(':scope > .req-roles'),names:roles.map(x=>x.dataset.name),short:roles.map(x=>x.querySelector('.rb')?.textContent||''),avSize:roles.map(x=>{const r=x.getBoundingClientRect();return [Math.round(r.width),Math.round(r.height)];}),metaH:Math.round(meta.getBoundingClientRect().height),tag:meta?.querySelector('.req-roles-tag')?.textContent||''};})`);
const c0r1 = cards0.find(c => c.id === 'r1'), c0r2 = cards0.find(c => c.id === 'r2');
ok('R1a 主R改为「主R」小头像+角色角标标识，嵌在 meta 行内，不再单独占一行', c0r1.names.length === 0 && c0r1.metaRoles === false && c0r2.metaRoles && c0r2.directRoles === false && c0r2.tag === '主R' && c0r2.short.join('|') === '产|研|测' && c0r2.avSize.every(s => s[0] <= 24 && s[1] <= 24) && c0r2.metaH <= 26, JSON.stringify(cards0));
ok('R1b 需求卡片主R标识保留完整无障碍/悬浮提示（角色：姓名）', c0r2.names.join('|') === '产品主R：沈知夏|研发主R：周予安|测试主R：苏明远' && c0r1.names.length === 0, JSON.stringify(c0r2.names));
const legacy = await ev(`(()=>{const r=ProjectsModule.getData().projects[0].requirements.find(x=>x.id==='r1');return {roles:r.mainRoles};})()`);
ok('R2 旧需求数据自动兼容为空主R结构', legacy.roles && legacy.roles.product === '' && legacy.roles.dev === '' && legacy.roles.qa === '', JSON.stringify(legacy));

// ---------- 需求弹窗：可搜索主R选择器 ----------
await ev(`document.querySelector('.req-card[data-id="r1"]').dispatchEvent(new MouseEvent('dblclick',{bubbles:true})); 1`); await sleep(240);
const m1 = await ev(`(()=>{
  const form=document.querySelector('#reqForm'), txt=form?.textContent||'';
  const start=document.querySelector('#reqStart')?.closest('.field')?.getBoundingClientRect();
  const launch=document.querySelector('#reqLaunch')?.closest('.field')?.getBoundingClientRect();
  const cols=getComputedStyle(document.querySelector('#reqRoleGrid')).gridTemplateColumns.split(' ').filter(Boolean);
  return {label:document.querySelector('#modalRoot .modal')?.getAttribute('aria-label'),fh:form?.querySelectorAll('.fh').length,banned:['计划对外发布','用于提前对齐排期与验收','从项目成员或联系人中选择','也可在下方手动补充','支持搜索云猫笔记中的文档','没有对应笔记时'].filter(x=>txt.includes(x)),
    startW:start?.width,launchW:launch?.width,span2:document.querySelector('#reqLaunch')?.closest('.field')?.classList.contains('span2'),
    roleLabels:[...document.querySelectorAll('#reqRoleGrid .req-role-item label')].map(x=>x.textContent.trim()),
    selects:document.querySelectorAll('#reqRoleGrid select').length,
    combos:document.querySelectorAll('#reqRoleGrid .role-combo').length,
    inputs:['product','dev','qa'].map(k=>({v:document.querySelector('#reqRoleInput_'+k)?.value,role:document.querySelector('#reqRoleInput_'+k)?.getAttribute('role'),ph:document.querySelector('#reqRoleInput_'+k)?.placeholder})),
    cols:cols.length};
})()`);
ok('T4 需求弹窗：去掉字段说明文案、预计上线日期与实际时间同宽；三列主R横向排布', m1.label === '编辑需求' && m1.fh === 0 && m1.banned.length === 0 && Math.abs(m1.startW - m1.launchW) < 1 && m1.span2 === false, JSON.stringify({ ...m1, inputs: undefined }));
ok('R3a 主R三列由原生 select 改为可搜索组合框（3 个 combobox 输入框）', m1.roleLabels.join() === '产品主R,研发主R,测试主R' && m1.selects === 0 && m1.combos === 3 && m1.inputs.every(x => x.role === 'combobox' && x.v === '' && /搜索/.test(x.ph || '')) && m1.cols === 3, JSON.stringify({ labels: m1.roleLabels, selects: m1.selects, combos: m1.combos, inputs: m1.inputs, cols: m1.cols }));

const list0 = await ev(`(()=>{const inp=document.querySelector('#reqRoleInput_product'); inp.focus(); inp.value=''; inp.dispatchEvent(new Event('input',{bubbles:true})); const pop=document.querySelector('#reqRoleList_product'); return {open:document.querySelector('[data-role-combo="product"]').classList.contains('open'),hidden:pop.hidden,opts:[...pop.querySelectorAll('[data-role-opt]')].map(x=>x.dataset.roleOpt),meta:[...pop.querySelectorAll('.role-opt-meta')].map(x=>x.textContent.trim())};})()`);
ok('R3b 主R输入框聚焦展开候选，包含项目成员与联系人并显示角色/部门', list0.open && !list0.hidden && ['', '沈知夏', '周予安', '苏明远', '林知夏'].every(n => list0.opts.includes(n)) && list0.meta.some(x => x.includes('产品经理')) && list0.meta.some(x => x.includes('后端工程师')), JSON.stringify(list0));

const f1 = await ev(`(()=>{const inp=document.querySelector('#reqRoleInput_product'); inp.focus(); inp.value='陈'; inp.dispatchEvent(new Event('input',{bubbles:true})); return [...document.querySelectorAll('#reqRoleList_product [data-role-opt]')].map(x=>x.dataset.roleOpt);})()`);
await ev(`document.querySelector('#reqRoleList_product [data-role-opt="沈知夏"]').click(); 1`); await sleep(120);
const p1 = await ev(`(()=>{const c=document.querySelector('[data-role-combo="product"]');return {val:document.querySelector('#reqRoleInput_product').value,hid:document.querySelector('#reqRole_product').value,open:c.classList.contains('open'),popHid:document.querySelector('#reqRoleList_product').hidden,clearHidden:document.querySelector('[data-role-clear="product"]').hidden};})()`);
ok('R3c 输入姓名即时过滤，点击候选项选中并回填隐藏字段', f1.join() === '沈知夏' && p1.val === '沈知夏' && p1.hid === '沈知夏' && !p1.open && p1.popHid && !p1.clearHidden, JSON.stringify({ f1, p1 }));

const f2 = await ev(`(()=>{const inp=document.querySelector('#reqRoleInput_dev'); inp.focus(); inp.value='后端'; inp.dispatchEvent(new Event('input',{bubbles:true})); return [...document.querySelectorAll('#reqRoleList_dev [data-role-opt]')].map(x=>x.dataset.roleOpt);})()`);
await ev(`document.querySelector('#reqRoleList_dev [data-role-opt="周予安"]').click(); 1`); await sleep(100);
const f3 = await ev(`(()=>{const inp=document.querySelector('#reqRoleInput_qa'); inp.focus(); inp.value='测'; inp.dispatchEvent(new Event('input',{bubbles:true})); return [...document.querySelectorAll('#reqRoleList_qa [data-role-opt]')].map(x=>x.dataset.roleOpt);})()`);
await ev(`(()=>{const inp=document.querySelector('#reqRoleInput_qa'); inp.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true})); inp.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})); return 1;})()`); await sleep(120);
const p2 = await ev(`({dev:document.querySelector('#reqRoleInput_dev').value,devHid:document.querySelector('#reqRole_dev').value,qa:document.querySelector('#reqRoleInput_qa').value,qaHid:document.querySelector('#reqRole_qa').value})`);
ok('R3d 支持按角色/部门搜索（后端→周予安、测→苏明远），并可用方向键+回车选中', f2.join() === '周予安' && f3.join() === '苏明远' && p2.dev === '周予安' && p2.devHid === '周予安' && p2.qa === '苏明远' && p2.qaHid === '苏明远', JSON.stringify({ f2, f3, p2 }));

const noHit = await ev(`(()=>{const inp=document.querySelector('#reqRoleInput_product'); inp.focus(); inp.value='不存在的人'; inp.dispatchEvent(new Event('input',{bubbles:true})); const pop=document.querySelector('#reqRoleList_product'); const empty=pop.querySelector('.role-combo-empty')?.textContent||''; const n=pop.querySelectorAll('[data-role-opt]').length; inp.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); return {empty,n,openAfter:document.querySelector('[data-role-combo="product"]').classList.contains('open'),valAfter:inp.value,modalOpen:!!document.querySelector('#reqForm')};})()`);
ok('R3e 无匹配时给出提示；Esc 仅关闭候选层并恢复已选值，不关闭需求弹窗', noHit.empty.includes('没有匹配') && noHit.n === 0 && !noHit.openAfter && noHit.valAfter === '沈知夏' && noHit.modalOpen, JSON.stringify(noHit));

// 保存 r1 的主R
await ev(`document.querySelector('#reqForm button[type="submit"]').click()`); await sleep(350);
const after1 = await ev(`(()=>{const p=ProjectsModule.getData().projects[0],r=p.requirements.find(x=>x.id==='r1');const card=document.querySelector('.req-card[data-id="r1"]');return {roles:r.mainRoles,people:r.people,names:[...card.querySelectorAll('.req-role')].map(x=>x.dataset.name),inMeta:!!card.querySelector('.req-meta .req-roles'),direct:!!card.querySelector(':scope > .req-roles')};})()`);
ok('R4 保存写入需求级 mainRoles，卡片在 meta 行展示紧凑主R标识，不篡改参与人员', after1.roles.product === '沈知夏' && after1.roles.dev === '周予安' && after1.roles.qa === '苏明远' && after1.people.join() === '林知夏' && after1.names.join('|') === '产品主R：沈知夏|研发主R：周予安|测试主R：苏明远' && after1.inMeta && !after1.direct, JSON.stringify(after1));

// 编辑 r2：回填、搜索替换、清空、验证需求间独立
await ev(`document.querySelector('.req-card[data-id="r2"]').dispatchEvent(new MouseEvent('dblclick',{bubbles:true})); 1`); await sleep(240);
const pre2 = await ev(`(()=>{return {vals:['product','dev','qa'].map(k=>document.querySelector('#reqRoleInput_'+k).value),hids:['product','dev','qa'].map(k=>document.querySelector('#reqRole_'+k).value),clear:['product','dev','qa'].map(k=>!document.querySelector('[data-role-clear="'+k+'"]').hidden)};})()`);
ok('R5a 编辑需求时输入框回填本需求已有主R', pre2.vals.join() === '沈知夏,周予安,苏明远' && pre2.hids.join() === '沈知夏,周予安,苏明远' && pre2.clear.every(Boolean), JSON.stringify(pre2));
await ev(`(()=>{const inp=document.querySelector('#reqRoleInput_product'); inp.focus(); inp.value='许'; inp.dispatchEvent(new Event('input',{bubbles:true})); return 1;})()`); await sleep(120);
const f4 = await ev(`[...document.querySelectorAll('#reqRoleList_product [data-role-opt]')].map(x=>x.dataset.roleOpt)`);
await ev(`document.querySelector('#reqRoleList_product [data-role-opt="林知夏"]').click(); 1`); await sleep(100);
await ev(`document.querySelector('[data-role-clear="dev"]').click(); 1`); await sleep(120);
const cleared = await ev(`({devVal:document.querySelector('#reqRoleInput_dev').value,devHid:document.querySelector('#reqRole_dev').value,devClearHidden:document.querySelector('[data-role-clear="dev"]').hidden})`);
await ev(`document.querySelector('#reqForm button[type="submit"]').click()`); await sleep(350);
const after2 = await ev(`(()=>{const p=ProjectsModule.getData().projects[0];return p.requirements.map(r=>({id:r.id,roles:r.mainRoles,names:[...document.querySelectorAll('.req-card[data-id="'+r.id+'"] .req-role')].map(x=>x.dataset.name)}));})()`);
ok('R6 主R属于需求维度：沈知夏仅在 r1 为产品主R；r2 改为林知夏、清空研发主R，r1 不受影响', f4.join() === '林知夏' && cleared.devVal === '' && cleared.devHid === '' && cleared.devClearHidden && after2.find(r => r.id === 'r1').roles.product === '沈知夏' && after2.find(r => r.id === 'r1').roles.dev === '周予安' && after2.find(r => r.id === 'r2').roles.product === '林知夏' && after2.find(r => r.id === 'r2').roles.dev === '' && after2.find(r => r.id === 'r2').names.join('|') === '产品主R：林知夏|测试主R：苏明远' && after2.find(r => r.id === 'r1').names.join('|') === '产品主R：沈知夏|研发主R：周予安|测试主R：苏明远', JSON.stringify({ f4, cleared, after2 }));

// ---------- 参与人选择器 / 项目成员页不展示人员级主R ----------
await ev(`document.querySelector('.req-card[data-id="r1"]').dispatchEvent(new MouseEvent('dblclick',{bubbles:true})); 1`); await sleep(220);
await ev(`document.querySelector('[data-act="req-pick-people"]').click()`); await sleep(230);
const picks = await ev(`[...document.querySelectorAll('.subpick .pick-row')].map(x=>x.innerText.replace(/\\n/g,' | '))`);
ok('R7 参与人选择器不把主R当作人员属性展示', picks.length >= 4 && picks.every(x => !x.includes('产品主R') && !x.includes('研发主R') && !x.includes('测试主R')), JSON.stringify(picks.slice(0, 2)));
await ev(escClose); await sleep(110); await ev(escClose); await sleep(160);
await ev(`document.querySelector('.tab[data-tab="members"]').click()`); await sleep(200);
const mem = await ev(`[...document.querySelectorAll('.mem-row')].map(r=>r.innerText.replace(/\\n/g,' | '))`);
ok('R8 项目参与人页不显示人员级主R标识', mem.length >= 2 && mem.every(x => !x.includes('产品主R') && !x.includes('研发主R') && !x.includes('测试主R')), JSON.stringify(mem.slice(0, 1)));

// ---------- 全局搜索按需求主R姓名/角色命中 ----------
await ev(`document.querySelector('.side-search-btn').click()`); await sleep(160);
await ev(`(()=>{const i=document.querySelector('#globalSearchInput');i.value='沈知夏';i.dispatchEvent(new Event('input',{bubbles:true}));})()`); await sleep(160);
const s1 = await ev(`[...document.querySelectorAll('.search-group[data-search-group="reqs"] .search-row')].map(r=>r.innerText.replace(/\\n/g,' | '))`);
ok('R9 全局搜索按需求主R姓名命中对应需求（仅沈知夏作为产品主R的 r1）', s1.length === 1 && s1[0].includes('示例流程管理') && !s1[0].includes('示例管理'), JSON.stringify(s1));
await ev(`(()=>{const i=document.querySelector('#globalSearchInput');i.value='研发主R';i.dispatchEvent(new Event('input',{bubbles:true}));})()`); await sleep(160);
const s2 = await ev(`[...document.querySelectorAll('.search-group[data-search-group="reqs"] .search-row')].map(r=>r.innerText.replace(/\\n/g,' | '))`);
ok('R10 全局搜索按主R角色命中对应需求（仅仍有研发主R的 r1）', s2.length === 1 && s2[0].includes('示例流程管理'), JSON.stringify(s2));
await ev(escClose); await sleep(120);

// ---------- 批量导入主R ----------
await ev(`document.querySelector('.tab[data-tab="reqs"]').click()`); await sleep(160);
await ev(`document.querySelector('[data-act="req-import"]').click()`); await sleep(180);
const impLabel = await ev(`document.querySelector('#modalRoot .modal')?.getAttribute('aria-label')`);
ok('T3b 点击批量导入图标仍可打开批量导入弹窗', impLabel === '批量导入需求', impLabel);
await ev(`(()=>{document.querySelector('#reqImportText').value=${JSON.stringify(JSON.stringify({ requirements: [{ title: '导入需求A', status: '开发中', priority: 'P1', productOwner: '沈知夏', devOwner: '周予安', qaOwner: '苏明远' }] }))}; document.querySelector('#reqImportForm button[type="submit"]').click();})()`); await sleep(350);
const imported = await ev(`(()=>{const p=ProjectsModule.getData().projects[0],r=p.requirements.find(x=>x.title==='导入需求A');const card=[...document.querySelectorAll('.req-card')].find(c=>c.querySelector('.req-title')?.textContent==='导入需求A');return {roles:r?.mainRoles,people:r?.people,names:card?[...card.querySelectorAll('.req-role')].map(x=>x.dataset.name):[]};})()`);
ok('R11 批量导入 JSON 支持 productOwner/devOwner/qaOwner，卡片仍以紧凑标识展示', imported.roles?.product === '沈知夏' && imported.roles?.dev === '周予安' && imported.roles?.qa === '苏明远' && (imported.people || []).length === 0 && imported.names.join('|') === '产品主R：沈知夏|研发主R：周予安|测试主R：苏明远', JSON.stringify(imported));
await ev(`document.querySelector('[data-act="req-import"]').click()`); await sleep(180);
await ev(`(()=>{document.querySelector('#reqImportText').value='需求名称,状态,产品主R,研发主R,测试主R\\nCSV导入需求,待评审,沈知夏,周予安,'; document.querySelector('#reqImportForm button[type="submit"]').click();})()`); await sleep(350);
const csv = await ev(`(()=>{const p=ProjectsModule.getData().projects[0],r=p.requirements.find(x=>x.title==='CSV导入需求');return {roles:r?.mainRoles,people:r?.people};})()`);
ok('R12 批量导入 CSV 中文表头可识别产品主R/研发主R/测试主R', csv.roles?.product === '沈知夏' && csv.roles?.dev === '周予安' && csv.roles?.qa === '' && (csv.people || []).length === 0, JSON.stringify(csv));

// ---------- 需求卡片按状态区分：状态色整体边框 + 右侧较窄浅色渐变，无左侧粗线和弧形线 ----------
const stCards = await ev(`(()=>{const pick=id=>{const c=document.querySelector('.req-card[data-id="'+id+'"]');const cs=getComputedStyle(c);const be=getComputedStyle(c,'::before');return {cls:c.className,border:cs.borderTopColor,borderW:cs.borderTopWidth,bg:cs.backgroundColor,bgImg:cs.backgroundImage,bar:{left:be.left,top:be.top,bottom:be.bottom,width:be.width,bg:be.backgroundColor,content:be.content},accents:c.querySelectorAll('.req-accent').length,overflow:cs.overflow};};const csv=[...document.querySelectorAll('.req-card')].find(c=>c.querySelector('.req-title')?.textContent==='CSV导入需求');return {dev:pick('r1'),test:pick('r2'),backlog:pick(csv?.dataset.id)};})()`);
const lightRGB = c => (c.match(/\d+/g) || []).slice(0, 3).map(Number);
const isSoftBorder = c => { const rgb = lightRGB(c); return rgb.length === 3 && Math.min(...rgb) >= 120 && Math.max(...rgb) <= 255; };
const cardShapeOK = c => c.accents === 0 && c.bar.content === 'none' && c.borderW === '1px' && c.overflow === 'hidden' && /linear-gradient\(to left/.test(c.bgImg) && /(transparent|rgba\(0, 0, 0, 0\)) 68px/.test(c.bgImg) && /rgba\(\d+, \d+, \d+, 0\.\d+\)/.test(c.bgImg);
ok('S1 需求卡片：状态色整体边框 + 右侧较窄浅色渐变（三色可区分，无左侧粗竖线和弧形线，框内底色仍为面板白）', stCards.dev.border !== stCards.test.border && stCards.test.border !== stCards.backlog.border && stCards.dev.border !== stCards.backlog.border && isSoftBorder(stCards.dev.border) && isSoftBorder(stCards.test.border) && isSoftBorder(stCards.backlog.border) && stCards.dev.bgImg !== stCards.test.bgImg && stCards.test.bgImg !== stCards.backlog.bgImg && ['rgb(255, 255, 255)', 'rgb(255, 255, 255)', 'rgb(255, 255, 255)'].join() === [stCards.dev.bg, stCards.test.bg, stCards.backlog.bg].join() && cardShapeOK(stCards.dev) && cardShapeOK(stCards.test) && cardShapeOK(stCards.backlog), JSON.stringify(stCards));

// 深色主题下主R头像标识与可搜索选择器可见性
await ev(`ProjectsModule.setTheme('dark')`); await sleep(160);
const darkCard = await ev(`(()=>{const c=document.querySelector('.req-card[data-id="r1"]'),cs=getComputedStyle(c);const probe=document.createElement('div');probe.style.cssText='position:absolute;visibility:hidden;background:var(--panel)';document.body.appendChild(probe);const panelBg=getComputedStyle(probe).backgroundColor;probe.remove();return {border:cs.borderTopColor,bg:cs.backgroundColor,panelBg};})()`);
await ev(`document.querySelector('.req-card[data-id="r1"]').dispatchEvent(new MouseEvent('dblclick',{bubbles:true})); 1`); await sleep(240);
const dark = await ev(`(()=>{const pin=document.querySelector('.req-role');const s=document.querySelector('.role-combo-input');return {theme:document.documentElement.dataset.theme,pinBg:pin?getComputedStyle(pin).backgroundColor:'',inputBg:s?getComputedStyle(s).backgroundColor:''};})()`);
ok('R13 深色主题下主R头像标识、弹窗搜索框、状态卡片描边与无底色正常', dark.theme === 'dark' && dark.pinBg && dark.pinBg !== 'rgba(0, 0, 0, 0)' && dark.inputBg && dark.inputBg !== 'rgb(255, 255, 255)' && darkCard.border && darkCard.bg && darkCard.bg === darkCard.panelBg, JSON.stringify({ dark, darkCard }));

const passed = R.filter(x => x.p).length;
console.log('ERRS', errs);
console.log(`SUMMARY ${passed}/${R.length} passed`);
ws.close(); server.kill(); chrome.kill();
if (errs.length || passed !== R.length) process.exitCode = 1;
