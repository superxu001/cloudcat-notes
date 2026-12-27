/* global window, document */
(function () {
  "use strict";

  const DB = window.DB;
  const U = DB.util;

  const I = (DB.interactions = {});
  // 单选快捷操作。保留右侧完整属性编辑器，多选时仍直接显示对齐面板。
  DB.addStep = function (from,down) {
    const n=DB.model.createNode({shape:'roundRect',text:'下一步',w:148,h:60});
    n.x=down?from.x+(from.w-n.w)/2:from.x+from.w+78;
    n.y=down?from.y+from.h+76:from.y+(from.h-n.h)/2;
    const others=DB.state.doc.nodes.filter(m=>!m._hidden&&m.w<750);
    for(let i=0;i<others.length&&others.some(m=>m.x<n.x+n.w+12&&m.y<n.y+n.h+12&&m.x+m.w+12>n.x&&m.y+m.h+12>n.y);i++){
      if(down)n.x+=n.w+42;else n.y+=n.h+42;
    }
    DB.change(()=>{
      DB.state.doc.nodes.push(n);
      DB.state.doc.edges.push(DB.model.createEdge(from,n,{fromAnchor:down?'b':'r',toAnchor:down?'t':'l'}));
      DB.selectOnly(n.id);
    });
    DB.revealNode(n,{pad:84});
    DB.edit.startNode(n.id,{selectAll:true});
  };
  let quick;
  DB.quickActions = function() {
    if(!DB.studio)return;
    const nodes=DB.selectionNodes(),s=DB.state;
    if(!quick){
      quick=document.createElement('div');
      quick.className='quick-node';
      quick.setAttribute('role','toolbar');
      quick.innerHTML='<button data-q="right" title="向右新增并连线">→ 加一步</button><button data-q="down" title="向下新增并连线">↓</button><button data-q="edit">编辑</button><button data-q="copy">复制</button><button data-q="panel">样式</button>';
      DB.dom.stage.parentNode.appendChild(quick);
      quick.addEventListener('pointerdown',e=>e.stopPropagation());
      quick.onclick=e=>{
        const k=e.target.dataset.q, n=DB.selectionNodes()[0];
        if(!n||!k)return;
        if(k==='panel'){s.panelFor=s.panelFor===n.id?null:n.id;DB.ui.refresh();if(s.panelFor)DB.revealNode(n,{pad:80});}
        else if(k==='edit')DB.edit.startNode(n.id,{selectAll:true});
        else if(k==='copy')DB.duplicateSelection();
        else DB.addStep(n,k==='down');
        DB.quickActions();
      };
    }
    const n=nodes[0],v=s.view;
    if(!n || n.id!==s.panelFor) s.panelFor=null;
    quick.hidden=true;
    if(nodes.length!==1||DB.selectionEdges().length||n.kind==='mind'||s.drag||s.editing||n._hidden||s.tool!=='select')return;
    const w=DB.dom.stage.clientWidth,h=DB.dom.stage.clientHeight;
    const x=(n.x+n.w/2)*v.scale+v.x,y=n.y*v.scale+v.y, end=y+n.h*v.scale;
    if(x<0||x>w||y>h||end<0)return;
    quick.hidden=false;
    quick.lastChild.textContent=s.panelFor===n.id?'收起':'样式';
    quick.firstChild.hidden=quick.children[1].hidden=n.kind!=='shape';
    const pad=s.panelFor===n.id?318:8;
    quick.style.left=Math.max(6,Math.min(w-quick.offsetWidth-pad,x-quick.offsetWidth/2))+'px';
    quick.style.top=Math.max(6,Math.min(h-48,y>132?y-57:end+18))+'px';
  };

  let spaceDown = false;
  let lastClient = { x: 0, y: 0 };
  let hoverRaf = null;

  function stageEl() {
    return DB.dom && DB.dom.stage;
  }

  function workspaceEl() {
    return DB.dom && DB.dom.workspace;
  }

  function view() {
    return DB.state.view;
  }

  function toWorld(clientX, clientY) {
    const stage = stageEl();
    const r = stage.getBoundingClientRect();
    return {
      x: (clientX - r.left - view().x) / view().scale,
      y: (clientY - r.top - view().y) / view().scale
    };
  }

  function toStage(clientX, clientY) {
    const stage = stageEl();
    const r = stage.getBoundingClientRect();
    return { x: clientX - r.left, y: clientY - r.top };
  }

  function pointInRect(p, x, y, w, h, tol) {
    const t = tol || 0;
    return p.x >= x - t && p.x <= x + w + t && p.y >= y - t && p.y <= y + h + t;
  }

  function nodeAt(p, exclude) {
    const nodes = DB.state.doc.nodes;
    for (let i = nodes.length - 1; i >= 0; i--) {
      const n = nodes[i];
      if (n._hidden) continue;
      if (exclude && exclude.has(n.id)) continue;
      if (pointInRect(p, n.x, n.y, n.w, n.h, 1)) return n;
    }
    return null;
  }

  function distToSegment(p, a, b) {
    const vx = b.x - a.x;
    const vy = b.y - a.y;
    const wx = p.x - a.x;
    const wy = p.y - a.y;
    const len2 = vx * vx + vy * vy;
    let t = len2 ? (wx * vx + wy * vy) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    const dx = p.x - (a.x + vx * t);
    const dy = p.y - (a.y + vy * t);
    return Math.hypot(dx, dy);
  }

  function sampleCurve(route) {
    const p = route.points;
    if (p.length < 4) return p;
    const [a, c1, c2, b] = p;
    const out = [];
    for (let i = 0; i <= 20; i++) {
      const t = i / 20;
      const mt = 1 - t;
      out.push({
        x: mt * mt * mt * a.x + 3 * mt * mt * t * c1.x + 3 * mt * t * t * c2.x + t * t * t * b.x,
        y: mt * mt * mt * a.y + 3 * mt * mt * t * c1.y + 3 * mt * t * t * c2.y + t * t * t * b.y
      });
    }
    return out;
  }

  function edgeAt(p) {
    const tol = Math.max(6, 10 / view().scale);
    const edges = DB.state.doc.edges;
    for (let i = edges.length - 1; i >= 0; i--) {
      const e = edges[i];
      const from = DB.getNode(e.from.node);
      const to = DB.getNode(e.to.node);
      if (!from || !to || from._hidden || to._hidden) continue;
      const route = DB.router.routeEdge(e);
      if (!route) continue;
      const pts = route.curved ? sampleCurve(route) : route.points;
      for (let j = 0; j < pts.length - 1; j++) {
        if (distToSegment(p, pts[j], pts[j + 1]) <= tol) return e;
      }
    }
    return null;
  }

  function nearestAnchor(node, p) {
    const anchors = {
      t: { x: node.x + node.w / 2, y: node.y },
      r: { x: node.x + node.w, y: node.y + node.h / 2 },
      b: { x: node.x + node.w / 2, y: node.y + node.h },
      l: { x: node.x, y: node.y + node.h / 2 }
    };
    let best = "r";
    let bestD = Infinity;
    Object.keys(anchors).forEach(function (k) {
      const a = anchors[k];
      const d = Math.hypot(a.x - p.x, a.y - p.y);
      if (d < bestD) {
        bestD = d;
        best = k;
      }
    });
    return best;
  }

  function refreshOverlay() {
    if (DB.render && DB.render.overlay) DB.render.overlay();
  }

  function refreshUI() {
    if (DB.ui && DB.ui.refresh) DB.ui.refresh();
  }

  function setCursorForTool() {
    const stage = stageEl();
    if (!stage) return;
    const tool = DB.state.tool;
    stage.classList.toggle("is-hand", tool === "hand");
    stage.classList.toggle(
      "is-drawing",
      tool === "shape" || tool === "note" || tool === "text" || tool === "mind" || tool === "connector"
    );
  }

  /* ---------------------------------------------------------------- pointer */

  function onPointerDown(e) {
    if (e.button === 2) return;
    if (e.target && (e.target.id === "textEditor" || e.target.closest && e.target.closest("#textEditor"))) return;
    if (e.target && e.target.closest && e.target.closest("#emptyState")) return;
    if (DB.state.editing) DB.edit.finish(true);
    if (DB.ui && DB.ui.closeTransient) DB.ui.closeTransient();

    const p = toWorld(e.clientX, e.clientY);
    const target = e.target;
    const stage = stageEl();
    stage.setPointerCapture(e.pointerId);
    lastClient = { x: e.clientX, y: e.clientY };

    const collapseEl = target.closest ? target.closest("[data-collapse]") : null;
    if (collapseEl) {
      e.preventDefault();
      DB.toggleCollapse(collapseEl.getAttribute("data-collapse"));
      return;
    }
    const anchorEl = target.closest ? target.closest("[data-anchor]") : null;
    if (anchorEl && DB.state.tool !== "hand") {
      e.preventDefault();
      const node = DB.getNode(anchorEl.getAttribute("data-anchor-node"));
      if (node) startConnect(node, anchorEl.getAttribute("data-anchor"), p);
      return;
    }
    const handleEl = target.closest ? target.closest("[data-handle]") : null;
    if (handleEl) {
      e.preventDefault();
      const node = DB.getNode(handleEl.getAttribute("data-handle-node")) ||
        (DB.selectionNodes().length === 1 ? DB.selectionNodes()[0] : null);
      if (node) startResize(node, handleEl.getAttribute("data-handle"), p);
      return;
    }
    const epEl = target.closest ? target.closest("[data-edge-endpoint]") : null;
    if (epEl) {
      e.preventDefault();
      startEdgeEndpoint(epEl.getAttribute("data-edge-id"), epEl.getAttribute("data-edge-endpoint"));
      return;
    }

    if (e.button === 1 || spaceDown || DB.state.tool === "hand") {
      e.preventDefault();
      startPan(e);
      return;
    }

    if (DB.state.tool === "shape" || DB.state.tool === "note" || DB.state.tool === "text" || DB.state.tool === "mind") {
      e.preventDefault();
      startCreate(p);
      return;
    }

    if (DB.state.tool === "connector") {
      const node = nodeAt(p);
      if (node) {
        e.preventDefault();
        startConnect(node, nearestAnchor(node, p), p);
      }
      return;
    }

    const node = nodeAt(p);
    if (node) {
      e.preventDefault();
      const additive = e.shiftKey || e.metaKey;
      if (additive) {
        DB.toggleNodeSelection(node.id);
        if (!DB.state.selection.nodes.has(node.id)) {
          refreshOverlay();
          refreshUI();
          return;
        }
      } else if (!DB.state.selection.nodes.has(node.id)) {
        DB.selectOnly(node.id);
      }
      if (node.mind && node.mind.parentId) {
        DB.state.drag = {
          mode: "mind",
          nodeId: node.id,
          startWorld: p,
          moved: false,
          mindTargetId: null,
          additive: additive
        };
      } else {
        startMove(p, node);
      }
      refreshOverlay();
      refreshUI();
      return;
    }

    const edge = edgeAt(p);
    if (edge) {
      e.preventDefault();
      if (e.shiftKey || e.metaKey) {
        if (DB.state.selection.edges.has(edge.id)) DB.state.selection.edges.delete(edge.id);
        else {
          DB.state.selection.edges.add(edge.id);
          DB.state.selection.nodes.clear();
        }
      } else {
        DB.selectOnly(null, edge.id);
      }
      refreshOverlay();
      refreshUI();
      return;
    }

    e.preventDefault();
    if (DB.state.tool === "select") {
      startMarquee(p, e.shiftKey || e.metaKey);
    }
  }

  function onPointerMove(e) {
    lastClient = { x: e.clientX, y: e.clientY };
    const drag = DB.state.drag;
    if (!drag) {
      if (e.buttons === 0 && !DB.state.editing) scheduleHover(e);
      return;
    }
    const p = toWorld(e.clientX, e.clientY);
    if (drag.mode === "pan") {
      const v = view();
      v.x = drag.startViewX + (e.clientX - drag.startClientX);
      v.y = drag.startViewY + (e.clientY - drag.startClientY);
      DB.render.applyView();
      refreshOverlay();
      DB.render.minimap();
      if (DB.edit && DB.edit.reposition) DB.edit.reposition();
      return;
    }
    if (drag.mode === "marquee") {
      updateMarquee(p);
      return;
    }
    if (drag.mode === "move") {
      moveSelection(p, drag, e.shiftKey);
      return;
    }
    if (drag.mode === "mind") {
      updateMindDrag(p, drag);
      return;
    }
    if (drag.mode === "resize") {
      resizeNode(p, drag, e.shiftKey);
      return;
    }
    if (drag.mode === "connect") {
      updateConnect(p, drag);
      return;
    }
    if (drag.mode === "edge-endpoint") {
      updateEdgeEndpoint(p, drag);
      return;
    }
    if (drag.mode === "create") {
      updateCreate(p, drag);
      return;
    }
  }

  function onPointerUp(e) {
    const drag = DB.state.drag;
    if (!drag) return;
    const p = toWorld(e.clientX, e.clientY);
    DB.state.drag = null;
    if (drag.mode === "pan") {
      stageEl().classList.remove("is-panning");
      return;
    }
    if (drag.mode === "marquee") {
      DB.state.marquee = null;
      refreshOverlay();
      refreshUI();
      return;
    }
    if (drag.mode === "move") {
      if (drag.started) DB.endChange();
      if (!drag.moved) {
        if (!drag.additive && DB.state.selection.nodes.size > 1) {
          DB.selectOnly(drag.nodeId);
        }
        refreshOverlay();
        refreshUI();
      }
      DB.state.guides = [];
      DB.render.overlay();
      refreshUI();
      return;
    }
    if (drag.mode === "mind") {
      finishMindDrag(drag, p);
      return;
    }
    if (drag.mode === "resize") {
      DB.endChange();
      DB.state.guides = [];
      stateRefresh();
      return;
    }
    if (drag.mode === "connect") {
      DB.state.temp = null;
      const target = nodeAt(p, new Set([drag.nodeId]));
      if (target && target.id !== drag.nodeId) {
        const toAnchor = (drag.anchor && drag.anchor !== "auto" && DB.router.opposite) ? DB.router.opposite(drag.anchor) : nearestAnchor(target, p);
        const edge = DB.model.createEdge(DB.getNode(drag.nodeId), target, {
          fromAnchor: drag.anchor,
          toAnchor: toAnchor,
          type: DB.state.edgeType || "ortho",
          color: DB.colors().edge
        });
        DB.addEdge(edge);
      } else {
        refreshOverlay();
      }
      if (DB.ui && DB.ui.setTool) DB.ui.setTool("select");
      return;
    }
    if (drag.mode === "edge-endpoint") {
      if (drag.changed) DB.endChange();
      else DB.endChange();
      stateRefresh();
      return;
    }
    if (drag.mode === "create") {
      const node = DB.getNode(drag.nodeId);
      if (node) {
        if (!drag.moved) {
          node.x = p.x - node.w / 2;
          node.y = p.y - node.h / 2;
          if (DB.state.tool === "text" || DB.state.tool === "note") {
            node.x = p.x;
            node.y = p.y;
          }
        }
        DB.layout.all();
      }
      DB.endChange();
      DB.selectOnly(drag.nodeId);
      DB.state.drag = null;
      DB.state.temp = null;
      if (DB.ui && DB.ui.setTool) DB.ui.setTool("select");
      if (DB.state.tool === "select" && node && (node.kind === "text" || node.kind === "note" || node.kind === "mind" || !drag.moved)) {
        DB.edit.startNode(node.id, { selectAll: true });
      }
      stateRefresh();
      return;
    }
  }

  function stateRefresh() {
    DB.render.all();
    refreshUI();
  }

  /* ------------------------------------------------------------------ move */

  function startMove(p, node) {
    const selected = DB.selectionNodes().filter(function (n) {
      return !(n.mind && n.mind.parentId);
    });
    const base = selected.length ? selected : [node];
    const origins = base.map(function (n) {
      return { node: n, x: n.x, y: n.y };
    });
    DB.state.drag = {
      mode: "move",
      nodeId: node.id,
      startWorld: p,
      origins: origins,
      bbox: U.bboxOfNodes(base),
      moved: false,
      started: false,
      additive: DB.state.selection.nodes.size > 1
    };
  }

  function nodeXLines(n) { return [n.x, n.x + n.w / 2, n.x + n.w]; }
  function nodeYLines(n) { return [n.y, n.y + n.h / 2, n.y + n.h]; }
  function addGuide(map, axis, value, a, b) {
    const key = axis + ":" + Math.round(value * 100) / 100;
    const from = Math.min(a, b), to = Math.max(a, b);
    const g = map[key];
    if (g) { g.from = Math.min(g.from, from); g.to = Math.max(g.to, to); }
    else map[key] = { axis: axis, value: value, from: from, to: to };
  }
  /* Feishu-like snapping: collect every aligned edge/center line of dragged objects,
     show a dashed guide for each (e.g. stacked equal-width boxes show both left & right). */
  function snapDelta(dx, dy, origins) {
    const settings = DB.state.doc.settings || {};
    const scale = view().scale;
    const originIds = new Set(origins.map(function (o) { return o.node.id; }));
    // 必须使用拖动开始时的原始坐标（o.x/o.y）计算包围盒，
    // 不能读取已被上一次 pointermove 改写过的 node.x/node.y，否则每次移动都会把累计位移再加一遍，节点越拖越偏。
    const bbox = U.bboxOfNodes(origins.map(function (o) { return { x: o.x, y: o.y, w: o.node.w, h: o.node.h }; }));
    let nx = bbox.x + dx;
    let ny = bbox.y + dy;
    const tol = 5 / scale;
    const eps = 0.8 / scale;
    let bestX = null, bestY = null;
    const targets = [];
    DB.state.doc.nodes.forEach(function (n) {
      if (n._hidden || originIds.has(n.id) || n.x == null) return;
      targets.push(n);
      nodeXLines(n).forEach(function (line) {
        [nx, nx + bbox.w / 2, nx + bbox.w].forEach(function (cand) {
          const diff = cand - line;
          if (Math.abs(diff) <= tol && (!bestX || Math.abs(diff) < Math.abs(bestX.diff))) bestX = { diff: diff };
        });
      });
      nodeYLines(n).forEach(function (line) {
        [ny, ny + bbox.h / 2, ny + bbox.h].forEach(function (cand) {
          const diff = cand - line;
          if (Math.abs(diff) <= tol && (!bestY || Math.abs(diff) < Math.abs(bestY.diff))) bestY = { diff: diff };
        });
      });
    });
    const gridMode = settings.snap && settings.grid && settings.grid !== "none";
    if (bestX) nx -= bestX.diff;
    else if (gridMode) nx = Math.round(nx / 10) * 10;
    if (bestY) ny -= bestY.diff;
    else if (gridMode) ny = Math.round(ny / 10) * 10;
    const gmap = {}, cmap = {};
    targets.forEach(function (n) {
      if (bestX) {
        const edges = [nx, nx + bbox.w];
        const centers = [nx + bbox.w / 2];
        nodeXLines(n).forEach(function (line) {
          if (edges.some(function (c) { return Math.abs(c - line) <= eps; })) {
            addGuide(gmap, "x", line, Math.min(bbox.y, n.y), Math.max(bbox.y + bbox.h, n.y + n.h));
          }
          if (centers.some(function (c) { return Math.abs(c - line) <= eps; })) {
            addGuide(cmap, "x", line, Math.min(bbox.y, n.y), Math.max(bbox.y + bbox.h, n.y + n.h));
          }
        });
      }
      if (bestY) {
        const edges = [ny, ny + bbox.h];
        const centers = [ny + bbox.h / 2];
        nodeYLines(n).forEach(function (line) {
          if (edges.some(function (c) { return Math.abs(c - line) <= eps; })) {
            addGuide(gmap, "y", line, Math.min(bbox.x, n.x), Math.max(bbox.x + bbox.w, n.x + n.w));
          }
          if (centers.some(function (c) { return Math.abs(c - line) <= eps; })) {
            addGuide(cmap, "y", line, Math.min(bbox.x, n.x), Math.max(bbox.x + bbox.w, n.x + n.w));
          }
        });
      }
    });
    // 边缘对齐优先；只有没有边缘对齐时才显示中线对齐，避免等宽上下堆叠时多出一条多余中线
    const guides = [];
    ["x", "y"].forEach(function (axis) {
      const hasEdge = Object.keys(gmap).some(function (k) { return gmap[k].axis === axis; });
      Object.keys(gmap).forEach(function (k) { if (gmap[k].axis === axis) guides.push(gmap[k]); });
      if (!hasEdge) Object.keys(cmap).forEach(function (k) { if (cmap[k].axis === axis) guides.push(cmap[k]); });
    });
    return { dx: nx - bbox.x, dy: ny - bbox.y, guides: guides };
  }

  function moveSelection(p, drag, shift) {
    const rawDx = p.x - drag.startWorld.x;
    const rawDy = p.y - drag.startWorld.y;
    if (!drag.started && Math.hypot(rawDx, rawDy) * view().scale < 3) return;
    if (!drag.started) {
      DB.beginChange();
      drag.started = true;
    }
    drag.moved = true;
    const snap = snapDelta(rawDx, rawDy, drag.origins);
    DB.state.guides = snap.guides;
    drag.origins.forEach(function (o) {
      o.node.x = Math.round(o.x + snap.dx);
      o.node.y = Math.round(o.y + snap.dy);
    });
    stateRefresh();
  }

  function updateMindDrag(p, drag) {
    const dx = p.x - drag.startWorld.x;
    const dy = p.y - drag.startWorld.y;
    if (!drag.moved && Math.hypot(dx, dy) * view().scale < 3) return;
    drag.moved = true;
    const node = DB.getNode(drag.nodeId);
    if (!node) return;
    const exclude = new Set([node.id]);
    DB.mindDescendants(node).forEach(function (d) { exclude.add(d.id); });
    const target = nodeAt(p, exclude);
    drag.mindTargetId = target && target.mind ? target.id : null;
    refreshOverlay();
  }

  function finishMindDrag(drag, p) {
    const node = DB.getNode(drag.nodeId);
    DB.state.drag = null;
    refreshOverlay();
    if (!node) return;
    if (!drag.moved) {
      refreshUI();
      return;
    }
    const target = drag.mindTargetId ? DB.getNode(drag.mindTargetId) : null;
    if (target && target.mind) {
      DB.reparentMind(node, target, p.x);
      DB.render.all();
      refreshUI();
      return;
    }
    const root = DB.mindRootOf(node);
    if (root) {
      const cx = root.x + root.w / 2;
      let branch = node;
      let parent = DB.mindParent(branch);
      while (parent && parent.mind && parent.mind.parentId) {
        branch = parent;
        parent = DB.mindParent(branch);
      }
      if (p.x < cx - root.w / 2 - 10) {
        DB.moveMindBranch(node, "left");
        DB.render.all();
        refreshUI();
      } else if (p.x > cx + root.w / 2 + 10) {
        DB.moveMindBranch(node, "right");
        DB.render.all();
        refreshUI();
      }
    }
    DB.render.overlay();
  }

  /* ---------------------------------------------------------------- resize */

  function startResize(node, handle, p) {
    DB.beginChange();
    DB.state.drag = {
      mode: "resize",
      nodeId: node.id,
      handle: handle,
      startWorld: p,
      origin: { x: node.x, y: node.y, w: node.w, h: node.h },
      moved: false
    };
  }

  function resizeNode(p, drag, keepRatio) {
    const node = DB.getNode(drag.nodeId);
    if (!node) return;
    const dx = p.x - drag.startWorld.x;
    const dy = p.y - drag.startWorld.y;
    if (Math.hypot(dx, dy) * view().scale < 1) return;
    const o = drag.origin;
    const minW = node.shape === "diamond" ? 80 : 44;
    const minH = node.shape === "diamond" ? 52 : 32;
    let x = o.x;
    let y = o.y;
    let w = o.w;
    let h = o.h;
    if (drag.handle.indexOf("e") >= 0) w = Math.max(minW, o.w + dx);
    if (drag.handle.indexOf("s") >= 0) h = Math.max(minH, o.h + dy);
    if (drag.handle.indexOf("w") >= 0) {
      w = Math.max(minW, o.w - dx);
      x = o.x + o.w - w;
    }
    if (drag.handle.indexOf("n") >= 0) {
      h = Math.max(minH, o.h - dy);
      y = o.y + o.h - h;
    }
    // Feishu-like resize snapping + guides against other shapes
    const scale = view().scale, tol = 5 / scale, eps = 0.8 / scale;
    const others = DB.state.doc.nodes.filter(function (n) { return !n._hidden && n.id !== node.id && n.x != null; });
    if (drag.handle.indexOf("e") >= 0) {
      let best = null;
      others.forEach(function (n) { nodeXLines(n).forEach(function (line) { const d = line - (x + w); if (Math.abs(d) <= tol && (!best || Math.abs(d) < Math.abs(best.d))) best = { d: d, line: line }; }); });
      if (best && o.w + best.d >= minW) w = best.line - x;
    }
    if (drag.handle.indexOf("w") >= 0) {
      let best = null;
      others.forEach(function (n) { nodeXLines(n).forEach(function (line) { const d = line - x; if (Math.abs(d) <= tol && (!best || Math.abs(d) < Math.abs(best.d))) best = { d: d, line: line }; }); });
      if (best && (x + w) - best.line >= minW) { w = (x + w) - best.line; x = best.line; }
    }
    if (drag.handle.indexOf("s") >= 0) {
      let best = null;
      others.forEach(function (n) { nodeYLines(n).forEach(function (line) { const d = line - (y + h); if (Math.abs(d) <= tol && (!best || Math.abs(d) < Math.abs(best.d))) best = { d: d, line: line }; }); });
      if (best && o.h + best.d >= minH) h = best.line - y;
    }
    if (drag.handle.indexOf("n") >= 0) {
      let best = null;
      others.forEach(function (n) { nodeYLines(n).forEach(function (line) { const d = line - y; if (Math.abs(d) <= tol && (!best || Math.abs(d) < Math.abs(best.d))) best = { d: d, line: line }; }); });
      if (best && (y + h) - best.line >= minH) { h = (y + h) - best.line; y = best.line; }
    }
    node.x = Math.round(x);
    node.y = Math.round(y);
    node.w = Math.round(w);
    node.h = Math.round(h);
    DB.layout.fitNode(node);
    const gmap = {};
    const sideCands = [];
    if (drag.handle.indexOf("e") >= 0) sideCands.push(["x", node.x + node.w, true]);
    if (drag.handle.indexOf("w") >= 0) sideCands.push(["x", node.x, true]);
    if (drag.handle.indexOf("s") >= 0) sideCands.push(["y", node.y + node.h, true]);
    if (drag.handle.indexOf("n") >= 0) sideCands.push(["y", node.y, true]);
    others.forEach(function (n) {
      sideCands.forEach(function (sc) {
        const lines = sc[0] === "x" ? nodeXLines(n) : nodeYLines(n);
        lines.forEach(function (line) {
          if (Math.abs(sc[1] - line) <= eps) {
            if (sc[0] === "x") addGuide(gmap, "x", line, Math.min(node.y, n.y), Math.max(node.y + node.h, n.y + n.h));
            else addGuide(gmap, "y", line, Math.min(node.x, n.x), Math.max(node.x + node.w, n.x + n.w));
          }
        });
      });
    });
    DB.state.guides = Object.keys(gmap).map(function (k) { return gmap[k]; });
    drag.moved = true;
    DB.layout.all();
    DB.render.edges();
    DB.render.nodes();
    refreshOverlay();
    DB.render.minimap();
  }

  /* ----------------------------------------------------------------- mind */

  /* ---------------------------------------------------------------- connect */

  function startConnect(node, anchor, p) {
    const start = DB.router.anchorPoint(node, anchor);
    DB.state.drag = {
      mode: "connect",
      nodeId: node.id,
      anchor: anchor,
      startWorld: start
    };
    DB.state.temp = { x1: start.x, y1: start.y, x2: p.x, y2: p.y };
    refreshOverlay();
  }

  function updateConnect(p, drag) {
    const target = nodeAt(p, new Set([drag.nodeId]));
    let end = p;
    let targetId = null;
    if (target && target.id !== drag.nodeId) {
      targetId = target.id;
      const anchor = (drag.anchor && drag.anchor !== "auto" && DB.router.opposite) ? DB.router.opposite(drag.anchor) : nearestAnchor(target, p);
      end = DB.router.anchorPoint(target, anchor);
      drag.toAnchor = anchor;
    }
    DB.state.temp = {
      x1: drag.startWorld.x,
      y1: drag.startWorld.y,
      x2: end.x,
      y2: end.y,
      targetId: targetId
    };
    refreshOverlay();
  }

  function startEdgeEndpoint(edgeId, which) {
    const edge = DB.getEdge(edgeId);
    if (!edge) return;
    DB.beginChange();
    DB.state.drag = {
      mode: "edge-endpoint",
      edgeId: edgeId,
      which: which,
      original: U.clone(edge[which]),
      changed: false,
      targetId: null
    };
  }

  function updateEdgeEndpoint(p, drag) {
    const edge = DB.getEdge(drag.edgeId);
    if (!edge) return;
    const otherId = drag.which === "to" ? edge.from.node : edge.to.node;
    const target = nodeAt(p, new Set([otherId]));
    drag.targetId = target ? target.id : null;
    if (!target) return;
    const anchor = nearestAnchor(target, p);
    edge[drag.which] = { node: target.id, anchor: anchor };
    drag.changed = true;
    DB.render.edges();
    refreshOverlay();
  }

  /* ------------------------------------------------------------------ create */

  function startCreate(p) {
    const tool = DB.state.tool;
    let node;
    if (tool === "mind") {
      node = DB.model.createMindRoot(p.x, p.y, "中心主题");
      DB.addNode(node, { edit: true });
      DB.ui.setTool("select");
      return;
    }
    if (tool === "text") {
      node = DB.model.createNode({ kind: "text", shape: "text", x: p.x, y: p.y, w: 80, h: 24, text: "" });
    } else if (tool === "note") {
      node = DB.model.createNode({ kind: "note", shape: "note", x: p.x, y: p.y, w: 200, h: 132, text: "" });
    } else {
      const shape = DB.state.activeShape || "rect";
      const d = DB.model.shapeDefaults(shape);
      node = DB.model.createNode({ shape: shape, x: p.x, y: p.y, w: d.w, h: d.h, text: "" });
    }
    DB.beginChange();
    DB.state.doc.nodes.push(node);
    DB.selectOnly(node.id);
    DB.layout.fitNode(node);
    DB.render.all();
    DB.state.drag = {
      mode: "create",
      nodeId: node.id,
      startWorld: p,
      moved: false
    };
    if (tool === "text" || tool === "note") {
      DB.state.drag.moved = true;
    }
  }

  function updateCreate(p, drag) {
    const node = DB.getNode(drag.nodeId);
    if (!node) return;
    const dx = p.x - drag.startWorld.x;
    const dy = p.y - drag.startWorld.y;
    if (Math.hypot(dx, dy) * view().scale < 4) return;
    drag.moved = true;
    if (node.kind === "text" || node.kind === "note") return;
    node.x = Math.round(Math.min(drag.startWorld.x, p.x));
    node.y = Math.round(Math.min(drag.startWorld.y, p.y));
    node.w = Math.max(40, Math.round(Math.abs(dx)));
    node.h = Math.max(30, Math.round(Math.abs(dy)));
    DB.layout.fitNode(node);
    DB.layout.all();
    DB.render.edges();
    DB.render.nodes();
    refreshOverlay();
  }

  /* ----------------------------------------------------------------- pan */

  function startPan(e) {
    const stage = stageEl();
    stage.classList.add("is-panning");
    DB.state.drag = {
      mode: "pan",
      startClientX: e.clientX,
      startClientY: e.clientY,
      startViewX: view().x,
      startViewY: view().y
    };
  }

  function onWheel(e) {
    if (e.target && e.target.closest && e.target.closest("#rightPanel")) return;
    if (DB.state.editing) return;
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) {
      const rect = stageEl().getBoundingClientRect();
      DB.zoomAt(Math.exp(-e.deltaY * 0.0022), {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top
      });
    } else {
      view().x -= e.deltaX;
      view().y -= e.deltaY;
      DB.render.applyView();
      DB.render.overlay();
      DB.render.minimap();
      if (DB.edit && DB.edit.reposition) DB.edit.reposition();
    }
  }

  /* --------------------------------------------------------------- marquee */

  function startMarquee(p, additive) {
    DB.state.drag = {
      mode: "marquee",
      startWorld: p,
      additive: !!additive,
      moved: false,
      baseNodes: new Set(additive ? DB.state.selection.nodes : []),
      baseEdges: new Set(additive ? DB.state.selection.edges : [])
    };
    if (!additive) {
      DB.clearSelection();
      refreshOverlay();
      refreshUI();
    }
  }

  function updateMarquee(p) {
    const drag = DB.state.drag;
    if (!drag) return;
    const x = Math.min(drag.startWorld.x, p.x);
    const y = Math.min(drag.startWorld.y, p.y);
    const w = Math.abs(p.x - drag.startWorld.x);
    const h = Math.abs(p.y - drag.startWorld.y);
    drag.moved = drag.moved || w * view().scale > 2 || h * view().scale > 2;
    DB.state.marquee = { x: x, y: y, w: w, h: h };
    const sel = new Set(drag.baseNodes);
    DB.state.doc.nodes.forEach(function (n) {
      if (n._hidden) return;
      if (U.rectsIntersect({ x: x, y: y, w: w, h: h }, { x: n.x, y: n.y, w: n.w, h: n.h })) {
        sel.add(n.id);
      }
    });
    DB.state.selection.nodes = sel;
    const esel = new Set(drag.baseEdges);
    DB.state.doc.edges.forEach(function (e) {
      const from = DB.getNode(e.from.node);
      const to = DB.getNode(e.to.node);
      if (!from || !to || from._hidden || to._hidden) return;
      const route = DB.router.routeEdge(e);
      if (!route) return;
      if (route.mid.x >= x && route.mid.x <= x + w && route.mid.y >= y && route.mid.y <= y + h) {
        esel.add(e.id);
      }
    });
    DB.state.selection.edges = esel;
    refreshOverlay();
  }

  /* ----------------------------------------------------------------- hover */

  function scheduleHover(e) {
    if (hoverRaf) return;
    const cx = e.clientX;
    const cy = e.clientY;
    hoverRaf = requestAnimationFrame(function () {
      hoverRaf = null;
      updateHover(cx, cy);
    });
  }

  function updateHover(clientX, clientY) {
    if (DB.state.drag || DB.state.editing) return;
    const p = toWorld(clientX, clientY);
    const node = nodeAt(p);
    const edge = node ? null : edgeAt(p);
    const nextNode = node ? node.id : null;
    const nextEdge = edge ? edge.id : null;
    if (nextNode === DB.state.hoverNode && nextEdge === DB.state.hoverEdge) return;
    DB.state.hoverNode = nextNode;
    DB.state.hoverEdge = nextEdge;
    DB.render.hover();
  }

  function clearHover() {
    if (!DB.state.hoverNode && !DB.state.hoverEdge) return;
    DB.state.hoverNode = null;
    DB.state.hoverEdge = null;
    DB.render.hover();
  }

  /* ------------------------------------------------------------- dbl click */

  function onDoubleClick(e) {
    if (e.target && e.target.closest && e.target.closest("#textEditor")) return;
    const p = toWorld(e.clientX, e.clientY);
    const node = nodeAt(p);
    if (node) {
      e.preventDefault();
      DB.selectOnly(node.id);
      DB.edit.startNode(node.id, { selectAll: true });
      return;
    }
    const edge = edgeAt(p);
    if (edge) {
      e.preventDefault();
      DB.selectOnly(null, edge.id);
      DB.edit.startEdgeLabel(edge.id);
      return;
    }
    e.preventDefault();
    const text = DB.model.createNode({ kind: "text", shape: "text", x: p.x, y: p.y, w: 110, h: 26, text: "" });
    DB.beginChange();
    DB.state.doc.nodes.push(text);
    DB.selectOnly(text.id);
    DB.layout.fitNode(text);
    DB.render.all();
    DB.endChange();
    DB.edit.startNode(text.id, { selectAll: true });
  }

  /* ----------------------------------------------------------- context menu */

  function onContextMenu(e) {
    e.preventDefault();
    if (DB.state.editing) DB.edit.finish(true);
    const p = toWorld(e.clientX, e.clientY);
    const node = nodeAt(p);
    const edge = node ? null : edgeAt(p);
    if (node && !DB.state.selection.nodes.has(node.id)) {
      DB.selectOnly(node.id);
      DB.render.overlay();
      refreshUI();
    } else if (edge && !DB.state.selection.edges.has(edge.id)) {
      DB.selectOnly(null, edge.id);
      DB.render.overlay();
      refreshUI();
    }
    const ws = workspaceEl().getBoundingClientRect();
    const x = e.clientX - ws.left;
    const y = e.clientY - ws.top;
    const items = [];
    if (node) {
      if (node.kind === "mind") {
        items.push({ label: "编辑主题", hint: "双击 / F2", action: function () { DB.edit.startNode(node.id, { selectAll: true }); } });
        items.push({ sep: true });
        items.push({ label: "添加子主题", hint: "Tab", action: function () { DB.addMindChild(node); } });
        items.push({ label: "添加同级主题", hint: "Enter", action: function () { DB.addMindSibling(node); } });
        items.push({ label: "折叠 / 展开分支", action: function () { DB.toggleCollapse(node.id); } });
        if (node.mind.parentId) {
          items.push({ label: "移到左侧", action: function () { DB.moveMindBranch(node, "left"); } });
          items.push({ label: "移到右侧", action: function () { DB.moveMindBranch(node, "right"); } });
        }
        items.push({ sep: true });
        items.push({ label: "复制", hint: "⌘C", action: function () { DB.copySelection(); } });
        items.push({ label: "创建副本", hint: "⌘D", action: function () { DB.duplicateSelection(); } });
        items.push({ label: "解散分支（独立为中心主题）", action: function () { DB.detachMindBranch(node); } });
        items.push({ sep: true });
        items.push({ label: "删除", hint: "⌫", danger: true, action: function () { DB.deleteSelection(); } });
      } else {
        items.push({ label: "编辑文本", hint: "Enter", action: function () { DB.edit.startNode(node.id, { selectAll: true }); } });
        items.push({ sep: true });
        items.push({ label: "复制", hint: "⌘C", action: function () { DB.copySelection(); } });
        items.push({ label: "创建副本", hint: "⌘D", action: function () { DB.duplicateSelection(); } });
        items.push({ sep: true });
        items.push({ label: "置于顶层", action: function () { DB.bringToFront(); } });
        items.push({ label: "置于底层", action: function () { DB.sendToBack(); } });
        items.push({ sep: true });
        items.push({ label: "删除", hint: "⌫", danger: true, action: function () { DB.deleteSelection(); } });
      }
    } else if (edge) {
      items.push({ label: "编辑标签", action: function () { DB.edit.startEdgeLabel(edge.id); } });
      items.push({ label: "反向连线", action: function () { DB.reverseEdge(edge); } });
      items.push({ sep: true });
      items.push({ label: "折线", action: function () { DB.applyToSelectedEdges({ type: "ortho" }); } });
      items.push({ label: "直线", action: function () { DB.applyToSelectedEdges({ type: "straight" }); } });
      items.push({ label: "曲线", action: function () { DB.applyToSelectedEdges({ type: "curve" }); } });
      items.push({ sep: true });
      items.push({ label: "删除", danger: true, action: function () { DB.deleteSelection(); } });
    } else {
      items.push({ label: "粘贴", hint: "⌘V", disabled: !DB.state.clipboard, action: function () { DB.paste(); } });
      items.push({ label: "全选", hint: "⌘A", action: function () { DB.selectAll(); DB.render.overlay(); refreshUI(); } });
      items.push({ sep: true });
      items.push({ label: "添加文本", action: function () {
        DB.state.tool = "text";
        startCreate(p);
      } });
      items.push({ label: "添加便签", action: function () {
        DB.state.tool = "note";
        startCreate(p);
      } });
      items.push({ label: "新建思维导图", action: function () {
        DB.state.tool = "mind";
        startCreate(p);
      } });
      items.push({ sep: true });
      items.push({ label: "适应画布", hint: "⇧1", action: function () { DB.fitView(); } });
    }
    DB.ui.showContextMenu(x, y, items);
  }

  /* -------------------------------------------------------------- keyboard */

  function isEditableTarget(t) {
    return U.isEditable(t);
  }

  function onKeyDown(e) {
    if (isEditableTarget(e.target)) return;
    if (DB.ui && DB.ui.isModalOpen && DB.ui.isModalOpen()) {
      if (e.key === "Escape") DB.ui.closeModal();
      return;
    }
    const mod = e.metaKey || e.ctrlKey;
    const key = (e.key || "").toLowerCase();
    if (e.key === "Escape") {
      if (DB.ui && DB.ui.closeTransient) DB.ui.closeTransient();
      DB.state.guides = [];
      if (DB.state.selection.nodes.size || DB.state.selection.edges.size) {
        DB.clearSelection();
        DB.render.overlay();
        refreshUI();
      }
      e.preventDefault();
      return;
    }
    if (e.key === " " && !e.repeat) {
      spaceDown = true;
      if (stageEl()) stageEl().classList.add("is-space");
      e.preventDefault();
      return;
    }
    if (mod) {
      if (key === "z") {
        e.preventDefault();
        if (e.shiftKey) DB.redo();
        else DB.undo();
        return;
      }
      if (key === "y") {
        e.preventDefault();
        DB.redo();
        return;
      }
      if (key === "c") {
        e.preventDefault();
        if (DB.copySelection() && DB.ui) DB.ui.toast("已复制");
        return;
      }
      if (key === "x") {
        e.preventDefault();
        if (DB.copySelection()) DB.deleteSelection();
        return;
      }
      if (key === "v") {
        e.preventDefault();
        DB.paste();
        return;
      }
      if (key === "d") {
        e.preventDefault();
        DB.duplicateSelection();
        return;
      }
      if (key === "a") {
        e.preventDefault();
        DB.selectAll();
        DB.render.overlay();
        refreshUI();
        return;
      }
      if (key === "s") {
        e.preventDefault();
        DB.saveNow();
        if (DB.ui) DB.ui.toast("画板已保存到本地");
        return;
      }
      if (key === "0") {
        e.preventDefault();
        DB.resetZoom();
        return;
      }
      if (key === "=" || key === "+") {
        e.preventDefault();
        DB.zoomAt(1.2);
        return;
      }
      if (key === "-") {
        e.preventDefault();
        DB.zoomAt(1 / 1.2);
        return;
      }
      if (key === "]") {
        e.preventDefault();
        DB.bringToFront();
        return;
      }
      if (key === "[") {
        e.preventDefault();
        DB.sendToBack();
        return;
      }
      return;
    }
    if (e.shiftKey && (e.code === "Digit1" || e.key === "!")) {
      e.preventDefault();
      DB.fitView();
      return;
    }
    if (e.shiftKey && (e.code === "Digit2" || e.key === "@")) {
      e.preventDefault();
      DB.fitSelection();
      return;
    }
    const toolMap = { v: "select", h: "hand", r: "shape", o: "shape", d: "shape", t: "text", n: "note", m: "mind", l: "connector" };
    if (toolMap[key] && DB.ui && DB.ui.setTool) {
      e.preventDefault();
      if (key === "r") DB.state.activeShape = "rect";
      if (key === "o") DB.state.activeShape = "ellipse";
      if (key === "d") DB.state.activeShape = "diamond";
      DB.ui.setTool(toolMap[key]);
      return;
    }
    if (e.key === "Delete" || e.key === "Backspace") {
      if (DB.state.selection.nodes.size || DB.state.selection.edges.size) {
        e.preventDefault();
        DB.deleteSelection();
      }
      return;
    }
    if (e.key === "Enter") {
      const nodes = DB.selectionNodes();
      const edges = DB.selectionEdges();
      if (nodes.length === 1 && !edges.length) {
        e.preventDefault();
        const node = nodes[0];
        if (node.kind === "mind") DB.addMindSibling(node);
        else DB.edit.startNode(node.id, { selectAll: true });
        return;
      }
      if (edges.length === 1 && !nodes.length) {
        e.preventDefault();
        DB.edit.startEdgeLabel(edges[0].id);
        return;
      }
    }
    if (e.key === "Tab") {
      const nodes = DB.selectionNodes();
      if (nodes.length === 1 && nodes[0].kind === "mind" && !nodes[0]._hidden) {
        e.preventDefault();
        const node = nodes[0];
        if (e.shiftKey) {
          if (!DB.mindParent(node)) DB.addMindChild(node, { side: "left" });
          else DB.outdentMind(node);
        } else if (!DB.mindParent(node)) {
          DB.addMindChild(node, { side: "right" });
        } else {
          DB.addMindChild(node);
        }
        return;
      }
    }
    if (e.key === "F2") {
      const nodes = DB.selectionNodes();
      if (nodes.length === 1) {
        e.preventDefault();
        DB.edit.startNode(nodes[0].id, { selectAll: true });
      }
      return;
    }
    if (e.key === "?" || (e.shiftKey && e.key === "/")) {
      e.preventDefault();
      DB.ui.openHelp();
      return;
    }
    if (e.key.indexOf("Arrow") === 0) {
      const step = e.shiftKey ? 10 : 1;
      e.preventDefault();
      if (e.key === "ArrowLeft") DB.nudge(-step, 0);
      else if (e.key === "ArrowRight") DB.nudge(step, 0);
      else if (e.key === "ArrowUp") DB.nudge(0, -step);
      else if (e.key === "ArrowDown") DB.nudge(0, step);
    }
  }

  function onKeyUp(e) {
    if (e.key === " ") {
      spaceDown = false;
      if (stageEl()) stageEl().classList.remove("is-space");
    }
  }

  /* --------------------------------------------------------------- minimap */

  function onMinimapDown(e) {
    const svg = DB.dom.minimapSvg;
    if (!svg || !DB.render._mini) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = svg.getBoundingClientRect();
    const mx = ((e.clientX - rect.left) / rect.width) * 184;
    const my = ((e.clientY - rect.top) / rect.height) * 118;
    const mini = DB.render._mini;
    const world = { x: (mx - mini.ox) / mini.scale, y: (my - mini.oy) / mini.scale };
    const stage = stageEl();
    const sr = stage.getBoundingClientRect();
    view().x = sr.width / 2 - world.x * view().scale;
    view().y = sr.height / 2 - world.y * view().scale;
    DB.render.applyView();
    DB.render.overlay();
    DB.render.minimap();
    if (DB.edit && DB.edit.reposition) DB.edit.reposition();
  }

  /* ----------------------------------------------------------------- attach */

  I.attach = function () {
    const stage = stageEl();
    if (!stage) return;
    stage.addEventListener("pointerdown", onPointerDown);
    stage.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
    stage.addEventListener("pointerleave", clearHover);
    stage.addEventListener("dblclick", onDoubleClick);
    stage.addEventListener("contextmenu", onContextMenu);
    stage.addEventListener("wheel", onWheel, { passive: false });
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("keyup", onKeyUp);
    window.addEventListener("resize", function () {
      DB.render.applyView();
      DB.render.overlay();
      DB.render.minimap();
    });
    if (DB.dom.minimapSvg) {
      DB.dom.minimapSvg.addEventListener("pointerdown", onMinimapDown);
    }
    setCursorForTool();
  };

  I.setSpace = function (v) {
    spaceDown = v;
  };

  I.cursor = setCursorForTool;
})();
