/* 云猫笔记 · 选区浮动工具条规范 BT-3.2 可机检验收脚本
 * 用法：选中正文触发 #bubble.show 后，在 DevTools Console 粘贴执行，或 page.evaluate 注入。
 * 返回 { pass, fail, total, results:[{id, pass, detail}] }
 * 规则编号与《云猫笔记-选区浮动工具条UI规范.md》§9 一一对应。 */
(() => {
  const results = [];
  const ok = (id, cond, detail) => results.push({ id, pass: !!cond, detail });
  const b = document.querySelector('#bubble');
  if (!b || !b.classList.contains('show')) {
    return { pass: 0, fail: 1, total: 1, results: [{ id: 'BT-A00', pass: false, detail: 'bubble 未显示：请先选中正文文字触发 #bubble.show' }] };
  }
  const cs = getComputedStyle(b);
  const rect = el => el.getBoundingClientRect();
  const near = (a, n, eps = 0.6) => Math.abs(a - n) <= eps;
  const px = v => parseFloat(v) || 0;
  const btn = k => b.querySelector(`button[data-b="${k}"]`);

  /* A01–A04 容器 */
  ok('BT-A01', b.getAttribute('role') === 'toolbar' && !!b.getAttribute('aria-label'), 'role=toolbar 且有 aria-label');
  const fr = rect(b);
  ok('BT-A02', near(fr.height, 40), `高 40px（实测 ${fr.height.toFixed(2)}）`);
  ok('BT-A03', near(px(cs.paddingLeft), 6) && near(px(cs.paddingRight), 6) && near(px(cs.rowGap || cs.gap), 2), `内边距 0 6px / 间距 2px（实测 ${cs.padding} / ${cs.gap}）`);
  ok('BT-A04', cs.borderRadius === '10px' && near(px(cs.borderTopWidth), 1), `圆角 10px / 描边 1px（实测 ${cs.borderRadius} / ${cs.borderTopWidth}）`);

  /* A05 DOM 契约：顺序与 data-b 不可变 */
  const expectedOrder = ['size', 'block', 'list', 'align', 'bold', 'strikeThrough', 'italic', 'underline', 'link', 'code', 'color-apply', 'color', 'highlight-apply', 'highlight'];
  const order = [...b.querySelectorAll('button[data-b]')].map(x => x.dataset.b);
  ok('BT-A05', JSON.stringify(order) === JSON.stringify(expectedOrder) && !b.querySelector('[data-b="clear"]'), `data-b 顺序（无 clear）= ${order.join(',')}`);
  const sig = [...b.children].map(el => el.classList.contains('bsep') ? 'sep' : el.classList.contains('b-split') ? 'split:' + [...el.children].map(c => c.dataset.b).join(',') : 'btn:' + (el.dataset.b || '?'));
  const expectedSig = ['btn:size', 'btn:block', 'btn:list', 'btn:align', 'sep', 'btn:bold', 'btn:strikeThrough', 'btn:italic', 'btn:underline', 'btn:link', 'btn:code', 'split:color-apply,color', 'split:highlight-apply,highlight'];
  ok('BT-A06', JSON.stringify(sig) === JSON.stringify(expectedSig), `子节点签名 = ${sig.join(' | ')}`);
  ok('BT-A07', [...b.querySelectorAll('button')].every(x => x.getAttribute('aria-label') && x.getAttribute('title')), '所有按钮具备 aria-label + title');
  ok('BT-A08', !!b.querySelector('#bBlockLabel'), '段落类型按钮保留 #bBlockLabel');

  /* A09–A11 按钮栅格 */
  const fixed = { size: 32, bold: 32, strikeThrough: 32, italic: 32, underline: 32, link: 32, code: 32, list: 40, align: 40 };
  const badW = Object.entries(fixed).filter(([k, w]) => !btn(k) || !near(rect(btn(k)).width, w) || !near(rect(btn(k)).height, 32));
  ok('BT-A09', badW.length === 0, `固定宽按钮：单功能 32×32 / 下拉 40×32（异常 ${badW.map(x => x[0]).join(',') || '无'}）`);
  const blk = btn('block');
  const bcs = blk ? getComputedStyle(blk) : null;
  ok('BT-A10', !!blk && rect(blk).width >= 54 && rect(blk).height === 32 && near(px(bcs.paddingLeft), 6) && near(px(bcs.paddingRight), 6) && near(px(bcs.columnGap || bcs.gap), 3), `段落按钮 min-width 54 / 高 32 / padding 0 6 / gap 3（实测 ${blk ? rect(blk).width.toFixed(1) + '×' + rect(blk).height.toFixed(1) : '缺失'}）`);
  const badGap = ['list', 'align'].filter(k => near(px(getComputedStyle(btn(k)).columnGap || getComputedStyle(btn(k)).gap), 2) === false);
  ok('BT-A11', badGap.length === 0, '下拉按钮 图标↔箭头 间距 2px');

  /* A12–A13 分隔线 */
  const seps = [...b.querySelectorAll('.bsep')];
  ok('BT-A12', seps.length === 1 && seps.every(s => near(rect(s).width, 1) && near(rect(s).height, 16) && near(px(getComputedStyle(s).marginLeft), 6)), `分隔线 1 条 1×16、左右外边距 6（实测 ${seps.map(s => rect(s).width.toFixed(1) + '×' + rect(s).height.toFixed(1)).join(', ') || '无'}）`);

  /* A14–A16 图标：16px 统一视窗，1.7 描边，24 网格内光学尺寸一致 */
  const icons = [...b.querySelectorAll('svg:not(.caret)')];
  const badIcon = icons.filter(s => !near(rect(s).width, 16) || !near(rect(s).height, 16) || getComputedStyle(s).strokeWidth !== '1.7px' || getComputedStyle(s).strokeLinecap !== 'round' || getComputedStyle(s).strokeLinejoin !== 'round');
  ok('BT-A13', icons.length === 5 && badIcon.length === 0, `主图标 5 个全部 16×16 / stroke 1.7 / round（异常 ${badIcon.length}）`);
  const inks = icons.map(s => { const bb = s.getBBox(); const vb = s.viewBox && s.viewBox.baseVal && s.viewBox.baseVal.width ? s.viewBox.baseVal.width : 24; return { w: +(bb.width * 16 / vb).toFixed(1), h: +(bb.height * 16 / vb).toFixed(1) }; });
  const badInk = inks.filter(k => k.h < 8.5 || k.h > 12.5 || k.w < 9 || k.w > 12.5);
  ok('BT-A14', badInk.length === 0, `图标可见墨迹 9–12.5px 区间（实测 ${inks.map(k => k.w + '×' + k.h).join(', ')}）`);
  const carets = [...b.querySelectorAll('svg.caret')];
  const badCaret = carets.filter(c => !near(rect(c).width, 12) || !near(rect(c).height, 12) || getComputedStyle(c).strokeWidth !== '1.6px' || (c.getAttribute('viewBox') || '') !== '0 0 12 12');
  ok('BT-A15', carets.length === 5 && badCaret.length === 0, `下拉箭头 5 个全部 12×12 / viewBox 0 0 12 12 / stroke 1.6（异常 ${badCaret.length}）`);
  const hi = b.querySelector('[data-b="highlight-apply"] svg .b-hi, [data-b="highlight-apply"] svg.b-hi, [data-b="highlight-apply"] svg');
  const hiFill = hi ? [...hi.querySelectorAll('path')].some(p => p.getAttribute('fill') && p.getAttribute('fill') !== 'none') : false;
  ok('BT-A16', !!hi && hiFill, '高亮主按钮保留可着色笔尖（fill=当前高亮色）');

  /* A17–A20 文字字形 */
  const aa = b.querySelector('.b-aa');
  const aaS = aa ? getComputedStyle(aa) : null;
  ok('BT-A17', !!aa && aaS.fontSize === '14.5px' && aaS.fontWeight === '600' && near(px(aaS.letterSpacing), -0.2), `Aa 14.5px/600/字距 -0.2（实测 ${aaS ? aaS.fontSize + '/' + aaS.fontWeight + '/' + aaS.letterSpacing : '缺失'}）`);
  const glyphBad = ['bold', 'strikeThrough', 'italic', 'underline'].filter(k => { const el = btn(k) && btn(k).querySelector('b,i,s,u'); if (!el) return true; const g = getComputedStyle(el); return g.fontSize !== '15px' || g.fontWeight !== '600' || g.lineHeight !== '20px'; });
  ok('BT-A18', glyphBad.length === 0, `B/S/I/U 统一 15px / 600 / 行高 20（异常 ${glyphBad.join(',') || '无'}）`);
  const bl = b.querySelector('.b-block-label');
  const blS = bl ? getComputedStyle(bl) : null;
  ok('BT-A19', !!bl && blS.fontSize === '13px' && blS.fontWeight === '500' && blS.lineHeight === '20px', `段落标签 13px/500/20（实测 ${blS ? blS.fontSize + '/' + blS.fontWeight + '/' + blS.lineHeight : '缺失'}）`);
  const ca = b.querySelector('.b-color-a');
  const caS = ca ? getComputedStyle(ca) : null;
  ok('BT-A20', !!ca && caS.fontSize === '14.5px' && caS.fontWeight === '600' && !/^["']?Helvetica Neue/.test((aaS ? aaS.fontFamily : '') + ',' + (caS ? caS.fontFamily : '')), `A 14.5px/600，字形族系不再以 Helvetica Neue 打头`);

  /* A21–A22 拆分控件（颜色 / 高亮） */
  const splits = [...b.querySelectorAll('.b-split')];
  const splitBad = splits.filter(s => !near(rect(s).width, 40) || s.children.length !== 2 || !near(rect(s.children[0]).width, 26) || !near(rect(s.children[1]).width, 14) || !near(rect(s.children[0]).height, 32) || !near(rect(s.children[1]).height, 32));
  ok('BT-A21', splits.length === 2 && splitBad.length === 0, `拆分控件 2 组：40 = 主按钮 26 + 箭头 14，高 32（异常 ${splitBad.length}）`);
  ok('BT-A22', near(fr.width, 489, 2), `正文态整条宽度 ≈ 489px（实测 ${fr.width.toFixed(1)}）`);

  const fail = results.filter(r => !r.pass).length;
  return { pass: results.length - fail, fail, total: results.length, results };
})()