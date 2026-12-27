/* global window, document, Blob, Image, FileReader, XMLSerializer, URL */
(function () {
  "use strict";

  const DB = window.DB;
  const U = DB.util;
  const I = (DB.ui = {});

  let shapeOpen = false;

  function $(id) {
    return document.getElementById(id);
  }

  function esc(v) {
    return U.escape(v == null ? "" : String(v));
  }

  function cacheDom() {
    DB.dom = DB.dom || {};
    const map = {
      app: "app",
      workspace: "workspace",
      stage: "stage",
      scene: "scene",
      world: "world",
      edgesLayer: "edgesLayer",
      nodesLayer: "nodesLayer",
      overlay: "overlay",
      textEditor: "textEditor",
      emptyState: "emptyState",
      toolbar: "toolbar",
      shapePopover: "shapePopover",
      rightPanel: "rightPanel",
      zoomBar: "zoomBar",
      minimap: "minimap",
      minimapSvg: "minimapSvg",
      hintBar: "hintBar",
      toasts: "toasts",
      contextMenu: "contextMenu",
      exportMenu: "exportMenu",
      modalRoot: "modalRoot",
      docTitle: "docTitle",
      saveState: "saveState",
      saveDot: "saveDot",
      btnUndo: "btnUndo",
      btnRedo: "btnRedo",
      btnTheme: "btnTheme",
      btnExport: "btnExport",
      btnHelp: "btnHelp"
    };
    Object.keys(map).forEach(function (k) {
      const node = $(map[k]);
      if (node) DB.dom[k] = node;
    });
  }

  /* --------------------------------------------------------------- toolbar */

  function toolbarMarkup() {
    return (
      '<button class="tb-btn" data-tool="select" title="选择 (V)" aria-label="选择">' + U.icon("select") + "</button>" +
      '<button class="tb-btn" data-tool="hand" title="抓手 / 平移 (H，或按住空格)" aria-label="抓手">' + U.icon("hand") + "</button>" +
      '<span class="tb-sep"></span>' +
      '<button class="tb-btn has-caret" id="shapeBtn" data-tool="shape" title="形状 (R)" aria-label="形状">' +
      U.icon("shapes") + '<span class="tb-caret">' + U.icon("chevron-down") + "</span></button>" +
      '<button class="tb-btn" data-tool="connector" title="连线 (L)" aria-label="连线">' + U.icon("connector") + "</button>" +
      '<button class="tb-btn" data-tool="mind" title="思维导图 (M)" aria-label="思维导图">' + U.icon("mind") + "</button>" +
      '<button class="tb-btn" data-tool="text" title="文本 (T)" aria-label="文本">' + U.icon("text") + "</button>" +
      '<button class="tb-btn" data-tool="note" title="便签 (N)" aria-label="便签">' + U.icon("sticky") + "</button>" +
      '<span class="tb-sep"></span>' +
      '<button class="tb-btn" data-action="templates" title="模板中心" aria-label="模板中心">' + U.icon("template") + (DB.studio?"模板":"") + "</button>"
    );
  }

  function buildToolbar() {
    const bar = DB.dom.toolbar;
    if (!bar) return;
    if(DB.studio){
      const tag=(tool,title,ico)=>'<button class="tb-btn" data-tool="'+tool+'" title="'+title+'" aria-label="'+title+'">'+U.icon(ico||tool)+'</button>';
      const sep='<span class="tb-sep"></span>';
      bar.innerHTML='<button class="tb-btn" data-action="templates" title="模板库" aria-label="模板库"><svg viewBox="0 0 24 24" fill="none" stroke-width="1.7" stroke-linejoin="round"><circle cx="8" cy="12" r="6" stroke="#3370ff"/><path d="M11 2 21 5 18 15 8 12Z" stroke="#f0ac1e"/><path d="M14 10 21 22H7Z" stroke="#f54a45"/></svg></button>'+sep+
        '<button class="tb-btn" id="shapeBtn" data-tool="shape" title="图形 (R)" aria-label="图形"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><rect x="3" y="5" width="18" height="14" rx="3"/></svg></button>'+
        tag('text','文本 (T)')+tag('note','便签 (N)','sticky')+tag('connector','连线 (L)')+tag('mind','思维导图 (M)')+sep+tag('select','选择 (V)')+tag('hand','平移 (H)')+sep+
        '<button class="tb-btn" data-action="help" title="快捷键" aria-label="快捷键">'+U.icon('help')+'</button>';
    }else bar.innerHTML = toolbarMarkup();
    bar.addEventListener("click", function (e) {
      const btn = e.target.closest("button");
      if (!btn) return;
      if(btn.dataset.action==="help"){I.openHelp();return;}
      if (btn.getAttribute("data-action") === "templates") {
        if(DB.openLibrary){DB.openLibrary();return;}
        I.openTemplates();
        return;
      }
      const tool = btn.getAttribute("data-tool");
      if (!tool) return;
      if (tool === "shape") {
        if (DB.state.tool === "shape" && shapeOpen) {
          closeShapePopover();
          return;
        }
        I.setTool("shape");
        openShapePopover();
        return;
      }
      I.setTool(tool);
    });
  }

  I.setTool = function (tool) {
    if (!tool) return;
    if (DB.state.editing) DB.edit.finish(true);
    DB.state.tool = tool;
    if (tool !== "select" && tool !== "hand") {
      DB.clearSelection();
      DB.render.overlay();
    }
    if (tool !== "shape") closeShapePopover();
    if (DB.interactions && DB.interactions.cursor) DB.interactions.cursor();
    I.refresh();
  };

  /* ------------------------------------------------------------- shape menu */

  function openShapePopover() {
    const pop = DB.dom.shapePopover;
    const btn = $("shapeBtn");
    if (!pop || !btn) return;
    const cats = [];
    DB.SHAPES.forEach(function (s) {
      const cat = s.cat || "基础";
      let g = cats.find(function (c) { return c.name === cat; });
      if (!g) { g = { name: cat, items: [] }; cats.push(g); }
      g.items.push(s);
    });
    const itemHTML = function (s, iconOnly) {
      return (
        '<button class="shape-item' + (iconOnly ? " shape-icon-only" : "") + (DB.state.activeShape === s.id ? " is-active" : "") +
        '" data-shape="' + s.id + '" title="' + esc(s.name) + '" aria-label="' + esc(s.name) + '">' +
        '<span class="shape-preview">' + U.shapePreview(s.id) + "</span>" +
        (iconOnly ? "" : "<span>" + esc(s.name) + "</span>") + "</button>"
      );
    };
    pop.innerHTML =
      '<div class="pop-head"><span>' + (DB.studio ? "图形" : "形状") + '</span><span>点击选中 · 拖动绘制</span></div>' +
      '<div class="shape-scroll">' +
      (DB.studio
        ? '<input class="shape-search" type="search" id="shapeSearch" placeholder="搜索图形" autocomplete="off">' : "") +
      cats.map(function (g) {
        return '<div class="shape-cat" data-cat="' + esc(g.name) + '"><div class="shape-cat-name"><span>▾</span>' + esc(g.name) + "</div>" +
          '<div class="shape-grid' + (DB.studio ? " is-icons" : "") + '">' + g.items.map(function (s) { return itemHTML(s, DB.studio); }).join("") + "</div></div>";
      }).join("") +
      "</div>";
    pop.hidden = false;
    shapeOpen = true;
    const ws = DB.dom.workspace.getBoundingClientRect();
    const br = btn.getBoundingClientRect();
    const pr = pop.getBoundingClientRect();
    let left = br.left - ws.left + br.width / 2 - pr.width / 2;
    left = Math.max(8, Math.min(left, ws.width - pr.width - 8));
    let top = br.bottom - ws.top + 8;
    if(DB.studio){
      left=br.right-ws.left+16;
      top=U.clamp(br.top-ws.top-14,10,ws.height-pr.height-10);
      pop.querySelector('.pop-head').innerHTML='<span>插入图形</span>';
    }
    pop.style.left = left + "px";
    pop.style.top = top + "px";
    const search = pop.querySelector("#shapeSearch");
    if (search) {
      search.addEventListener("input", function () {
        const q = search.value.trim().toLowerCase();
        pop.querySelectorAll(".shape-cat").forEach(function (g) {
          let shown = 0;
          g.querySelectorAll("[data-shape]").forEach(function (b) {
            const s = DB.SHAPES.find(function (x) { return x.id === b.getAttribute("data-shape"); });
            const hit = !q || (s && (s.name.toLowerCase().indexOf(q) >= 0 || s.id.toLowerCase().indexOf(q) >= 0));
            b.hidden = !hit; if (hit) shown++;
          });
          g.hidden = !shown;
        });
      });
    }
  }

  function closeShapePopover() {
    if (!shapeOpen) return;
    shapeOpen = false;
    if (DB.dom.shapePopover) DB.dom.shapePopover.hidden = true;
  }

  function bindShapePopover() {
    const pop = DB.dom.shapePopover;
    if (!pop) return;
    pop.addEventListener("click", function (e) {
      const item = e.target.closest("[data-shape]");
      if (!item) return;
      DB.state.activeShape = item.getAttribute("data-shape");
      closeShapePopover();
      if (DB.state.tool !== "shape") I.setTool("shape");
      else I.refresh();
    });
  }

  /* -------------------------------------------------------------- zoom bar */

  function buildZoomBar() {
    const bar = DB.dom.zoomBar;
    if (!bar) return;
    bar.innerHTML =
      '<button class="zoom-btn" data-zoom="out" title="缩小 (⌘-)">' + U.icon("minus") + "</button>" +
      '<button class="zoom-pct" id="zoomPct" data-zoom="reset" title="重置为 100% (⌘0)">100%</button>' +
      '<button class="zoom-btn" data-zoom="in" title="放大 (⌘+)">' + U.icon("plus") + "</button>" +
      '<span class="zoom-sep"></span>' +
      '<button class="zoom-btn" data-zoom="fit" title="适应画布 (⇧1)">' + U.icon("fit") + "</button>" +
      '<button class="zoom-btn" data-zoom="grid" title="显示 / 隐藏网格">' + U.icon("grid") + "</button>" +
      '<button class="zoom-btn" data-zoom="minimap" title="显示 / 隐藏小地图">' + U.icon("eye") + "</button>";
    DB.dom.zoomPct = $("zoomPct");
    bar.addEventListener("click", function (e) {
      const btn = e.target.closest("[data-zoom]");
      if (!btn) return;
      const k = btn.getAttribute("data-zoom");
      if (k === "out") DB.zoomAt(1 / 1.2);
      else if (k === "in") DB.zoomAt(1.2);
      else if (k === "reset") DB.resetZoom();
      else if (k === "fit") DB.fitView();
      else if (k === "grid") {
        DB.state.doc.settings.grid=DB.studio?(DB.state.doc.settings.grid==="none"?"dots":"none"):(DB.state.doc.settings.grid?"":"dots");
        DB.render.applyView();
        DB.saveDebounced();
        I.refresh();
      } else if (k === "minimap") {
        DB.state.minimap = !DB.state.minimap;
        DB.dom.minimap.hidden = !DB.state.minimap;
        if (DB.state.minimap) DB.render.minimap();
        I.refresh();
      }
    });
  }

  function buildHintBar() {
    const bar = DB.dom.hintBar;
    if (!bar) return;
    bar.innerHTML =
      "<span><b>拖动</b> 移动</span><span class=\"hint-sep\"></span>" +
      "<span><b>双击</b> 编辑文字</span><span class=\"hint-sep\"></span>" +
      "<span><b>Tab</b> 子主题</span><span class=\"hint-sep\"></span>" +
      "<span><b>锚点拖出</b> 连线</span><span class=\"hint-sep\"></span>" +
      "<span><b>右键</b> 更多</span>";
  }

  /* ---------------------------------------------------------------- panel */

  function common(nodes, key) {
    if (!nodes.length) return undefined;
    const v = nodes[0][key];
    for (let i = 1; i < nodes.length; i++) {
      if (nodes[i][key] !== v) return undefined;
    }
    return v;
  }

  function swatches(colors, current, action, allowNone) {
    let out = "";
    if (allowNone) {
      out +=
        '<button class="swatch is-none' + (current === "none" ? " is-active" : "") +
        '" data-action="' + action + '" data-value="none" title="无填充"></button>';
    }
    out += colors.map(function (c) {
      return (
        '<button class="swatch' + (current === c ? " is-active" : "") +
        '" style="background:' + c + '" data-action="' + action + '" data-value="' + c +
        '" title="' + c + '"></button>'
      );
    }).join("");
    return out;
  }

  function colorInput(action, value) {
    const v = value && value !== "none" ? value : "#ffffff";
    return (
      '<label class="swatch-custom" title="自定义颜色">' +
      '<input type="color" data-action="' + action + '" value="' + esc(v) + '"></label>'
    );
  }

  function option(value, label, current) {
    return '<option value="' + esc(value) + '"' + (String(current) === String(value) ? " selected" : "") + ">" + esc(label) + "</option>";
  }

  function section(title, inner, hint) {
    return (
      '<div class="psec"><h4><span>' + esc(title) + "</span>" + (hint ? '<span class="h4-hint">' + esc(hint) + "</span>" : "") + "</h4>" +
      inner + "</div>"
    );
  }

  function panelHead(kind, title) {
    return (
      '<div class="panel-head"><div><div class="panel-eyebrow">' + esc(kind) + "</div>" +
      '<div class="panel-title">' + esc(title) + "</div></div>" +
      '<button class="icon-btn" data-action="closePanel" title="关闭面板">' + U.icon("close") + "</button></div>"
    );
  }

  function shapeSection(nodes) {
    const n = nodes[0];
    return section(
      "形状",
      '<div class="shape-grid">' +
        DB.SHAPES.map(function (s) {
          return (
            '<button class="shape-item' + (n.shape === s.id ? " is-active" : "") +
            '" data-action="shape" data-value="' + s.id + '" title="' + esc(s.name) + '">' +
            '<span class="shape-preview">' + U.shapePreview(s.id) + "</span><span>" + esc(s.name) + "</span></button>"
          );
        }).join("") +
        "</div>"
    );
  }

  function styleSection(nodes, n) {
    const fill = common(nodes, "fill");
    const stroke = common(nodes, "stroke");
    const width = common(nodes, "strokeWidth");
    const dashed = common(nodes, "dashed");
    const radius = common(nodes, "radius");
    let html = "";
    if (fill !== undefined || nodes.length === 1) {
      html +=
        '<div class="prow prow-colors"><span class="prow-label">填充</span><div class="swatch-row">' +
        swatches(DB.FILL_SWATCHES, fill, "fill", true) +
        colorInput("fillCustom", fill) + "</div></div>";
    }
    html +=
      '<div class="prow prow-colors"><span class="prow-label">边框</span><div class="swatch-row">' +
      swatches(DB.STROKE_SWATCHES, stroke, "stroke", true) +
      colorInput("strokeCustom", stroke) + "</div></div>";
    html +=
      '<div class="prow"><span class="prow-label">粗细</span><select class="field" data-action="strokeWidth">' +
      [0, 1, 1.5, 2, 3].map(function (w) { return option(w, w === 0 ? "无" : w + " px", width); }).join("") +
      "</select></div>";
    if (radius !== undefined && ["rect", "roundRect", "note", "start", "doc"].indexOf(n.shape) >= 0) {
      html +=
        '<div class="prow"><span class="prow-label">圆角</span><input class="field" type="number" min="0" max="999" step="1" data-action="radius" value="' +
        (radius == null ? 8 : radius) + '"></div>';
    }
    html +=
      '<div class="toggle-row"><span>虚线边框</span><span class="toggle' + (dashed ? " is-on" : "") +
      '" data-action="dashed"></span></div>';
    return section("样式", html);
  }

  function textSection(nodes, n) {
    const fs = common(nodes, "fontSize");
    const align = common(nodes, "align") || "center";
    const color = common(nodes, "textColor");
    const bold = (common(nodes, "fontWeight") || 400) >= 600;
    const sizeOptions = [12, 13, 14, 15, 16, 18, 20, 24, 28, 32];
    let html =
      '<div class="prow"><span class="prow-label">字号</span><select class="field" data-action="fontSize">' +
      sizeOptions.map(function (s) { return option(s, s + " px", fs); }).join("") + "</select></div>" +
      '<div class="prow"><span class="prow-label">对齐</span><div class="seg">' +
      ["left", "center", "right"].map(function (a) {
        const icon = a === "left" ? "align-left" : a === "center" ? "align-center" : "align-right";
        return '<button class="seg-btn' + (align === a ? " is-active accent" : "") + '" data-action="align" data-value="' + a + '" title="' + a + '">' + U.icon(icon) + "</button>";
      }).join("") + "</div></div>" +
      '<div class="prow prow-colors"><span class="prow-label">颜色</span><div class="swatch-row">' +
      swatches(DB.PALETTE, color, "textColor", false) + colorInput("textCustom", color) + "</div></div>" +
      '<div class="toggle-row"><span>加粗</span><span class="toggle' + (bold ? " is-on" : "") + '" data-action="bold"></span></div>';
    return section("文本", html);
  }

  function arrangeSection() {
    return section(
      "对齐与分布",
      '<div class="align-grid">' +
      [["left", "align-left", "左对齐"], ["centerH", "align-center", "水平居中"], ["right", "align-right", "右对齐"],
       ["top", "align-top", "顶对齐"], ["centerV", "align-middle", "垂直居中"], ["bottom", "align-bottom", "底对齐"]]
        .map(function (it) {
          return '<button class="align-btn" data-action="alignNodes" data-value="' + it[0] + '" title="' + it[2] + '">' + U.icon(it[1]) + "</button>";
        }).join("") + "</div>" +
      '<div class="btn-row" style="margin-top:7px">' +
      '<button class="btn" data-action="distribute" data-value="h">水平分布</button>' +
      '<button class="btn" data-action="distribute" data-value="v">垂直分布</button></div>'
    );
  }

  function opsSection(nodes, edges) {
    const hasNodes = nodes.length > 0;
    let html = '<div class="btn-row">';
    if (hasNodes) {
      html += '<button class="btn" data-action="duplicate" title="创建副本 (⌘D)">' + U.icon("duplicate") + "副本</button>";
      html += '<button class="btn" data-action="front" title="置于顶层">' + U.icon("front") + "置顶</button>";
      html += '<button class="btn" data-action="back" title="置于底层">' + U.icon("back") + "置底</button>";
    }
    html += "</div>";
    html += '<div class="btn-row" style="margin-top:7px">' +
      '<button class="btn danger is-wide" data-action="delete">' + U.icon("trash") + "删除" +
      (edges.length ? "（含连线）" : "") + "</button></div>";
    return section("操作", html);
  }

  function mindPanel(node) {
    const hasChildren = DB.mindChildren(node).length > 0;
    const isRoot = !node.mind.parentId;
    const title = isRoot ? "中心主题" : DB.nodeTitle(node);
    let html = panelHead("思维导图 · " + title, node.text || "未命名主题");
    html += '<div class="panel-body">';
    html += section(
      "主题",
      '<button class="btn is-wide" data-action="editNode">' + U.icon("text") + "编辑文字</button>" +
      (hasChildren
        ? '<div class="toggle-row" style="margin-top:9px"><span>折叠子主题</span><span class="toggle' + (node.mind.collapsed ? " is-on" : "") + '" data-action="mindCollapse"></span></div>'
        : "")
    );
    html += section(
      "分支颜色",
      '<div class="swatch-row">' +
        DB.PALETTE.map(function (c) {
          return '<button class="swatch' + (node.mind.color === c ? " is-active" : "") + '" style="background:' + c + '" data-action="mindColor" data-value="' + c + '" title="' + c + '"></button>';
        }).join("") +
      "</div>"
    );
    const structure =
      '<div class="btn-row"><button class="btn primary" data-action="mindChild">' + U.icon("plus") + "子主题</button>" +
      '<button class="btn" data-action="mindSibling">' + U.icon("plus") + "同级</button></div>" +
      (node.mind.parentId
        ? '<div class="btn-row" style="margin-top:7px">' +
          '<button class="btn' + (node.mind.side === "left" ? " primary" : "") + '" data-action="mindSide" data-value="left">' + U.icon("arrow-left") + "左移</button>" +
          '<button class="btn' + (node.mind.side === "right" ? " primary" : "") + '" data-action="mindSide" data-value="right">' + U.icon("arrow-right") + "右移</button></div>" +
          '<button class="btn ghost is-wide" style="margin-top:7px" data-action="mindDetach">解散分支</button>'
        : "") +
      '<div class="mini-note" style="margin-top:9px">Tab 添加子主题，Enter 添加同级；拖动主题可移动到其他分支。</div>';
    html += section("结构", structure);
    html += section(
      "操作",
      '<div class="btn-row"><button class="btn" data-action="duplicate">' + U.icon("duplicate") + "复制分支</button>" +
      '<button class="btn danger" data-action="delete">' + U.icon("trash") + "删除</button></div>"
    );
    html += "</div>";
    return html;
  }

  function nodePanel(nodes, edges) {
    if (nodes.length === 1 && nodes[0].kind === "mind") return mindPanel(nodes[0]);
    const n = nodes[0];
    const title = nodes.length > 1 ? "已选 " + nodes.length + " 个图元" : (n.text ? String(n.text).split("\n")[0] : DB.nodeTitle(n));
    let html = panelHead(nodes.length > 1 ? "多选" : DB.nodeTitle(n), title);
    html += '<div class="panel-body">';
    if (nodes.length === 1 && n.kind === "shape") html += shapeSection(nodes);
    if (nodes.length === 1 && (n.kind === "note" || n.kind === "text")) {
      html += section("内容", '<button class="btn is-wide" data-action="editNode">' + U.icon("text") + "编辑文字</button>");
    }
    html += styleSection(nodes, n);
    if (nodes.length > 1) html += arrangeSection();
    html += textSection(nodes, n);
    html += opsSection(nodes, edges);
    html += "</div>";
    return html;
  }

  function edgePanel(edge) {
    let html = panelHead("连线", edge.label || "连接两个图元");
    html += '<div class="panel-body">';
    const type = edge.type || "ortho";
    html += section(
      "类型",
      '<div class="seg">' +
        [["ortho", "折线"], ["straight", "直线"], ["curve", "曲线"]].map(function (t) {
          return '<button class="seg-btn' + (type === t[0] ? " is-active accent" : "") + '" data-action="edgeType" data-value="' + t[0] + '">' + t[1] + "</button>";
        }).join("") + "</div>"
    );
    html += section(
      "样式",
      '<div class="prow prow-colors"><span class="prow-label">颜色</span><div class="swatch-row">' +
      swatches(DB.STROKE_SWATCHES, edge.color, "edgeColor", false) + colorInput("edgeColorCustom", edge.color) + "</div></div>" +
      '<div class="prow"><span class="prow-label">粗细</span><select class="field" data-action="edgeWidth">' +
      [1, 1.5, 2, 2.5, 3].map(function (w) { return option(w, w + " px", edge.width); }).join("") + "</select></div>" +
      '<div class="toggle-row"><span>虚线</span><span class="toggle' + (edge.dashed ? " is-on" : "") + '" data-action="edgeDashed"></span></div>'
    );
    html += section(
      "箭头",
      '<div class="prow"><span class="prow-label">起点</span><select class="field" data-action="startArrow">' +
      option("none", "无", edge.startArrow) + option("arrow", "箭头", edge.startArrow) + "</select></div>" +
      '<div class="prow"><span class="prow-label">终点</span><select class="field" data-action="endArrow">' +
      option("none", "无", edge.endArrow) + option("arrow", "箭头", edge.endArrow) + "</select></div>"
    );
    html += section(
      "标签",
      '<button class="btn is-wide" data-action="editEdgeLabel">' + U.icon("text") + "编辑标签</button>" +
      (edge.label ? '<div class="mini-note" style="margin-top:7px">当前：' + esc(edge.label) + "</div>" : "")
    );
    html += section(
      "操作",
      '<div class="btn-row"><button class="btn" data-action="reverseEdge">' + U.icon("connector") + "反向</button>" +
      '<button class="btn danger" data-action="delete">' + U.icon("trash") + "删除</button></div>"
    );
    html += "</div>";
    return html;
  }

  function renderPanel() {
    const panel = DB.dom.rightPanel;
    if (!panel) return;
    const nodes = DB.selectionNodes();
    const edges = DB.selectionEdges();
    if ((!nodes.length && !edges.length) || (DB.studio && nodes.length===1 && !edges.length && nodes[0].kind!=="mind" && nodes[0].id!==DB.state.panelFor)) {
      panel.hidden = true;
      panel.innerHTML = "";
      return;
    }
    const old = panel.querySelector(".panel-body");
    const scroll = old ? old.scrollTop : 0;
    panel.hidden = false;
    panel.innerHTML = nodes.length ? nodePanel(nodes, edges) : edgePanel(edges[0]);
    const body = panel.querySelector(".panel-body");
    if (body) body.scrollTop = scroll;
  }

  function bindPanel() {
    const panel = DB.dom.rightPanel;
    if (!panel) return;
    panel.addEventListener("click", function (e) {
      const el = e.target.closest("[data-action]");
      if (!el) return;
      const action = el.getAttribute("data-action");
      const value = el.getAttribute("data-value");
      const nodes = DB.selectionNodes();
      const edges = DB.selectionEdges();
      const node = nodes[0];
      const edge = edges[0];
      switch (action) {
        case "closePanel":
          DB.clearSelection();
          DB.render.overlay();
          I.refresh();
          break;
        case "shape":
          DB.applyToSelectedNodes({ shape: value });
          break;
        case "fill":
          DB.applyToSelectedNodes({ fill: value });
          break;
        case "stroke":
          DB.applyToSelectedNodes({ stroke: value });
          break;
        case "textColor":
          DB.applyToSelectedNodes({ textColor: value });
          break;
        case "align":
          DB.applyToSelectedNodes({ align: value });
          break;
        case "dashed":
          DB.applyToSelectedNodes({ dashed: !(common(nodes, "dashed") || false) });
          break;
        case "bold":
          DB.applyToSelectedNodes({ fontWeight: (common(nodes, "fontWeight") || 400) >= 600 ? 400 : 650 });
          break;
        case "alignNodes":
          DB.align(value);
          break;
        case "distribute":
          DB.distribute(value);
          break;
        case "front":
          DB.bringToFront();
          break;
        case "back":
          DB.sendToBack();
          break;
        case "duplicate":
          DB.duplicateSelection();
          break;
        case "delete":
          DB.deleteSelection();
          break;
        case "editNode":
          if (node) DB.edit.startNode(node.id, { selectAll: false });
          break;
        case "mindColor":
          if (node) {
            DB.setBranchColor(node, value);
            DB.render.all();
            I.refresh();
          }
          break;
        case "mindChild":
          if (node) DB.addMindChild(node);
          break;
        case "mindSibling":
          if (node) DB.addMindSibling(node);
          break;
        case "mindCollapse":
          if (node) DB.toggleCollapse(node.id);
          break;
        case "mindSide":
          if (node) {
            DB.moveMindBranch(node, value);
            DB.render.all();
            I.refresh();
          }
          break;
        case "mindDetach":
          if (node) DB.detachMindBranch(node);
          break;
        case "editEdgeLabel":
          if (edge) DB.edit.startEdgeLabel(edge.id);
          break;
        case "edgeType":
          DB.applyToSelectedEdges({ type: value });
          break;
        case "edgeColor":
          DB.applyToSelectedEdges({ color: value });
          break;
        case "edgeDashed":
          DB.applyToSelectedEdges({ dashed: !(edge && edge.dashed) });
          break;
        case "reverseEdge":
          if (edge) DB.reverseEdge(edge);
          break;
        default:
          break;
      }
    });

    panel.addEventListener("change", function (e) {
      const el = e.target.closest("[data-action]");
      if (!el) return;
      const action = el.getAttribute("data-action");
      const value = el.value;
      const nodes = DB.selectionNodes();
      const edges = DB.selectionEdges();
      const edge = edges[0];
      switch (action) {
        case "fillCustom":
          DB.applyToSelectedNodes({ fill: value });
          break;
        case "strokeCustom":
          DB.applyToSelectedNodes({ stroke: value });
          break;
        case "textCustom":
          DB.applyToSelectedNodes({ textColor: value });
          break;
        case "strokeWidth":
          DB.applyToSelectedNodes({ strokeWidth: parseFloat(value) || 0 });
          break;
        case "radius":
          DB.applyToSelectedNodes({ radius: Math.max(0, parseInt(value, 10) || 0) });
          break;
        case "fontSize":
          DB.applyToSelectedNodes({ fontSize: parseFloat(value) || 14 });
          break;
        case "edgeColorCustom":
          DB.applyToSelectedEdges({ color: value });
          break;
        case "edgeWidth":
          DB.applyToSelectedEdges({ width: parseFloat(value) || 1.5 });
          break;
        case "startArrow":
          DB.applyToSelectedEdges({ startArrow: value });
          break;
        case "endArrow":
          DB.applyToSelectedEdges({ endArrow: value });
          break;
        default:
          break;
      }
    });
  }

  /* ---------------------------------------------------------------- empty */

  function previewSvg(kind) {
    if(kind==="lane"||kind==="product"){
      const lane='M5 4h110v54H5z M5 22h110M5 40h110M21 4v54M30 10h20v6H30zM50 16l9 12M55 28h20v6H55zM75 34l9 12M80 46h20v6H80z';
      const prod='M39 5h42v14H39zM60 19v22M18 41V30h84v11M4 41h28v14H4zM46 41h28v14H46zM88 41h28v14H88z';
      return '<svg viewBox="0 0 120 62" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" fill="none"><path d="'+(kind==="lane"?lane:prod)+'"/></svg>';
    }
    if (kind === "flow") {
      return '<svg viewBox="0 0 120 62" fill="none" stroke="currentColor" stroke-width="1.4">' +
        '<rect x="8" y="8" width="34" height="15" rx="4"/><rect x="8" y="39" width="34" height="15" rx="4"/>' +
        '<path d="M25 23v16" stroke-dasharray="2 3"/><rect x="64" y="23" width="44" height="18" rx="9"/>' +
        '<path d="M42 15h11v17h11M42 46h11V32" stroke-dasharray="2 3"/></svg>';
    }
    if (kind === "mind") {
      return '<svg viewBox="0 0 120 62" fill="none" stroke="currentColor" stroke-width="1.4">' +
        '<rect x="42" y="24" width="36" height="15" rx="7"/>' +
        '<path d="M42 31H27v-12M42 31H27v12M78 31h15V19M78 31h15v12"/>' +
        '<rect x="9" y="12" width="20" height="10" rx="5"/><rect x="9" y="42" width="20" height="10" rx="5"/>' +
        '<rect x="91" y="12" width="20" height="10" rx="5"/><rect x="91" y="42" width="20" height="10" rx="5"/></svg>';
    }
    return '<svg viewBox="0 0 120 62" fill="none" stroke="currentColor" stroke-width="1.4">' +
      '<rect x="13" y="10" width="30" height="30" rx="3" transform="rotate(-5 28 25)"/>' +
      '<rect x="50" y="16" width="30" height="30" rx="3" transform="rotate(4 65 31)"/>' +
      '<rect x="82" y="8" width="26" height="26" rx="3" transform="rotate(-3 95 21)"/>' +
      '<path d="M18 50h84"/></svg>';
  }

  function templateCard(kind, title, desc) {
    return (
      '<button class="tpl-card" data-tpl="' + kind + '">' +
      '<span class="tpl-preview">' + previewSvg(kind) + "</span>" +
      "<b>" + esc(title) + "</b><span>" + esc(desc) + "</span></button>"
    );
  }

  function renderEmpty() {
    const root = DB.dom.emptyState;
    if (!root) return;
    if (DB.state.doc.nodes.length || (DB.studio && (DB.state.tool!=="select" || DB.state.doc.settings.startBlank))) {
      root.hidden = true;
      return;
    }
    root.hidden = false;
    if(!DB.studio) {
      root.innerHTML =
        '<div class="empty-card">' +
        '<div class="empty-icon">' + U.icon("mind") + "</div>" +
        "<h2>把想法画出来</h2>" +
        "<p>拖动形状、连接流程，或按 M 创建思维导图</p>" +
        '<div class="empty-templates">' +
        templateCard("flow", "流程图", "开始 · 判断 · 分支") +
        templateCard("mind", "思维导图", "中心主题 · 多级分支") +
        templateCard("notes", "会议便签", "彩色便签 · 快速记录") +
        "</div></div>";
      return;
    }
    if(root.firstChild)return;
    root.innerHTML =
      '<div class="empty-card">' +
      '<div class="empty-icon">' + U.icon("mind") + "</div>" +
      "<h2>新建画板</h2>" +
      "<p>选择模板开始，或从上方工具栏直接绘制</p>" +
      '<div class="empty-templates">' +
      templateCard("flow", "审批流程图", "申请、判断与驳回") +
      templateCard("lane", "运单泳道图", "货主、调度与司机分工") +
      templateCard("product", "产品架构图", "展示模块和功能层级") +
      '</div><button class="text-btn" data-tpl="blank" style="margin:12px auto 0;color:var(--accent)">从空白画板开始 →</button></div>';
  }

  function bindEmptyState() {
    const root = DB.dom.emptyState;
    if (!root) return;
    root.addEventListener("click", function (e) {
      const card = e.target.closest("[data-tpl]");
      if (!card) return;
      I.loadTemplate(card.getAttribute("data-tpl"));
    });
  }

  /* ------------------------------------------------------------- templates */

  function mkNode(shape, x, y, w, h, text, extra) {
    const opts = Object.assign({ shape: shape, x: x, y: y, w: w, h: h, text: text }, extra || {});
    return DB.model.createNode(opts);
  }

  function buildTemplate(kind) {
    const theme = DB.state.doc.settings.theme;
    if (kind==="lane"||kind==="product")return DB.businessTemplate(kind,theme);
    if (kind === "flow") {
      const doc = DB.newDoc("审批流程");
      doc.settings.theme = theme;
      const start = mkNode("start", 230, 90, 170, 50, "开始");
      const submit = mkNode("rect", 235, 188, 160, 60, "提交申请");
      const judge = mkNode("diamond", 215, 300, 200, 100, "审批通过？");
      const archive = mkNode("doc", 505, 308, 170, 84, "归档并通知");
      const fix = mkNode("rect", 235, 462, 160, 60, "补充材料");
      const note = mkNode("note", 500, 462, 200, 120, "审批一般会在 2 个工作日内完成。");
      if(DB.studio) {
        Object.assign(start,{fill:"#366af2",stroke:"#366af2",textColor:"#ffffff",shadow:false});
        Object.assign(submit,{fill:"#ecf3ff",textColor:"#2752a5",stroke:"#91b2fa"});
        Object.assign(judge,{fill:"#fff4df",textColor:"#8c5314",stroke:"#e5b663"});
        Object.assign(archive,{fill:"#dcf7ef",textColor:"#106655",stroke:"#75cdb6"});
        Object.assign(fix,{fill:"#f3edff",textColor:"#6c43af",stroke:"#bba0f0"});
      }
      doc.nodes = [start, submit, judge, archive, fix, note];
      doc.edges = [
        DB.model.createEdge(start, submit, { fromAnchor: "b", toAnchor: "t" }),
        DB.model.createEdge(submit, judge, { fromAnchor: "b", toAnchor: "t" }),
        DB.model.createEdge(judge, archive, { fromAnchor: "r", toAnchor: "l", label: "通过" }),
        DB.model.createEdge(judge, fix, { fromAnchor: "b", toAnchor: "t", label: "驳回" }),
        DB.model.createEdge(fix, submit, { fromAnchor: "l", toAnchor: "l", label: "重新提交", type: "curve" })
      ];
      return doc;
    }
    if (kind === "mind") {
      const doc = DB.newDoc("产品规划");
      doc.settings.theme = theme;
      const root = DB.model.createMindRoot(780, 280, "产品规划 Q4");
      const growth = DB.model.createMindChild(root, "用户增长", "right");
      const money = DB.model.createMindChild(root, "商业化", "right");
      const experience = DB.model.createMindChild(root, "体验升级", "right");
      const debt = DB.model.createMindChild(root, "技术债", "left");
      const team = DB.model.createMindChild(root, "团队", "left");
      const a = DB.model.createMindChild(growth, "裂变活动", "right");
      const b = DB.model.createMindChild(growth, "渠道投放", "right");
      const c = DB.model.createMindChild(money, "会员体系", "right");
      const d = DB.model.createMindChild(experience, "编辑器重构", "right");
      const e = DB.model.createMindChild(experience, "模板中心", "right");
      const f = DB.model.createMindChild(debt, "性能优化", "left");
      const g = DB.model.createMindChild(team, "招聘计划", "left");
      doc.nodes = [root, growth, money, experience, debt, team, a, b, c, d, e, f, g];
      return doc;
    }
    if (kind === "notes") {
      const doc = DB.newDoc("会议纪要");
      doc.settings.theme = theme;
      const title = mkNode("text", 220, 92, 260, 34, "周会纪要 · 12 / 13", { fontSize: 22, fontWeight: 650, align: "left" });
      const n1 = mkNode("note", 200, 158, 210, 140, "本周进展\n· 编辑器交互梳理\n· 画板性能优化", { fill: "#FFF6CC", stroke: "#F0D879" });
      const n2 = mkNode("note", 448, 158, 210, 140, "待办事项\n· 补充连线样式\n· 移动端适配", { fill: "#EAF1FF", stroke: "#BBD1FF", textColor: "#20418F" });
      const n3 = mkNode("note", 324, 342, 210, 140, "风险\n· 大文档渲染性能\n· 协作冲突处理", { fill: "#FDEBEC", stroke: "#F7C6C3", textColor: "#8A2B28" });
      doc.nodes = [title, n1, n2, n3];
      doc.edges = [];
      return doc;
    }
    const doc = DB.newDoc("未命名画板");
    doc.settings.theme = theme;
    return doc;
  }

  I.loadTemplate = function (kind) {
    const doc = buildTemplate(kind);
    if(!DB.studio) DB.loadDoc(doc);
    else {
      if(kind==='blank')doc.settings.startBlank=true;
      if(DB.state.doc.nodes.length && DB.embedded && DB.newFromTemplate) {
        I.closeModal();DB.newFromTemplate(kind);return;
      }
      if(DB.state.doc.nodes.length && !window.confirm("替换画板上的内容？可以用 ⌘Z 撤销。"))return;
      if (DB.state.doc.title && DB.state.doc.title!=='未命名画板' && !DB.state.doc.nodes.length) doc.title=DB.state.doc.title;
      DB.change(()=>{DB.clearSelection();DB.state.doc=doc;DB.layout.all()});
    }
    DB.state.doc.title = doc.title;
    if (DB.dom.docTitle) DB.dom.docTitle.value = doc.title;
    DB.fitView(80);
    if(DB.studio)DB.render.minimap();
    DB.saveNow();
    I.closeModal();
    I.refresh();
    if(!DB.studio||kind!=="blank")I.toast("已载入「" + doc.title + "」");
  };

  /* ---------------------------------------------------------------- modals */

  I.isModalOpen = function () {
    return !!(DB.dom.modalRoot && DB.dom.modalRoot.firstChild);
  };

  I.closeModal = function () {
    if (DB.dom.modalRoot) DB.dom.modalRoot.innerHTML = "";
  };

  function modalShell(title, body, cls) {
    return (
      '<div class="modal-backdrop" data-backdrop>' +
      '<div class="modal ' + (cls || "") + '" role="dialog" aria-modal="true">' +
      '<div class="modal-head"><h3>' + esc(title) + "</h3>" +
      '<button class="icon-btn" data-close title="关闭">' + U.icon("close") + "</button></div>" +
      '<div class="modal-body">' + body + "</div></div></div>"
    );
  }

  function bindModalRoot() {
    const root = DB.dom.modalRoot;
    if (!root) return;
    root.addEventListener("click", function (e) {
      if (e.target.closest("[data-close]")) {
        I.closeModal();
        return;
      }
      if (e.target.hasAttribute && e.target.hasAttribute("data-backdrop")) {
        I.closeModal();
        return;
      }
      const tpl = e.target.closest("[data-tpl]");
      if (tpl) {
        I.loadTemplate(tpl.getAttribute("data-tpl"));
        return;
      }
      if (e.target.closest("[data-about]")) {
        I.openAbout();
      }
    });
  }

  I.openTemplates = function () {
    const body =
      '<div class="mini-note" style="margin-bottom:12px">' + (!DB.studio?"选择一个起点，模板会替换当前画板内容（可在导入前先导出备份）。":DB.embedded && DB.newFromTemplate?"已有内容时将新建画板，原画板会保留。":"选择模板会替换当前画板，可撤销。") + '</div>' +
      '<div class="empty-templates" style="grid-template-columns:repeat(2,1fr)">' +
      templateCard("flow", "审批流程图", "开始、判断、通过与驳回") +
      (DB.studio ? templateCard("lane", "运单泳道图", "货主、调度与司机分工") +
      templateCard("product", "产品架构图", "展示模块和功能层级") : "") +
      templateCard("mind", "产品规划导图", "中心主题与左右分支") +
      templateCard("notes", "会议便签", "三色便签与标题") +
      '<button class="tpl-card" data-tpl="blank"><span class="tpl-preview">' + U.icon("blank") + "</span><b>空白画板</b><span>从一张白纸开始</span></button>" +
      "</div>";
    DB.dom.modalRoot.innerHTML = modalShell("模板中心", body);
  };

  I.openHelp = function () {
    function row(label, keys) {
      return '<div class="shortcut-row"><span>' + esc(label) + "</span><span class=\"keys\">" +
        keys.split(" ").map(function (k) { return '<span class="kbd">' + esc(k) + "</span>"; }).join("") +
        "</span></div>";
    }
    const body =
      '<div class="help-grid">' +
      '<div class="help-section-title">通用</div>' +
      row("撤销 / 重做", "⌘ Z") +
      row("保存到本地", "⌘ S") +
      row("全选 / 复制 / 粘贴", "⌘ A") +
      row("创建副本", "⌘ D") +
      row("删除选中", "⌫") +
      '<div class="help-section-title">画布</div>' +
      row("选择 / 抓手", "V H") +
      row("形状 / 连线", "R L") +
      row("文本 / 便签", "T N") +
      row("思维导图", "M") +
      row("适应画布 / 选区", "⇧ 1") +
      row("缩放", "⌘ ±") +
      row("平移", "Space") +
      '<div class="help-section-title">思维导图</div>' +
      row("添加子主题", "Tab") +
      row("添加同级主题", "Enter") +
      row("提升层级", "⇧ Tab") +
      row("编辑主题", "F2") +
      row("移到左 / 右分支", "拖到中心两侧") +
      '<div class="help-section-title">连线与形状</div>' +
      row("从锚点拖出连线", "拖动圆点") +
      row("编辑文字 / 标签", "双击") +
      row("微移", "↑ ↓ ← →") +
      row("删除", "⌫") +
      "</div>" +
      '<div class="about-card" style="margin-top:16px">' +
      "<b>Diagram Board</b> · 纯 HTML / SVG 画板，数据默认保存在浏览器 localStorage，也可以导出 JSON 备份。" +
      '<div style="margin-top:8px"><button class="btn" data-about>关于与数据说明</button></div></div>';
    DB.dom.modalRoot.innerHTML = modalShell("快捷键与帮助", body);
  };

  I.openAbout = function () {
    const body =
      '<div class="about-card">' +
      "<b>Diagram Board 1.0</b><br>一个无依赖的 HTML 画板编辑器：流程图、思维导图、便签与自由文本。" +
      "<br><br><b>数据</b><br>自动保存在当前浏览器的 localStorage（键名 <code>dsh-board-v1</code>）。" +
      "清理浏览器数据会丢失画板，重要内容请用「导出 → JSON」备份。" +
      "<br><br><b>导出</b><br>PNG（2x 高清）、SVG、JSON；JSON 可在另一台设备导入恢复。" +
      "<br><br><b>操作</b><br>双击图元编辑文字；拖动锚点连线；思维导图 Tab / Enter 快速建枝；右键查看更多。" +
      "</div>";
    DB.dom.modalRoot.innerHTML = modalShell("关于画板", body);
  };

  /* ----------------------------------------------------------------- menus */

  function menuItemsHtml(items, compact) {
    return items.map(function (it, i) {
      if (it.sep) return '<div class="' + (compact ? "cm-sep" : "menu-sep") + '"></div>';
      if (it.caption) return '<div class="cm-caption">' + esc(it.caption) + "</div>";
      const icon = it.icon && U.hasIcon(it.icon) ? U.icon(it.icon) : "";
      if (compact) {
        return (
          '<button class="cm-item' + (it.danger ? " is-danger" : "") + '" data-idx="' + i + '"' + (it.disabled ? " disabled" : "") + ">" +
          icon + '<span class="cm-label">' + esc(it.label) + "</span>" +
          (it.hint ? '<span class="cm-key">' + esc(it.hint) + "</span>" : "") + "</button>"
        );
      }
      return (
        '<button class="menu-item" data-idx="' + i + '"' + (it.disabled ? " disabled" : "") + ">" +
        icon + "<span>" + esc(it.label) + "</span>" +
        (it.hint ? '<span class="menu-hint">' + esc(it.hint) + "</span>" : "") + "</button>"
      );
    }).join("");
  }

  function bindMenu(menu) {
    if (!menu) return;
    menu.addEventListener("click", function (e) {
      const btn = e.target.closest("[data-idx]");
      if (!btn) return;
      const item = menu._items && menu._items[Number(btn.getAttribute("data-idx"))];
      I.closeTransient();
      if (item && item.action) item.action();
    });
  }

  function positionMenu(menu, x, y) {
    const ws = DB.dom.workspace.getBoundingClientRect();
    menu.hidden = false;
    const mw = menu.offsetWidth;
    const mh = menu.offsetHeight;
    menu.style.left = Math.max(8, Math.min(x, ws.width - mw - 8)) + "px";
    menu.style.top = Math.max(8, Math.min(y, ws.height - mh - 8)) + "px";
  }

  I.showContextMenu = function (x, y, items) {
    const menu = DB.dom.contextMenu;
    if (!menu) return;
    menu.innerHTML = menuItemsHtml(items, true);
    menu._items = items;
    positionMenu(menu, x, y);
  };

  I.openExportMenu = function () {
    const menu = DB.dom.exportMenu;
    const btn = DB.dom.btnExport;
    if (!menu || !btn) return;
    if (!menu.hidden) {
      I.closeTransient();
      return;
    }
    const items = [
      { label: "导出 PNG（2x 高清）", hint: ".png", icon: "download", action: function () { exportPNG(2); } },
      { label: "导出 PNG（1x）", hint: ".png", icon: "download", action: function () { exportPNG(1); } },
      { label: "导出 SVG", hint: ".svg", icon: "download", action: exportSVG },
      { label: "导出 JSON 备份", hint: ".json", icon: "download", action: exportJSON },
      { label: "导入 JSON", hint: ".json", icon: "upload", action: importJSON },
      { sep: true },
      { label: "保存到本地", hint: "⌘S", icon: "check", action: function () { DB.saveNow(); I.toast("画板已保存到本地"); } }
    ];
    menu.innerHTML = menuItemsHtml(items, false);
    menu._items = items;
    const ws = DB.dom.workspace.getBoundingClientRect();
    const br = btn.getBoundingClientRect();
    menu.hidden = false;
    const mw = menu.offsetWidth;
    const left = Math.max(8, br.right - ws.left - mw);
    menu.style.left = left + "px";
    menu.style.top = br.bottom - ws.top + 8 + "px";
  };

  I.closeTransient = function () {
    closeShapePopover();
    if (DB.dom.contextMenu) DB.dom.contextMenu.hidden = true;
    if (DB.dom.exportMenu) DB.dom.exportMenu.hidden = true;
  };

  /* ---------------------------------------------------------------- export */

  function exportBounds() {
    const nodes = DB.state.doc.nodes;
    if (!nodes.length) return null;
    return U.padRect(U.bboxOfNodes(nodes), 96);
  }

  function exportSvgMarkup(bounds) {
    const scene = DB.dom.scene;
    const clone = scene.cloneNode(true);
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    const overlay = clone.querySelector("#overlay");
    if (overlay) overlay.remove();
    const world = clone.querySelector("#world");
    if (world) world.removeAttribute("transform");
    const defs = clone.querySelector("defs");
    const bg = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    bg.setAttribute("x", bounds.x);
    bg.setAttribute("y", bounds.y);
    bg.setAttribute("width", bounds.w);
    bg.setAttribute("height", bounds.h);
    bg.setAttribute("fill", DB.colors().canvas);
    if (defs && defs.nextSibling) clone.insertBefore(bg, defs.nextSibling);
    else clone.insertBefore(bg, clone.firstChild);
    clone.setAttribute("viewBox", bounds.x + " " + bounds.y + " " + bounds.w + " " + bounds.h);
    clone.setAttribute("width", String(Math.round(bounds.w)));
    clone.setAttribute("height", String(Math.round(bounds.h)));
    return '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(clone);
  }

  function exportPNG(factor) {
    const bounds = exportBounds();
    if (!bounds) {
      I.toast("画布还是空的");
      return;
    }
    const svg = exportSvgMarkup(bounds);
    const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = function () {
      const maxDim = Math.max(bounds.w, bounds.h);
      const scale = Math.min(factor, 8000 / maxDim);
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bounds.w * scale));
      canvas.height = Math.max(1, Math.round(bounds.h * scale));
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = DB.colors().canvas;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      canvas.toBlob(function (png) {
        if (!png) {
          I.toast("导出 PNG 失败");
          return;
        }
        U.download(U.safeFilename(DB.state.doc.title) + (factor > 1 ? "@2x" : "") + ".png", png);
        I.toast("PNG 已导出");
      }, "image/png");
    };
    img.onerror = function () {
      URL.revokeObjectURL(url);
      I.toast("导出 PNG 失败");
    };
    img.src = url;
  }

  function exportSVG() {
    const bounds = exportBounds();
    if (!bounds) {
      I.toast("画布还是空的");
      return;
    }
    U.download(U.safeFilename(DB.state.doc.title) + ".svg", exportSvgMarkup(bounds), "image/svg+xml;charset=utf-8");
    I.toast("SVG 已导出");
  }

  function exportJSON() {
    U.download(
      U.safeFilename(DB.state.doc.title) + ".json",
      JSON.stringify(DB.exportData(), null, 2),
      "application/json"
    );
    I.toast("JSON 已导出");
  }

  function importJSON() {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "application/json,.json";
    input.addEventListener("change", function () {
      const file = input.files && input.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = function () {
        try {
          const data = JSON.parse(String(reader.result));
          DB.importData(data);
          if (DB.dom.docTitle) DB.dom.docTitle.value = DB.state.doc.title;
          DB.fitView(80);
          I.refresh();
          I.toast("已导入画板");
        } catch (err) {
          I.toast("导入失败：文件格式不正确");
        }
      };
      reader.readAsText(file);
    });
    input.click();
  }

  /* ------------------------------------------------------------------ misc */

  I.toast = function (msg, opts) {
    const box = DB.dom.toasts;
    if (!box) return;
    while (box.children.length >= 3) box.removeChild(box.firstChild);
    const t = document.createElement("div");
    t.className = "toast";
    t.innerHTML = U.icon(opts && opts.error ? "info" : "check") + "<span>" + esc(msg) + "</span>";
    box.appendChild(t);
    setTimeout(function () {
      t.classList.add("is-leaving");
      setTimeout(function () { t.remove(); }, 260);
    }, 2400);
  };

  function syncSaveState() {
    const el = DB.dom.saveState;
    if (!el) return;
    el.classList.toggle("is-dirty", !!DB.state.dirty);
    const text = DB.state.dirty ? "未保存" : "已保存";
    if (el.lastChild && el.lastChild.nodeType === 3) el.lastChild.nodeValue = text;
    else el.appendChild(document.createTextNode(text));
  }

  function refreshToolbar() {
    const bar = DB.dom.toolbar;
    if (bar) {
      const tool = DB.state.tool;
      bar.querySelectorAll("[data-tool]").forEach(function (b) {
        b.classList.toggle("is-active", b.getAttribute("data-tool") === tool);
      });
      const shapeBtn = $("shapeBtn");
      if (shapeBtn) {
        const shape = DB.SHAPES.find(function (s) { return s.id === DB.state.activeShape; });
        shapeBtn.title = "形状" + (shape ? "：" + shape.name : "") + " (R)";
      }
    }
    if (DB.dom.btnUndo) DB.dom.btnUndo.disabled = !DB.canUndo();
    if (DB.dom.btnRedo) DB.dom.btnRedo.disabled = !DB.canRedo();
    const zoomBar = DB.dom.zoomBar;
    if (zoomBar) {
      const gridBtn = zoomBar.querySelector('[data-zoom="grid"]');
      if (gridBtn) gridBtn.classList.toggle("is-active", !!DB.state.doc.settings.grid && DB.state.doc.settings.grid!=="none");
      const miniBtn = zoomBar.querySelector('[data-zoom="minimap"]');
      if (miniBtn) miniBtn.classList.toggle("is-active", !!DB.state.minimap);
    }
  }

  function applyTheme() {
    const theme = (DB.state.doc.settings && DB.state.doc.settings.theme) || "light";
    document.documentElement.setAttribute("data-theme", theme);
    if (DB.dom.btnTheme) {
      DB.dom.btnTheme.innerHTML = U.icon(theme === "dark" ? "sun" : "moon");
      DB.dom.btnTheme.title = theme === "dark" ? "切换到浅色" : "切换到深色";
    }
    if (DB.dom.hintBar) DB.dom.hintBar.classList.toggle("hide", false);
  }

  I.refresh = function () {
    if (!DB.state.doc) return;
    refreshToolbar();
    syncSaveState();
    renderPanel();
    if(DB.quickActions)DB.quickActions();
    renderEmpty();
    applyTheme();
    if (DB.dom.docTitle && document.activeElement !== DB.dom.docTitle) {
      DB.dom.docTitle.value = DB.state.doc.title || "未命名画板";
    }
    document.title = (DB.state.doc.title || "未命名画板") + " · Diagram Board";
    if (DB.dom.minimap) DB.dom.minimap.hidden = !DB.state.minimap || !DB.state.doc.nodes.length;
  };

  /* ------------------------------------------------------------------ init */

  I.init = function () {
    cacheDom();
    if (DB.dom.btnUndo) DB.dom.btnUndo.innerHTML = U.icon("undo");
    if (DB.dom.btnRedo) DB.dom.btnRedo.innerHTML = U.icon("redo");
    if (DB.dom.btnHelp) DB.dom.btnHelp.innerHTML = U.icon("help");
    buildToolbar();
    buildZoomBar();
    buildHintBar();
    bindShapePopover();
    bindPanel();
    bindEmptyState();
    bindMenu(DB.dom.contextMenu);
    bindMenu(DB.dom.exportMenu);
    bindModalRoot();

    if (DB.dom.btnUndo) DB.dom.btnUndo.addEventListener("click", function () { DB.undo(); });
    if (DB.dom.btnRedo) DB.dom.btnRedo.addEventListener("click", function () { DB.redo(); });
    if (DB.dom.btnHelp) DB.dom.btnHelp.addEventListener("click", function () { I.openHelp(); });
    if (DB.dom.btnExport) DB.dom.btnExport.addEventListener("click", function (e) { e.stopPropagation(); I.openExportMenu(); });
    if (DB.dom.btnTheme) {
      DB.dom.btnTheme.addEventListener("click", function () {
        const prev = DB.colors();
        DB.state.doc.settings.theme = DB.state.doc.settings.theme === "dark" ? "light" : "dark";
        const next = DB.colors();
        DB.remapTheme(prev, next);
        applyTheme();
        DB.render.all();
        DB.saveDebounced();
        I.refresh();
      });
    }
    if (DB.dom.docTitle) {
      DB.dom.docTitle.addEventListener("input", function () {
        DB.state.doc.title = DB.dom.docTitle.value;
        document.title = (DB.state.doc.title || "未命名画板") + " · Diagram Board";
        DB.markDirty();
        DB.saveDebounced();
      });
      DB.dom.docTitle.addEventListener("keydown", function (e) {
        if (e.key === "Enter") {
          e.preventDefault();
          DB.dom.docTitle.blur();
        }
      });
    }
    document.addEventListener("pointerdown", function (e) {
      if (shapeOpen && !e.target.closest("#shapePopover") && !e.target.closest("#shapeBtn")) closeShapePopover();
      if (DB.dom.exportMenu && !DB.dom.exportMenu.hidden && !e.target.closest("#exportMenu") && !e.target.closest("#btnExport")) {
        DB.dom.exportMenu.hidden = true;
      }
      if (DB.dom.contextMenu && !DB.dom.contextMenu.hidden && !e.target.closest("#contextMenu")) {
        DB.dom.contextMenu.hidden = true;
      }
    });
    applyTheme();
    I.refresh();
  };

  /* 内嵌到云猫笔记时，导出/导入由外层工具条的「导出」菜单调用 */
  I.exportPNG = exportPNG;
  I.exportSVG = exportSVG;
  I.exportJSON = exportJSON;
  I.importJSON = importJSON;
})();
