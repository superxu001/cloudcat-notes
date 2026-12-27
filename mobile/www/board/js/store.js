/* global window, document, localStorage */
(function () {
  "use strict";

  const DB = window.DB;
  const U = DB.util;

  // 仅独立画板使用新版工具，保留普通笔记内嵌画布的界面。
  DB.studio = new URLSearchParams(location.search).get("embed") === "1";
  if (DB.studio) document.documentElement.classList.add("studio");
  DB.STORAGE_KEY = "dsh-board-v1";
  DB.VERSION = 1;

  DB.PALETTE = [
    "#3370FF",
    "#7C5CFF",
    "#00A870",
    "#FF8800",
    "#F54A45",
    "#14C0C9",
    "#E34D9B",
    "#8A6A3D",
  ];

  DB.FILL_SWATCHES = [
    "#FFFFFF",
    "#F2F3F5",
    "#EAF1FF",
    "#E8F7F0",
    "#FFF4E6",
    "#FDEBEC",
    "#F3EEFF",
    "#FFF9DB",
  ];

  DB.STROKE_SWATCHES = [
    "#C9CDD4",
    "#8F959E",
    "#3370FF",
    "#00A870",
    "#FF8800",
    "#F54A45",
    "#7C5CFF",
    "#1F2329",
  ];

  DB.BRANCH_COLORS = ["#3370FF", "#00A870", "#FF8800", "#7C5CFF", "#F54A45", "#14C0C9"];

  DB.SHAPES = [
    { id: "rect", name: "矩形", cat: "基础" },
    { id: "roundRect", name: "圆角矩形", cat: "基础" },
    { id: "ellipse", name: "椭圆", cat: "基础" },
    { id: "diamond", name: "菱形", cat: "基础" },
    { id: "triangle", name: "三角形", cat: "基础" },
    { id: "rightTriangle", name: "直角三角形", cat: "基础" },
    { id: "parallelogram", name: "平行四边形", cat: "基础" },
    { id: "trapezoid", name: "梯形", cat: "基础" },
    { id: "pentagon", name: "五边形", cat: "基础" },
    { id: "hexagon", name: "六边形", cat: "基础" },
    { id: "octagon", name: "八边形", cat: "基础" },
    { id: "star", name: "五角星", cat: "基础" },
    { id: "cross", name: "十字形", cat: "基础" },
    { id: "cloud", name: "云朵", cat: "基础" },
    { id: "speech", name: "对话框", cat: "基础" },
    { id: "roundSpeech", name: "圆角气泡", cat: "基础" },
    { id: "teardrop", name: "水滴", cat: "基础" },
    { id: "card", name: "卡片", cat: "基础" },
    { id: "cube", name: "立方体", cat: "基础" },
    { id: "arrowRight", name: "右箭头", cat: "基础" },
    { id: "arrowLeft", name: "左箭头", cat: "基础" },
    { id: "arrowDouble", name: "双向箭头", cat: "基础" },
    { id: "chevron", name: "V 形箭头", cat: "基础" },
    { id: "line", name: "直线", cat: "直线" },
    { id: "dashedLine", name: "虚线", cat: "直线" },
    { id: "arrowLine", name: "单向箭头", cat: "直线" },
    { id: "doubleArrowLine", name: "双向箭头线", cat: "直线" },
    { id: "swimlane", name: "横向泳道", cat: "泳道" },
    { id: "swimlaneV", name: "纵向泳道", cat: "泳道" },
    { id: "swimlaneGrid", name: "泳道矩阵", cat: "泳道" },
    { id: "process", name: "流程", cat: "流程图" },
    { id: "start", name: "开始 / 结束", cat: "流程图" },
    { id: "dataIO", name: "数据", cat: "流程图" },
    { id: "doc", name: "文档", cat: "流程图" },
    { id: "cylinder", name: "数据库", cat: "流程图" },
    { id: "directData", name: "直接数据", cat: "流程图" },
    { id: "delay", name: "延迟", cat: "流程图" },
    { id: "predefined", name: "预定义流程", cat: "流程图" },
    { id: "manualInput", name: "手动输入", cat: "流程图" },
    { id: "manualOperation", name: "手动操作", cat: "流程图" },
    { id: "preparation", name: "准备", cat: "流程图" },
    { id: "offPage", name: "离页连接符", cat: "流程图" },
    { id: "onPage", name: "页内连接符", cat: "流程图" },
    { id: "or", name: "或", cat: "流程图" },
    { id: "merge", name: "合并", cat: "流程图" },
    { id: "summing", name: "汇总连接", cat: "流程图" },
    { id: "internalStorage", name: "内部存储", cat: "流程图" },
    { id: "display", name: "显示", cat: "流程图" },
    { id: "extract", name: "提取", cat: "流程图" },
    { id: "classBox", name: "类 / 表格", cat: "类图" },
    { id: "package", name: "包", cat: "类图" },
  ];

  DB.state = {
    doc: null,
    view: { x: 0, y: 0, scale: 1 },
    selection: { nodes: new Set(), edges: new Set() },
    tool: "select",
    activeShape: "rect",
    editing: null,
    hoverNode: null,
    hoverEdge: null,
    guides: [],
    marquee: null,
    temp: null,
    clipboard: null,
    drag: null,
    dirty: false,
    minimap: !DB.studio,
    _pending: null,
    _changeDepth: 0,
    _undo: [],
    _redo: [],
    _pasteCount: 0,
    _boundPanels: false,
  };

  DB.colors = function () {
    const dark = DB.state.doc && DB.state.doc.settings && DB.state.doc.settings.theme === "dark";
    return {
      dark: dark,
      fill: dark ? "#25272D" : "#FFFFFF",
      stroke: dark ? "#3D4048" : "#D9DCE1",
      text: dark ? "#E8EAED" : "#1F2329",
      edge: dark ? "#808691" : "#8F959E",
      canvas: dark ? "#17181C" : "#F7F8FA",
      nodeSoft: dark ? "#2C2E35" : "#F7F8FA",
      mindLink: dark ? "#5A6170" : "#B4B9C2",
      mindRootFill: dark ? "#E8EAED" : "#1F2329",
      mindRootText: dark ? "#1F2329" : "#FFFFFF",
      mindChild: dark ? "#23252B" : "#FFFFFF",
      mindChildStroke: dark ? "#3A3D45" : "#E1E4E8",
    };
  };

  DB.nodeTitle = function (node) {
    if (!node) return "节点";
    if (node.kind === "mind") {
      const depth = DB.mindDepth(node);
      return depth === 0 ? "中心主题" : depth === 1 ? "分支主题" : "子主题";
    }
    if (node.kind === "text") return "文本";
    if (node.kind === "note") return "便签";
    const shape = DB.SHAPES.find(function (s) {
      return s.id === node.shape;
    });
    return shape ? shape.name : "形状";
  };

  /* ------------------------------------------------------------- factories */

  DB.model = {
    shapeDefaults: function (shape) {
      const c = DB.colors();
      const lineShapes = { line: 1, dashedLine: 1, arrowLine: 1, doubleArrowLine: 1 };
      const map = {
        rect: [160, 64],
        roundRect: [160, 64],
        diamond: [180, 96],
        ellipse: [160, 64],
        parallelogram: [160, 64],
        trapezoid: [160, 64],
        pentagon: [160, 68],
        hexagon: [160, 64],
        octagon: [160, 64],
        star: [120, 120],
        cross: [96, 96],
        cloud: [180, 96],
        speech: [176, 92],
        roundSpeech: [176, 92],
        teardrop: [96, 112],
        card: [160, 76],
        cube: [160, 88],
        triangle: [140, 108],
        rightTriangle: [140, 104],
        arrowRight: [160, 72],
        arrowLeft: [160, 72],
        arrowDouble: [160, 72],
        chevron: [150, 64],
        line: [160, 24],
        dashedLine: [160, 24],
        arrowLine: [160, 24],
        doubleArrowLine: [160, 24],
        cylinder: [160, 88],
        doc: [160, 72],
        start: [160, 52],
        delay: [160, 64],
        manualInput: [160, 64],
        predefined: [160, 64],
        process: [160, 64],
        dataIO: [160, 64],
        directData: [160, 72],
        manualOperation: [160, 64],
        preparation: [160, 64],
        offPage: [160, 72],
        onPage: [72, 72],
        or: [76, 72],
        merge: [140, 72],
        summing: [72, 72],
        internalStorage: [160, 76],
        display: [160, 80],
        extract: [140, 72],
        classBox: [220, 120],
        package: [180, 112],
        swimlane: [560, 300],
        swimlaneV: [560, 300],
        swimlaneGrid: [560, 320],
        text: [160, 40],
        note: [200, 132],
      };
      const size = map[shape] || map.rect;
      const isLine = !!lineShapes[shape];
      return {
        w: size[0],
        h: size[1],
        fill: isLine ? "none" : ((shape === "swimlane" || shape === "swimlaneV" || shape === "swimlaneGrid") ? c.fill : c.fill),
        stroke: isLine ? (shape === "dashedLine" ? "#3370FF" : "#646A73") : ((shape === "swimlane" || shape === "swimlaneV" || shape === "swimlaneGrid") ? "#C9CDD4" : c.stroke),
        textColor: c.text,
        strokeWidth: isLine ? 2 : 1.5,
        radius: shape === "roundRect" ? 14 : shape === "start" ? 999 : 8,
        dashed: shape === "dashedLine",
        shadow: false,
      };
    },

    createNode: function (opts) {
      const o = opts || {};
      const shape = o.shape || "rect";
      const kind = o.kind || (shape === "text" ? "text" : shape === "note" ? "note" : "shape");
      const d = DB.model.shapeDefaults(shape);
      const node = {
        id: o.id || U.uid("n"),
        kind: kind,
        shape: shape,
        x: o.x || 0,
        y: o.y || 0,
        w: o.w || d.w,
        h: o.h || d.h,
        text: o.text == null ? "" : o.text,
        fontSize: o.fontSize || (kind === "note" ? 15 : 14),
        fontWeight: o.fontWeight || 400,
        textColor: o.textColor || (kind === "note" ? "#5B4A00" : d.textColor),
        align: o.align || (kind === "text" ? "left" : "center"),
        fill: o.fill !== undefined ? o.fill : kind === "note" ? "#FFF6CC" : kind === "text" ? "none" : d.fill,
        stroke: o.stroke !== undefined ? o.stroke : kind === "note" ? "#F0D879" : kind === "text" ? "none" : d.stroke,
        strokeWidth: o.strokeWidth !== undefined ? o.strokeWidth : kind === "text" ? 0 : d.strokeWidth,
        radius: o.radius !== undefined ? o.radius : kind === "note" ? 10 : d.radius,
        dashed: !!o.dashed,
        shadow: o.shadow !== undefined ? o.shadow : d.shadow,
        opacity: 1,
      };
      return node;
    },

    createMindRoot: function (x, y, text) {
      const c = DB.colors();
      const treeId = U.uid("t");
      const node = {
        id: U.uid("n"),
        kind: "mind",
        shape: "roundRect",
        x: x - 80,
        y: y - 24,
        w: 160,
        h: 48,
        text: text || "中心主题",
        fontSize: 16,
        fontWeight: 600,
        textColor: c.mindRootText,
        align: "center",
        fill: c.mindRootFill,
        stroke: "none",
        strokeWidth: 0,
        radius: 12,
        dashed: false,
        shadow: true,
        opacity: 1,
        mind: {
          treeId: treeId,
          parentId: null,
          side: "right",
          collapsed: false,
          color: c.mindRootFill,
        },
      };
      return node;
    },

    createMindChild: function (parent, text, side) {
      const c = DB.colors();
      const depth = DB.mindDepth(parent);
      const root = DB.mindRootOf(parent);
      const treeId = root ? root.mind.treeId : parent.mind.treeId;
      const siblings = DB.mindChildren(parent);
      let color = null;
      if (depth === 0) {
        color = DB.BRANCH_COLORS[siblings.length % DB.BRANCH_COLORS.length];
      }
      const isRootChild = depth === 0;
      const node = {
        id: U.uid("n"),
        kind: "mind",
        shape: "roundRect",
        x: parent.x + parent.w + 48,
        y: parent.y,
        w: 128,
        h: 38,
        text: text || "分支主题",
        fontSize: isRootChild ? 14.5 : 13.5,
        fontWeight: isRootChild ? 550 : 400,
        textColor: c.text,
        align: "center",
        fill: c.mindChild,
        stroke: c.mindChildStroke,
        strokeWidth: 1,
        radius: 9,
        dashed: false,
        shadow: false,
        opacity: 1,
        mind: {
          treeId: treeId,
          parentId: parent.id,
          side: depth === 0 ? side || "right" : parent.mind.side,
          collapsed: false,
          color: color || parent.mind.color || DB.BRANCH_COLORS[0],
        },
      };
      return node;
    },

    createEdge: function (from, to, opts) {
      const o = opts || {};
      return {
        id: o.id || U.uid("e"),
        from: { node: from.id, anchor: o.fromAnchor || "auto" },
        to: { node: to.id, anchor: o.toAnchor || "auto" },
        type: o.type || "ortho",
        color: o.color || DB.colors().edge,
        width: o.width || 1.5,
        dashed: !!o.dashed,
        startArrow: o.startArrow || "none",
        endArrow: o.endArrow || "arrow",
        label: o.label || "",
        labelSize: 12,
      };
    },
  };

  /* ------------------------------------------------------------- document */

  DB.newDoc = function (title) {
    return {
      title: title || "未命名画板",
      nodes: [],
      edges: [],
      settings: { grid: DB.studio?"none":"dots", snap: true, theme: "light" },
      updatedAt: Date.now(),
    };
  };

  DB.getNode = function (id) {
    const nodes = DB.state.doc.nodes;
    for (let i = 0; i < nodes.length; i++) if (nodes[i].id === id) return nodes[i];
    return null;
  };

  DB.getEdge = function (id) {
    const edges = DB.state.doc.edges;
    for (let i = 0; i < edges.length; i++) if (edges[i].id === id) return edges[i];
    return null;
  };

  DB.nodeIndex = function (id) {
    const nodes = DB.state.doc.nodes;
    for (let i = 0; i < nodes.length; i++) if (nodes[i].id === id) return i;
    return -1;
  };

  DB.edgeIndex = function (id) {
    const edges = DB.state.doc.edges;
    for (let i = 0; i < edges.length; i++) if (edges[i].id === id) return i;
    return -1;
  };

  DB.selectionNodes = function () {
    const sel = DB.state.selection.nodes;
    return DB.state.doc.nodes.filter(function (n) {
      return sel.has(n.id);
    });
  };

  DB.selectionEdges = function () {
    const sel = DB.state.selection.edges;
    return DB.state.doc.edges.filter(function (e) {
      return sel.has(e.id);
    });
  };

  DB.isSelected = function (id) {
    return DB.state.selection.nodes.has(id) || DB.state.selection.edges.has(id);
  };

  DB.isSelectedNode = function (id) {
    return DB.state.selection.nodes.has(id);
  };

  /* ------------------------------------------------------------- selection */

  DB.clearSelection = function () {
    DB.state.selection.nodes.clear();
    DB.state.selection.edges.clear();
  };

  DB.selectOnly = function (nodeId, edgeId) {
    DB.clearSelection();
    if (nodeId) DB.state.selection.nodes.add(nodeId);
    if (edgeId) DB.state.selection.edges.add(edgeId);
  };

  DB.selectNodes = function (ids, additive) {
    if (!additive) DB.clearSelection();
    (ids || []).forEach(function (id) {
      DB.state.selection.nodes.add(id);
    });
  };

  DB.toggleNodeSelection = function (id) {
    if (DB.state.selection.nodes.has(id)) DB.state.selection.nodes.delete(id);
    else DB.state.selection.nodes.add(id);
    DB.state.selection.edges.clear();
  };

  DB.selectAll = function () {
    DB.clearSelection();
    DB.state.doc.nodes.forEach(function (n) {
      DB.state.selection.nodes.add(n.id);
    });
    DB.state.doc.edges.forEach(function (e) {
      DB.state.selection.edges.add(e.id);
    });
  };

  DB.pruneSelection = function () {
    const nodeIds = new Set(DB.state.doc.nodes.map(function (n) { return n.id; }));
    const edgeIds = new Set(DB.state.doc.edges.map(function (e) { return e.id; }));
    Array.from(DB.state.selection.nodes).forEach(function (id) {
      if (!nodeIds.has(id)) DB.state.selection.nodes.delete(id);
    });
    Array.from(DB.state.selection.edges).forEach(function (id) {
      if (!edgeIds.has(id)) DB.state.selection.edges.delete(id);
    });
  };

  /* ---------------------------------------------------------------- mind */

  DB.mindChildren = function (node) {
    if (!node || !node.mind) return [];
    return DB.state.doc.nodes.filter(function (n) {
      return n.mind && n.mind.parentId === node.id;
    });
  };

  DB.mindParent = function (node) {
    if (!node || !node.mind || !node.mind.parentId) return null;
    return DB.getNode(node.mind.parentId);
  };

  DB.mindDepth = function (node) {
    let depth = 0;
    let cur = node;
    const guard = new Set();
    while (cur && cur.mind && cur.mind.parentId && !guard.has(cur.id)) {
      guard.add(cur.id);
      cur = DB.getNode(cur.mind.parentId);
      depth++;
      if (depth > 100) break;
    }
    return depth;
  };

  DB.mindRootOf = function (node) {
    let cur = node;
    const guard = new Set();
    while (cur && cur.mind && cur.mind.parentId && !guard.has(cur.id)) {
      guard.add(cur.id);
      cur = DB.getNode(cur.mind.parentId);
    }
    return cur;
  };

  DB.mindDescendants = function (node) {
    const out = [];
    const stack = DB.mindChildren(node).slice();
    while (stack.length) {
      const n = stack.pop();
      out.push(n);
      const kids = DB.mindChildren(n);
      for (let i = 0; i < kids.length; i++) stack.push(kids[i]);
    }
    return out;
  };

  DB.mindTrees = function () {
    return DB.state.doc.nodes.filter(function (n) {
      return n.kind === "mind" && n.mind && !n.mind.parentId;
    });
  };

  DB.mindRootChildIndex = function (node) {
    const root = DB.mindRootOf(node);
    if (!root) return 0;
    const kids = DB.mindChildren(root);
    return Math.max(0, kids.indexOf(node));
  };

  DB.addMindChild = function (parent, opts) {
    const o = opts || {};
    const node = DB.model.createMindChild(parent, o.text || "", o.side);
    DB.beginChange();
    DB.state.doc.nodes.push(node);
    if (parent.mind.collapsed) parent.mind.collapsed = false;
    DB.endChange();
    DB.selectOnly(node.id);
    if (DB.ui) DB.ui.refresh();
    DB.edit.startNode(node.id, { selectAll: true });
    DB.revealNode(node);
    return node;
  };

  DB.addMindSibling = function (node) {
    if (!node || !node.mind) return null;
    const parent = DB.mindParent(node);
    if (!parent) {
      return DB.addMindChild(node, { side: "right" });
    }
    const sibling = DB.model.createMindChild(parent, "", node.mind.side);
    const descendants = DB.mindDescendants(node);
    let insertAt = DB.nodeIndex(node);
    if (descendants.length) {
      for (let i = 0; i < descendants.length; i++) {
        insertAt = Math.max(insertAt, DB.nodeIndex(descendants[i].id));
      }
    }
    DB.beginChange();
    DB.state.doc.nodes.splice(insertAt + 1, 0, sibling);
    DB.endChange();
    DB.selectOnly(sibling.id);
    if (DB.ui) DB.ui.refresh();
    DB.edit.startNode(sibling.id, { selectAll: true });
    DB.revealNode(sibling);
    return sibling;
  };

  DB.toggleCollapse = function (id) {
    const node = DB.getNode(id);
    if (!node || !node.mind) return;
    DB.change(function () {
      node.mind.collapsed = !node.mind.collapsed;
      if (node.mind.collapsed) {
        const hidden = DB.mindDescendants(node).map(function (n) { return n.id; });
        hidden.forEach(function (hid) {
          DB.state.selection.nodes.delete(hid);
        });
      }
    });
    DB.render.all();
    DB.ui.refresh();
  };

  DB.setMindSide = function (node, side) {
    if (!node || !node.mind) return;
    if (node.mind.parentId) return;
    DB.change(function () {
      DB.mindChildren(node).forEach(function (child) {
        child.mind.side = side;
      });
    });
  };

  DB.moveMindBranch = function (node, side) {
    if (!node || !node.mind) return;
    if (!node.mind.parentId) {
      DB.setMindSide(node, side);
      return;
    }
    let branch = node;
    let parent = DB.mindParent(branch);
    while (parent && parent.mind && parent.mind.parentId) {
      branch = parent;
      parent = DB.mindParent(branch);
    }
    DB.change(function () {
      branch.mind.side = side;
      DB.mindDescendants(branch).forEach(function (d) {
        d.mind.side = side;
      });
    });
  };

  DB.setBranchColor = function (node, color) {
    if (!node || !node.mind || !color) return;
    let branch = node;
    let parent = DB.mindParent(branch);
    while (parent && parent.mind && parent.mind.parentId) {
      branch = parent;
      parent = DB.mindParent(branch);
    }
    DB.change(function () {
      branch.mind.color = color;
      DB.mindDescendants(branch).forEach(function (d) {
        d.mind.color = color;
      });
    });
  };

  DB.outdentMind = function (node) {
    if (!node || !node.mind || !node.mind.parentId) return false;
    const parent = DB.mindParent(node);
    if (!parent) return false;
    const grand = DB.mindParent(parent);
    if (!grand) return false;
    const ok = DB.reparentMind(node, grand);
    if (ok) {
      DB.render.all();
      DB.ui.refresh();
    }
    return ok;
  };

  DB.reparentMind = function (node, target, dropX) {
    if (!node || !target || !node.mind || !target.mind) return false;
    if (node.id === target.id) return false;
    const descendants = DB.mindDescendants(node);
    if (descendants.some(function (d) { return d.id === target.id; })) {
      DB.ui.toast("不能移动到自己的子主题中");
      return false;
    }
    if (node.mind.parentId === target.id) return false;
    DB.beginChange();
    node.mind.parentId = target.id;
    node.mind.treeId = target.mind.treeId;
    const targetRoot = DB.mindRootOf(target);
    node.mind.side = targetRoot && targetRoot.id === target.id
      ? dropX < target.x + target.w / 2
        ? "left"
        : "right"
      : target.mind.side;
    if (DB.mindDepth(target) === 0) {
      const idx = DB.mindChildren(target).length - 1;
      node.mind.color = DB.BRANCH_COLORS[Math.max(0, idx) % DB.BRANCH_COLORS.length];
    } else {
      node.mind.color = target.mind.color || DB.BRANCH_COLORS[0];
    }
    node.mind.collapsed = false;
    if (target.mind.collapsed) target.mind.collapsed = false;
    descendants.forEach(function (d) {
      d.mind.treeId = node.mind.treeId;
      d.mind.side = node.mind.side;
      d.mind.color = node.mind.color;
    });
    DB.endChange();
    return true;
  };

  DB.detachMindBranch = function (node) {
    if (!node || !node.mind) return;
    DB.beginChange();
    const root = DB.mindRootOf(node);
    if (node.mind.parentId) {
      node.mind.parentId = null;
      node.mind.treeId = U.uid("t");
      node.mind.side = "right";
      node.mind.color = DB.colors().mindRootFill;
      node.mind.collapsed = false;
      if (node.kind === "mind") {
        node.fontSize = 15;
        node.fontWeight = 600;
        node.fill = DB.colors().mindRootFill;
        node.textColor = DB.colors().mindRootText;
        node.radius = 12;
      }
      DB.mindDescendants(node).forEach(function (d) {
        d.mind.treeId = node.mind.treeId;
      });
    }
    DB.endChange();
    if (root) DB.render.all();
  };

  /* --------------------------------------------------------------- history */

  DB.cleanNode = function (node) {
    const out = {};
    Object.keys(node).forEach(function (k) {
      if (k[0] !== "_") out[k] = node[k];
    });
    return out;
  };

  DB.snapshot = function () {
    const doc = DB.state.doc;
    return JSON.stringify({
      title: doc.title,
      nodes: doc.nodes.map(DB.cleanNode),
      edges: doc.edges,
    });
  };

  DB.beginChange = function () {
    if (!DB.state.doc) return;
    DB.state._changeDepth++;
    if (!DB.state._pending) DB.state._pending = DB.snapshot();
  };

  DB.endChange = function () {
    if (DB.state._changeDepth === 0) return false;
    DB.state._changeDepth--;
    if (DB.state._changeDepth > 0) return false;
    const pending = DB.state._pending;
    DB.state._pending = null;
    if (!pending) return false;
    const current = DB.snapshot();
    if (pending === current) return false;
    DB.state._undo.push(pending);
    if (DB.state._undo.length > 80) DB.state._undo.shift();
    DB.state._redo.length = 0;
    DB.markDirty();
    DB.render.all();
    DB.ui.refresh();
    DB.saveDebounced();
    return true;
  };

  DB.change = function (fn) {
    DB.beginChange();
    try {
      fn();
    } finally {
      DB.endChange();
    }
  };

  DB.restore = function (snapshot) {
    const data = JSON.parse(snapshot);
    if(!DB.embedded)DB.state.doc.title = data.title;
    DB.state.doc.nodes = data.nodes;
    DB.state.doc.edges = data.edges;
    DB.pruneSelection();
    DB.state.editing = null;
    DB.edit.hide();
    DB.layout.all();
    DB.render.all();
    DB.ui.refresh();
    DB.markDirty();
    DB.saveDebounced();
    if (DB.dom.docTitle) DB.dom.docTitle.value = DB.state.doc.title;
  };

  DB.undo = function () {
    if (!DB.state._undo.length) return false;
    const current = DB.snapshot();
    const prev = DB.state._undo.pop();
    DB.state._redo.push(current);
    DB.restore(prev);
    return true;
  };

  DB.redo = function () {
    if (!DB.state._redo.length) return false;
    const current = DB.snapshot();
    const next = DB.state._redo.pop();
    DB.state._undo.push(current);
    DB.restore(next);
    return true;
  };

  DB.canUndo = function () {
    return DB.state._undo.length > 0;
  };

  DB.canRedo = function () {
    return DB.state._redo.length > 0;
  };

  /* ------------------------------------------------------------- mutations */

  DB.addNode = function (node, opts) {
    const o = opts || {};
    DB.beginChange();
    DB.state.doc.nodes.push(node);
    DB.endChange();
    if (o.select !== false) DB.selectOnly(node.id);
    DB.render.all();
    DB.ui.refresh();
    if (o.edit) DB.edit.startNode(node.id, { selectAll: true });
    return node;
  };

  DB.addEdge = function (edge, opts) {
    const o = opts || {};
    DB.beginChange();
    DB.state.doc.edges.push(edge);
    DB.endChange();
    if (o.select !== false) DB.selectOnly(null, edge.id);
    DB.render.all();
    DB.ui.refresh();
    return edge;
  };

  DB.deleteSelection = function () {
    const sel = DB.state.selection;
    if (!sel.nodes.size && !sel.edges.size) return false;
    const remove = new Set(sel.nodes);
    DB.state.doc.nodes.forEach(function (n) {
      if (sel.nodes.has(n.id) && n.mind) {
        DB.mindDescendants(n).forEach(function (d) { remove.add(d.id); });
      }
    });
    DB.change(function () {
      DB.state.doc.nodes = DB.state.doc.nodes.filter(function (n) {
        return !remove.has(n.id);
      });
      DB.state.doc.edges = DB.state.doc.edges.filter(function (e) {
        if (sel.edges.has(e.id)) return false;
        const fromGone = e.from && e.from.node && remove.has(e.from.node);
        const toGone = e.to && e.to.node && remove.has(e.to.node);
        return !fromGone && !toGone;
      });
    });
    DB.clearSelection();
    DB.render.all();
    DB.ui.refresh();
    DB.saveDebounced();
    return true;
  };

  DB.removeEdge = function (id) {
    const idx = DB.edgeIndex(id);
    if (idx < 0) return;
    DB.change(function () {
      DB.state.doc.edges.splice(idx, 1);
    });
    DB.state.selection.edges.delete(id);
    DB.render.all();
    DB.ui.refresh();
  };

  DB.setNodeProps = function (id, props, opts) {
    const node = DB.getNode(id);
    if (!node) return;
    const o = opts || {};
    if (o.history === false) {
      Object.assign(node, props);
      return;
    }
    DB.change(function () {
      Object.assign(node, props);
    });
    DB.render.all();
    DB.ui.refresh();
  };

  DB.applyToSelectedNodes = function (props) {
    const nodes = DB.selectionNodes();
    if (!nodes.length) return;
    DB.change(function () {
      nodes.forEach(function (n) {
        Object.assign(n, props);
        if (props.fill !== undefined || props.stroke !== undefined || props.strokeWidth !== undefined) {
          n.shadow = props.shadow !== undefined ? props.shadow : n.shadow;
        }
      });
    });
    DB.render.all();
    DB.ui.refresh();
  };

  DB.applyToSelectedEdges = function (props) {
    const edges = DB.selectionEdges();
    if (!edges.length) return;
    DB.change(function () {
      edges.forEach(function (e) {
        Object.assign(e, props);
      });
    });
    DB.render.all();
    DB.ui.refresh();
  };

  DB.bringToFront = function () {
    if (!DB.state.selection.nodes.size) return;
    DB.change(function () {
      const selected = DB.state.doc.nodes.filter(function (n) {
        return DB.state.selection.nodes.has(n.id);
      });
      DB.state.doc.nodes = DB.state.doc.nodes
        .filter(function (n) { return !DB.state.selection.nodes.has(n.id); })
        .concat(selected);
    });
    DB.render.all();
    DB.ui.refresh();
  };

  DB.sendToBack = function () {
    if (!DB.state.selection.nodes.size) return;
    DB.change(function () {
      const selected = DB.state.doc.nodes.filter(function (n) {
        return DB.state.selection.nodes.has(n.id);
      });
      DB.state.doc.nodes = selected.concat(
        DB.state.doc.nodes.filter(function (n) { return !DB.state.selection.nodes.has(n.id); })
      );
    });
    DB.render.all();
    DB.ui.refresh();
  };

  DB.align = function (mode) {
    const nodes = DB.selectionNodes().filter(function (n) {
      return !(n.mind && n.mind.parentId);
    });
    if (nodes.length < 2) return;
    const bbox = U.bboxOfNodes(nodes);
    DB.change(function () {
      nodes.forEach(function (n) {
        if (mode === "left") n.x = bbox.x;
        if (mode === "right") n.x = bbox.x + bbox.w - n.w;
        if (mode === "centerH") n.x = bbox.x + bbox.w / 2 - n.w / 2;
        if (mode === "top") n.y = bbox.y;
        if (mode === "bottom") n.y = bbox.y + bbox.h - n.h;
        if (mode === "centerV") n.y = bbox.y + bbox.h / 2 - n.h / 2;
      });
    });
    DB.render.all();
    DB.ui.refresh();
  };

  DB.distribute = function (axis) {
    const nodes = DB.selectionNodes().filter(function (n) {
      return !(n.mind && n.mind.parentId);
    });
    if (nodes.length < 3) return;
    DB.change(function () {
      if (axis === "h") {
        nodes.sort(function (a, b) { return a.x - b.x; });
        const first = nodes[0];
        const last = nodes[nodes.length - 1];
        const span = last.x - first.x;
        const totalW = nodes.reduce(function (sum, n) { return sum + n.w; }, 0);
        const gap = (span - totalW) / (nodes.length - 1);
        let cursor = first.x;
        nodes.forEach(function (n) {
          n.x = cursor;
          cursor += n.w + gap;
        });
      } else {
        nodes.sort(function (a, b) { return a.y - b.y; });
        const first = nodes[0];
        const last = nodes[nodes.length - 1];
        const span = last.y - first.y;
        const totalH = nodes.reduce(function (sum, n) { return sum + n.h; }, 0);
        const gap = (span - totalH) / (nodes.length - 1);
        let cursor = first.y;
        nodes.forEach(function (n) {
          n.y = cursor;
          cursor += n.h + gap;
        });
      }
    });
    DB.render.all();
    DB.ui.refresh();
  };

  DB.nudge = function (dx, dy) {
    const nodes = DB.selectionNodes();
    const edges = DB.selectionEdges();
    if (!nodes.length && !edges.length) return;
    DB.beginChange();
    nodes.forEach(function (n) {
      if (n.mind && n.mind.parentId) return;
      n.x += dx;
      n.y += dy;
    });
    DB.endChange();
    DB.render.all();
    DB.ui.refresh();
  };

  DB.reverseEdge = function (edge) {
    if (!edge) return;
    DB.change(function () {
      const from = edge.from;
      edge.from = edge.to;
      edge.to = from;
    });
    DB.render.all();
    DB.ui.refresh();
  };

  /* -------------------------------------------------------------- clipboard */

  DB.copySelection = function () {
    const selected = DB.selectionNodes();
    if (!selected.length) return false;
    const ids = new Set(selected.map(function (n) { return n.id; }));
    selected.forEach(function (n) {
      if (n.mind) {
        DB.mindDescendants(n).forEach(function (d) { ids.add(d.id); });
      }
    });
    const nodes = DB.state.doc.nodes
      .filter(function (n) { return ids.has(n.id); })
      .map(function (n) { return U.clone(DB.cleanNode(n)); });
    const edges = DB.state.doc.edges
      .filter(function (e) {
        return ids.has(e.from.node) && ids.has(e.to.node) && !(e.from.node === e.to.node && !ids.has(e.from.node));
      })
      .map(function (e) { return U.clone(e); });
    DB.state.clipboard = { nodes: nodes, edges: edges };
    DB.state._pasteCount = 0;
    return true;
  };

  DB.paste = function () {
    const clip = DB.state.clipboard;
    if (!clip || !clip.nodes.length) return false;
    DB.state._pasteCount++;
    const offset = 28 + (DB.state._pasteCount - 1) * 14;
    const idMap = new Map();
    const nodes = clip.nodes.map(function (src) {
      const n = U.clone(src);
      n.id = U.uid("n");
      idMap.set(src.id, n.id);
      n.x += offset;
      n.y += offset;
      return n;
    });
    const nodeById = new Map();
    nodes.forEach(function (n) { nodeById.set(n.id, n); });

    nodes.forEach(function (n) {
      if (!n.mind) return;
      if (n.mind.parentId && idMap.has(n.mind.parentId)) {
        n.mind.parentId = idMap.get(n.mind.parentId);
      } else {
        n.mind.parentId = null;
      }
    });

    // A pasted chunk may contain one or more detached roots. Give every
    // pasted tree a fresh treeId, otherwise the copy and the original would
    // share collapse / layout / descendant state.
    const pastedKids = new Map();
    nodes.forEach(function (n) {
      if (!n.mind || !n.mind.parentId) return;
      if (!pastedKids.has(n.mind.parentId)) pastedKids.set(n.mind.parentId, []);
      pastedKids.get(n.mind.parentId).push(n);
    });
    nodes.forEach(function (root) {
      if (!root.mind || root.mind.parentId) return;
      const treeId = U.uid("t");
      root.mind.treeId = treeId;
      root.mind.collapsed = false;
      const stack = [root];
      while (stack.length) {
        const cur = stack.pop();
        cur.mind.treeId = treeId;
        (pastedKids.get(cur.id) || []).forEach(function (child) {
          child.mind.treeId = treeId;
          stack.push(child);
        });
      }
    });

    const edges = clip.edges
      .filter(function (e) { return idMap.has(e.from.node) && idMap.has(e.to.node); })
      .map(function (src) {
        const e = U.clone(src);
        e.id = U.uid("e");
        e.from.node = idMap.get(e.from.node);
        e.to.node = idMap.get(e.to.node);
        return e;
      });

    DB.beginChange();
    nodes.forEach(function (n) { DB.state.doc.nodes.push(n); });
    edges.forEach(function (e) { DB.state.doc.edges.push(e); });
    DB.endChange();
    DB.clearSelection();
    nodes.forEach(function (n) { DB.state.selection.nodes.add(n.id); });
    DB.render.all();
    DB.ui.refresh();
    DB.saveDebounced();
    return true;
  };

  DB.duplicateSelection = function () {
    if (!DB.copySelection()) return false;
    const ok = DB.paste();
    return ok;
  };

  /* -------------------------------------------------------------- viewport */

  DB.fitView = function (padding) {
    const nodes = DB.state.doc.nodes;
    const stage = DB.dom.stage;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    if (!nodes.length) {
      DB.state.view.x = rect.width / 2;
      DB.state.view.y = rect.height / 2;
      DB.state.view.scale = 1;
      DB.render.applyView();
      DB.render.overlay();
      return;
    }
    const bbox = U.bboxOfNodes(nodes);
    const pad = padding == null ? 100 : padding;
    const availW = Math.max(120, rect.width - pad * 2);
    const availH = Math.max(120, rect.height - pad * 2);
    let scale = Math.min(availW / Math.max(bbox.w, 40), availH / Math.max(bbox.h, 40));
    scale = U.clamp(scale, 0.12, 1.25);
    DB.state.view.scale = scale;
    DB.state.view.x = rect.width / 2 - (bbox.x + bbox.w / 2) * scale;
    DB.state.view.y = rect.height / 2 - (bbox.y + bbox.h / 2) * scale;
    DB.render.applyView();
    DB.render.overlay();
    DB.render.minimap();
  };

  DB.zoomTo = function (scale, center) {
    const stage = DB.dom.stage;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    const cx = center ? center.x : rect.width / 2;
    const cy = center ? center.y : rect.height / 2;
    const view = DB.state.view;
    const next = U.clamp(scale, 0.1, 4);
    const wx = (cx - view.x) / view.scale;
    const wy = (cy - view.y) / view.scale;
    view.scale = next;
    view.x = cx - wx * next;
    view.y = cy - wy * next;
    DB.render.applyView();
    DB.render.overlay();
    DB.render.minimap();
  };

  DB.zoomAt = function (factor, point) {
    DB.zoomTo(DB.state.view.scale * factor, point);
  };

  DB.resetZoom = function () {
    DB.zoomTo(1);
  };

  DB.fitSelection = function () {
    const nodes = DB.selectionNodes();
    if (!nodes.length) {
      DB.fitView();
      return;
    }
    const bbox = U.bboxOfNodes(nodes);
    const stage = DB.dom.stage;
    const rect = stage.getBoundingClientRect();
    const pad = 120;
    let scale = Math.min(
      (rect.width - pad * 2) / Math.max(bbox.w, 40),
      (rect.height - pad * 2) / Math.max(bbox.h, 40),
      1.6
    );
    scale = U.clamp(scale, 0.15, 1.6);
    DB.state.view.scale = scale;
    DB.state.view.x = rect.width / 2 - (bbox.x + bbox.w / 2) * scale;
    DB.state.view.y = rect.height / 2 - (bbox.y + bbox.h / 2) * scale;
    DB.render.applyView();
    DB.render.overlay();
    DB.render.minimap();
  };

  DB.revealNode = function (node, opts) {
    if (!node || !DB.dom || !DB.dom.stage) return;
    const o = opts || {};
    const view = DB.state.view;
    const stage = DB.dom.stage;
    const rect = stage.getBoundingClientRect();
    const pad = o.pad == null ? 56 : o.pad;
    const panel = DB.dom.rightPanel;
    const rightPad = panel && !panel.hidden ? 320 : pad;
    let x = view.x;
    let y = view.y;
    const left = node.x * view.scale + x;
    const top = node.y * view.scale + y;
    const right = (node.x + node.w) * view.scale + x;
    const bottom = (node.y + node.h) * view.scale + y;
    if (left < pad) x += pad - left;
    if (right > rect.width - rightPad) x -= right - (rect.width - rightPad);
    if (top < pad) y += pad - top;
    if (bottom > rect.height - pad) y -= bottom - (rect.height - pad);
    if (x === view.x && y === view.y) return;
    view.x = Math.round(x);
    view.y = Math.round(y);
    DB.render.applyView();
    DB.render.overlay();
    DB.render.minimap();
    if (DB.edit && DB.edit.reposition) DB.edit.reposition();
  };

  DB.remapTheme = function (prev, next) {
    if (!DB.state.doc || !prev || !next || prev.dark === next.dark) return;
    DB.state.doc.nodes.forEach(function (n) {
      if (n.kind === "text") {
        if (n.textColor === prev.text) n.textColor = next.text;
        return;
      }
      if (n.kind === "shape") {
        if (n.fill === prev.fill) n.fill = next.fill;
        if (n.stroke === prev.stroke) n.stroke = next.stroke;
        if (n.textColor === prev.text) n.textColor = next.text;
        return;
      }
      if (n.kind !== "mind" || !n.mind) return;
      const root = n.mind.parentId == null;
      if (root) {
        if (n.fill === prev.mindRootFill) n.fill = next.mindRootFill;
        if (n.textColor === prev.mindRootText) n.textColor = next.mindRootText;
      } else {
        if (n.fill === prev.mindChild) n.fill = next.mindChild;
        if (n.stroke === prev.mindChildStroke) n.stroke = next.mindChildStroke;
        if (n.textColor === prev.text) n.textColor = next.text;
      }
    });
    DB.state.doc.edges.forEach(function (e) {
      if (e.color === prev.edge) e.color = next.edge;
    });
  };

  /* ------------------------------------------------------------ persistence */

  DB.markDirty = function () {
    DB.state.dirty = true;
    if (DB.dom && DB.dom.saveState) {
      DB.dom.saveState.classList.add("is-dirty");
      DB.dom.saveState.lastChild.nodeValue = "未保存";
    }
  };

  // 每个泳道、步骤和连线都使用旧版同一套可编辑图元。
  DB.businessTemplate = function(kind,theme) {
    const lane=kind==='lane';
    const d=DB.newDoc(lane?'运单履约泳道图':'运输管理产品架构');
    d.settings.theme=theme;
    const colors=[['#edf4ff','#93b7fc','#244d9e'],['#f2edff','#c2a4f9','#5b369a'],['#e3f8f4','#6bcbb2','#116256']];
    function box(text,x,y,w,h,c,solid=false, shape='roundRect'){
      const [bg,stroke,ink]=colors[c];
      const n=DB.model.createNode({text,x,y,w,h,shape,fill:solid?ink:bg,textColor:solid?'#ffffff':ink,stroke:solid?ink:stroke,fontWeight:solid?650:500,shadow:false,radius:10});
      d.nodes.push(n);return n;
    }
    const connect=(a,b,from='b',to='t',label='')=>d.edges.push(DB.model.createEdge(a,b,{fromAnchor:from,toAnchor:to,label,color:'#8396b0'}));
    if(lane) {
      ['货主','调度','司机'].forEach((n,i)=>{
        const band=box('',0,158*i,970,150,i,false,'rect');
        band.opacity=.34;
        box(n,16,158*i+48,84,54,i,true);
      });
      const order=box('提交订单',139,47,140,56,0);
      const assign=box('创建运单',139,205,140,56,1);
      const send=box('指派司机',354,205,140,56,1);
      const take=box('确认接单',354,363,140,56,2);
      const run=box('装货发运',566,363,140,56,2);
      const finish=box('送达并回单',782,363,150,56,2);
      const check=box('核对回单',782,205,150,56,1);
      const close=box('确认签收',782,47,150,56,0,true);
      connect(order,assign);connect(assign,send,'r','l');connect(send,take);
      connect(take,run,'r','l');connect(run,finish,'r','l');
      connect(finish,check,'t','b');connect(check,close,'t','b');
    } else {
      const root=box('运输管理系统',232,0,202,60,0,true);
      [['订单管理','创建订单','批量导入','订单分配'],['运单管理','智能抓单','实际承运','在途跟踪'],['数据报表','运单统计','时效分析','异常明细']].forEach(([head,...rows],i)=>{
        const x=245*i;
        const title=box(head,x,128,176,54,i,true);
        connect(root,title);
        let prev=title;
        rows.forEach((t,j)=>{const next=box(t,x,229+j*88,176,48,i);connect(prev,next);d.edges.at(-1).endArrow='none';prev=next;});
      });
    }
    return d;
  };

  DB.saveNow = function () {
    if (!DB.state.doc) return;
    try {
      const payload = {
        app: "dsh-board",
        version: DB.VERSION,
        title: DB.state.doc.title,
        nodes: DB.state.doc.nodes.map(DB.cleanNode),
        edges: DB.state.doc.edges,
        settings: DB.state.doc.settings,
        view: DB.state.view,
        savedAt: Date.now(),
      };
      if (!DB.embedded) localStorage.setItem(DB.STORAGE_KEY, JSON.stringify(payload));
      DB.state.dirty = false;
      if (DB.dom && DB.dom.saveState) {
        DB.dom.saveState.classList.remove("is-dirty");
        DB.dom.saveState.lastChild.nodeValue = "已保存";
      }
    } catch (err) {
      if (DB.ui && DB.ui.toast) DB.ui.toast("本地保存失败（存储空间不足）");
      console.warn(err);
    }
  };

  DB.saveDebounced = U.debounce(function () {
    DB.saveNow();
  }, 650);

  DB.loadSaved = function () {
    try {
      const raw = localStorage.getItem(DB.STORAGE_KEY);
      if (!raw) return false;
      const data = JSON.parse(raw);
      if (!data || !Array.isArray(data.nodes) || !Array.isArray(data.edges)) return false;
      const doc = DB.newDoc(data.title || "未命名画板");
      doc.nodes = data.nodes;
      doc.edges = data.edges;
      doc.settings = Object.assign(doc.settings, data.settings || {});
      DB.state.doc = doc;
      if (data.view && typeof data.view.scale === "number" && data.view.scale > 0) {
        DB.state.view = {
          x: data.view.x || 0,
          y: data.view.y || 0,
          scale: U.clamp(data.view.scale, 0.1, 4),
        };
      }
      return true;
    } catch (err) {
      console.warn("load failed", err);
      return false;
    }
  };

  DB.loadDoc = function (doc, view) {
    DB.state.doc = doc;
    if (view) DB.state.view = view;
    DB.state._undo.length = 0;
    DB.state._redo.length = 0;
    DB.state.selection.nodes.clear();
    DB.state.selection.edges.clear();
    DB.state.editing = null;
    DB.layout.all();
    DB.render.all();
    DB.ui.refresh();
    DB.saveDebounced();
  };

  DB.exportData = function () {
    return {
      app: "dsh-board",
      version: DB.VERSION,
      title: DB.state.doc.title,
      nodes: DB.state.doc.nodes.map(DB.cleanNode),
      edges: DB.state.doc.edges,
      settings: DB.state.doc.settings,
      view: DB.state.view,
    };
  };

  DB.importData = function (data) {
    if (!data || !Array.isArray(data.nodes) || !Array.isArray(data.edges)) {
      throw new Error("invalid board file");
    }
    const doc = DB.newDoc(data.title || "导入的画板");
    doc.nodes = data.nodes.filter(function (n) {
      return n && n.id && typeof n.x === "number" && typeof n.y === "number";
    });
    const ids = new Set(doc.nodes.map(function (n) { return n.id; }));
    doc.edges = data.edges.filter(function (e) {
      return e && e.from && e.to && ids.has(e.from.node) && ids.has(e.to.node);
    });
    doc.settings = Object.assign(doc.settings, data.settings || {});
    if (data.view && data.view.scale) doc._view = data.view;
    const v=data.view||{};
    const num=val=>Number.isFinite(val)?val:0;
    DB.loadDoc(doc, DB.studio?{x:num(v.x),y:num(v.y),scale:U.clamp(num(v.scale)||num(v.zoom)||1,0.1,4)}:(data.view||null));
    DB.saveNow();
  };
})();
