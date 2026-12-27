/* global window, document */
(function () {
  "use strict";

  const DB = window.DB;
  const U = DB.util;

  const R = (DB.render = {});

  const NS = "http://www.w3.org/2000/svg";

  function esc(v) {
    return U.escape(v == null ? "" : String(v));
  }

  R.localRect = function (node) {
    const r = Math.min(U.clamp(node.radius == null ? 8 : node.radius, 0, node.w / 2), node.h / 2);
    return { x: 0, y: 0, w: node.w, h: node.h, r: r };
  };

  R.shapeMarkup = function (node, c) {
    const w = node.w;
    const h = node.h;
    const stroke = node.stroke && node.stroke !== "none" ? node.stroke : "none";
    const sw = node.strokeWidth == null ? 1.5 : node.strokeWidth;
    const fill = node.fill && node.fill !== "none" ? node.fill : "none";
    const dash = node.dashed ? ' stroke-dasharray="6 5"' : "";
    const common =
      'fill="' + esc(fill) + '" stroke="' + esc(stroke) + '" stroke-width="' + sw + '"' + dash +
      ' stroke-linejoin="round"';
    if (node.kind === "text") return "";
    if (node.kind === "mind") {
      return (
        '<rect x="0" y="0" width="' + w + '" height="' + h + '" rx="' + R.localRect(node).r + '" ' + common +
        (node.shadow ? ' filter="url(#nodeShadow)"' : "") + "/>"
      );
    }
    if (node.kind === "note") {
      return (
        '<rect x="0" y="0" width="' + w + '" height="' + h + '" rx="' + R.localRect(node).r + '" ' + common +
        (node.shadow ? ' filter="url(#noteShadow)"' : "") + "/>"
      );
    }
    if (node.shape === "rect" || node.shape === "roundRect" || node.shape === "start") {
      return (
        '<rect x="0" y="0" width="' + w + '" height="' + h + '" rx="' + R.localRect(node).r + '" ' + common +
        (node.shadow ? ' filter="url(#nodeShadow)"' : "") + "/>"
      );
    }
    if (node.shape === "ellipse") {
      return (
        '<ellipse cx="' + w / 2 + '" cy="' + h / 2 + '" rx="' + w / 2 + '" ry="' + h / 2 + '" ' + common +
        (node.shadow ? ' filter="url(#nodeShadow)"' : "") + "/>"
      );
    }
    let d = "";
    if (node.shape === "diamond") {
      d = "M" + w / 2 + ",0 L" + w + "," + h / 2 + " L" + w / 2 + "," + h + " L0," + h / 2 + " Z";
    } else if (node.shape === "parallelogram") {
      const k = Math.min(24, w * 0.16);
      d = "M" + k + ",0 L" + w + ",0 L" + (w - k) + "," + h + " L0," + h + " Z";
    } else if (node.shape === "hexagon") {
      const k = Math.min(26, w * 0.17);
      d =
        "M" + k + ",0 L" + (w - k) + ",0 L" + w + "," + h / 2 + " L" + (w - k) + "," + h +
        " L" + k + "," + h + " L0," + h / 2 + " Z";
    } else if (node.shape === "cylinder") {
      const ry = Math.min(12, h * 0.16);
      d =
        "M0," + ry + " A" + w / 2 + "," + ry + " 0 0 1 " + w + "," + ry +
        " L" + w + "," + (h - ry) + " A" + w / 2 + "," + ry + " 0 0 1 0," + (h - ry) + " Z";
    } else if (node.shape === "doc") {
      const wave = Math.min(14, h * 0.16);
      d =
        "M0,0 L" + w + ",0 L" + w + "," + (h - wave) +
        " C" + w * 0.66 + "," + (h + wave * 0.5) + " " + w * 0.33 + "," + (h - wave * 2) + " 0," + (h - wave) +
        " Z";
    } else {
      d = "M0,0 L" + w + ",0 L" + w + "," + h + " L0," + h + " Z";
    }
    let out = '<path d="' + d + '" ' + common + (node.shadow ? ' filter="url(#nodeShadow)"' : "") + "/>";
    if (node.shape === "cylinder") {
      const ry = Math.min(12, h * 0.16);
      out +=
        '<ellipse cx="' + w / 2 + '" cy="' + ry + '" rx="' + w / 2 + '" ry="' + ry +
        '" fill="none" stroke="' + esc(stroke) + '" stroke-width="' + sw + '"' + dash + "/>";
    }
    return out;
  };

  R.textMarkup = function (node) {
    if (DB.state.editing && DB.state.editing.nodeId === node.id) return "";
    const lines = node._lines || (node.text ? String(node.text).split("\n") : []);
    if (!lines.length) return "";
    const lh = node._lh || 21;
    const pad = { x: node._padX || 14, y: node._padY || 10 };
    const isNote = node.kind === "note";
    const top = isNote
      ? pad.y
      : (node.h - lines.length * lh) / 2;
    let anchor = "middle";
    let x = node.w / 2;
    if (node.align === "left") {
      anchor = "start";
      x = pad.x;
    } else if (node.align === "right") {
      anchor = "end";
      x = node.w - pad.x;
    }
    const weight = node.fontWeight || 400;
    const color = node.textColor || "#1F2329";
    const fs = node.fontSize || 14;
    let out =
      '<text x="' + x + '" y="' + top + '" fill="' + esc(color) + '" font-family="' + esc(U.FONT_STACK) +
      '" font-size="' + fs + '" font-weight="' + weight + '" text-anchor="' + anchor +
      '" dominant-baseline="central" xml:space="preserve" style="pointer-events:none;user-select:none">';
    for (let i = 0; i < lines.length; i++) {
      out +=
        '<tspan x="' + x + '" y="' + (top + lh * (i + 0.5)) + '">' +
        esc(lines[i].length ? lines[i] : " ") +
        "</tspan>";
    }
    out += "</text>";
    return out;
  };

  R.collapsedBadge = function (node, c) {
    if (!node.mind || !node.mind.collapsed) return "";
    const count = DB.mindDescendants(node).length;
    const side = node.mind.side === "left" ? -1 : 1;
    const cx = side > 0 ? node.w + 11 : -11;
    const cy = node.h / 2;
    return (
      '<g data-collapse="' + esc(node.id) + '" style="cursor:pointer">' +
      '<circle cx="' + cx + '" cy="' + cy + '" r="9" fill="' + esc(c.fill) + '" stroke="' +
      esc(DB.layout.branchColor(node)) + '" stroke-width="1.4"/>' +
      '<text x="' + cx + '" y="' + cy + '" text-anchor="middle" dominant-baseline="central" font-size="9.5" font-weight="600" fill="' +
      esc(DB.layout.branchColor(node)) + '" font-family="' + esc(U.FONT_STACK) + '" style="pointer-events:none">' +
      (count > 99 ? "99+" : count) +
      "</text></g>"
    );
  };

  R.nodes = function () {
    const layer = DB.dom && DB.dom.nodesLayer;
    if (!layer) return;
    const nodes = DB.state.doc.nodes;
    let html = "";
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      if (node._hidden) continue;
      const c = DB.colors();
      const selected = DB.state.selection.nodes.has(node.id);
      const hover = DB.state.hoverNode === node.id;
      html +=
        '<g class="node' + (selected ? " is-selected" : "") + (hover ? " is-hover" : "") +
        '" data-node="' + esc(node.id) + '" transform="translate(' + node.x + "," + node.y + ')" opacity="' +
        (node.opacity == null ? 1 : node.opacity) + '">';
      html += R.shapeMarkup(node, c);
      html += R.textMarkup(node);
      html += R.collapsedBadge(node, c);
      html +=
        '<rect class="node-hit" data-node-hit="' + esc(node.id) + '" x="0" y="0" width="' + node.w +
        '" height="' + node.h + '" fill="transparent" style="pointer-events:all"/>';
      html += "</g>";
    }
    layer.innerHTML = html;
  };

  R.edgeLabelMarkup = function (edge, route) {
    if (!edge.label) return "";
    if (DB.state.editing && DB.state.editing.edgeId === edge.id) return "";
    const text = edge.label;
    const font = "12px " + U.FONT_STACK;
    const tw = Math.max(18, U.measure(text, font));
    const w = tw + 14;
    const h = 20;
    const x = route.mid.x - w / 2;
    const y = route.mid.y - h / 2;
    const c = DB.colors();
    return (
      '<g class="edge-label">' +
      '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="6" fill="' + esc(c.fill) +
      '" stroke="' + esc(c.stroke) + '" stroke-width="1" opacity="0.98"/>' +
      '<text x="' + route.mid.x + '" y="' + route.mid.y + '" text-anchor="middle" dominant-baseline="central" ' +
      'font-family="' + esc(U.FONT_STACK) + '" font-size="12" fill="' + esc(c.text) + '">' + esc(text) + "</text></g>"
    );
  };

  R.edgeMarkup = function (edge, route) {
    const selected = DB.state.selection.edges.has(edge.id);
    const color = edge.color || DB.colors().edge;
    const width = edge.width || 1.5;
    const dash = edge.dashed ? ' stroke-dasharray="6 5"' : "";
    let html = '<g class="edge" data-edge="' + esc(edge.id) + '">';
    html +=
      '<path class="edge-hit" data-edge-hit="' + esc(edge.id) + '" d="' + route.d +
      '" fill="none" stroke="transparent" stroke-width="16" style="pointer-events:stroke"/>';
    if (selected) {
      html +=
        '<path d="' + route.d + '" fill="none" stroke="#3370FF" stroke-opacity="0.18" stroke-width="' +
        (width + 8) + '" stroke-linecap="round" pointer-events="none"/>';
    }
    html +=
      '<path d="' + route.d + '" fill="none" stroke="' + esc(color) + '" stroke-width="' + width + '"' + dash +
      ' stroke-linecap="round" stroke-linejoin="round" pointer-events="none"/>';
    if (edge.startArrow === "arrow") {
      html +=
        '<path d="' + DB.router.arrowPath(route.start, route.sDir, 9) + '" fill="' + esc(color) +
        '" pointer-events="none"/>';
    }
    if (edge.endArrow === "arrow") {
      html +=
        '<path d="' + DB.router.arrowPath(route.end, route.eDir, 9) + '" fill="' + esc(color) +
        '" pointer-events="none"/>';
    }
    html += R.edgeLabelMarkup(edge, route);
    if (selected) {
      html +=
        '<circle data-edge-endpoint="from" data-edge-id="' + esc(edge.id) + '" cx="' + route.start.x + '" cy="' + route.start.y + '" r="5" fill="#fff" stroke="#3370FF" stroke-width="1.6" style="pointer-events:all;cursor:crosshair"/>' +
        '<circle data-edge-endpoint="to" data-edge-id="' + esc(edge.id) + '" cx="' + route.end.x + '" cy="' + route.end.y + '" r="5" fill="#fff" stroke="#3370FF" stroke-width="1.6" style="pointer-events:all;cursor:crosshair"/>';
    }
    html += "</g>";
    return html;
  };

  R.mindEdges = function () {
    const nodes = DB.state.doc.nodes;
    let html = "";
    for (let i = 0; i < nodes.length; i++) {
      const child = nodes[i];
      if (!child.mind || !child.mind.parentId || child._hidden) continue;
      const parent = DB.getNode(child.mind.parentId);
      if (!parent || parent._hidden) continue;
      const route = DB.router.mindLink(parent, child);
      const color = DB.layout.branchColor(child);
      const depth = DB.mindDepth(child);
      const width = depth <= 1 ? 2.2 : 1.6;
      html +=
        '<path d="' + route.d + '" fill="none" stroke="' + esc(color) + '" stroke-width="' + width +
        '" stroke-linecap="round" stroke-opacity="' + (depth <= 1 ? 0.95 : 0.75) + '" pointer-events="none"/>';
    }
    return html;
  };

  R.edges = function () {
    const layer = DB.dom && DB.dom.edgesLayer;
    if (!layer) return;
    let html = R.mindEdges();
    DB.state.doc.edges.forEach(function (edge) {
      const from = DB.getNode(edge.from && edge.from.node);
      const to = DB.getNode(edge.to && edge.to.node);
      if (!from || !to || from._hidden || to._hidden) return;
      const route = DB.router.routeEdge(edge);
      if (!route) return;
      html += R.edgeMarkup(edge, route);
    });
    layer.innerHTML = html;
  };

  R.applyView = function () {
    if (!DB.state.doc) return;
    const view = DB.state.view;
    const stage = DB.dom && DB.dom.stage;
    if (DB.dom && DB.dom.world) {
      DB.dom.world.setAttribute(
        "transform",
        "translate(" + view.x + "," + view.y + ") scale(" + view.scale + ")"
      );
    }
    if (stage) {
      const settings = DB.state.doc.settings || {};
      const grid = settings.grid || "dots";
      const size = 20 * view.scale;
      stage.style.backgroundSize = size + "px " + size + "px";
      stage.style.backgroundPosition = view.x + "px " + view.y + "px";
      if (grid === "none") {
        stage.style.backgroundImage = "none";
      } else if (grid === "grid") {
        stage.style.backgroundImage =
          "linear-gradient(to right, var(--grid-line) 1px, transparent 1px), linear-gradient(to bottom, var(--grid-line) 1px, transparent 1px)";
      } else {
        stage.style.backgroundImage = "";
      }
    }
    const pct = DB.dom && DB.dom.zoomPct;
    if (pct) pct.textContent = Math.round(view.scale * 100) + "%";
  };

  /* --------------------------------------------------------------- overlay */

  function screen(node, x, y) {
    const view = DB.state.view;
    const ox = node ? node.x : 0;
    const oy = node ? node.y : 0;
    return { x: (ox + x) * view.scale + view.x, y: (oy + y) * view.scale + view.y };
  }

  function handleMarkup(cx, cy, dir, nodeId) {
    const cursors = {
      nw: "nwse-resize", se: "nwse-resize", ne: "nesw-resize", sw: "nesw-resize",
      n: "ns-resize", s: "ns-resize", e: "ew-resize", w: "ew-resize"
    };
    return (
      '<rect data-handle="' + dir + '" data-handle-node="' + esc(nodeId || "") + '" x="' + (cx - 4) + '" y="' + (cy - 4) +
      '" width="8" height="8" rx="1.5" fill="#fff" stroke="#3370FF" stroke-width="1.5" ' +
      'style="pointer-events:all;cursor:' + cursors[dir] + '"/>'
    );
  }

  R.overlay = function () {
    if (DB.quickActions && DB.dom.stage) DB.quickActions();
    const layer = DB.dom && DB.dom.overlay;
    if (!layer || !DB.state.doc) return;
    const view = DB.state.view;
    const stage = DB.dom.stage;
    const srect = stage ? stage.getBoundingClientRect() : { width: 0, height: 0 };
    const selectedNodes = DB.selectionNodes();
    const selectedEdges = DB.selectionEdges();
    let html = "";

    // guides
    (DB.state.guides || []).forEach(function (g) {
      if (g.axis === "x") {
        const x = g.value * view.scale + view.x;
        html +=
          '<line x1="' + x + '" y1="0" x2="' + x + '" y2="' + srect.height +
          '" stroke="#3370FF" stroke-width="1" stroke-dasharray="4 4" opacity="0.65" pointer-events="none"/>';
      } else {
        const y = g.value * view.scale + view.y;
        html +=
          '<line x1="0" y1="' + y + '" x2="' + srect.width + '" y2="' + y +
          '" stroke="#3370FF" stroke-width="1" stroke-dasharray="4 4" opacity="0.65" pointer-events="none"/>';
      }
    });

    // selection outlines
    let bbox = null;
    selectedNodes.forEach(function (n) {
      if (n._hidden) return;
      const p = screen(n, 0, 0);
      const w = n.w * view.scale;
      const h = n.h * view.scale;
      const r = n.mind ? 4 : 3;
      html +=
        '<rect x="' + (p.x - 2) + '" y="' + (p.y - 2) + '" width="' + (w + 4) + '" height="' + (h + 4) +
        '" rx="' + r + '" fill="none" stroke="#3370FF" stroke-width="1.5" pointer-events="none"/>';
      if (!bbox) bbox = { x: p.x, y: p.y, w: w, h: h };
      else {
        const x2 = Math.max(bbox.x + bbox.w, p.x + w);
        const y2 = Math.max(bbox.y + bbox.h, p.y + h);
        bbox.x = Math.min(bbox.x, p.x);
        bbox.y = Math.min(bbox.y, p.y);
        bbox.w = x2 - bbox.x;
        bbox.h = y2 - bbox.y;
      }
    });
    selectedEdges.forEach(function (e) {
      const route = DB.router.routeEdge(e);
      if (!route) return;
      const a = screen(null, route.start.x, route.start.y);
      const b = screen(null, route.end.x, route.end.y);
      html +=
        '<circle cx="' + a.x + '" cy="' + a.y + '" r="4.5" fill="#fff" stroke="#3370FF" stroke-width="1.6" pointer-events="none"/>' +
        '<circle cx="' + b.x + '" cy="' + b.y + '" r="4.5" fill="#fff" stroke="#3370FF" stroke-width="1.6" pointer-events="none"/>';
    });

    if (selectedNodes.length > 1 && bbox) {
      html +=
        '<rect x="' + (bbox.x - 4) + '" y="' + (bbox.y - 4) + '" width="' + (bbox.w + 8) + '" height="' +
        (bbox.h + 8) + '" rx="3" fill="none" stroke="#3370FF" stroke-width="1" stroke-dasharray="4 3" opacity="0.8" pointer-events="none"/>';
    }

    const single = selectedNodes.length === 1 && selectedEdges.length === 0 ? selectedNodes[0] : null;
    if (single && !single._hidden && !DB.state.editing) {
      const p = screen(single, 0, 0);
      const w = single.w * view.scale;
      const h = single.h * view.scale;
      if (single.kind !== "mind" && single.kind !== "text") {
        const canResize = true;
        if (canResize) {
          html += handleMarkup(p.x, p.y, "nw", single.id);
          html += handleMarkup(p.x + w, p.y, "ne", single.id);
          html += handleMarkup(p.x, p.y + h, "sw", single.id);
          html += handleMarkup(p.x + w, p.y + h, "se", single.id);
          html += handleMarkup(p.x + w / 2, p.y, "n", single.id);
          html += handleMarkup(p.x + w / 2, p.y + h, "s", single.id);
          html += handleMarkup(p.x, p.y + h / 2, "w", single.id);
          html += handleMarkup(p.x + w, p.y + h / 2, "e", single.id);
        }
      }
      if (single.kind !== "mind") {
        const anchors = [
          ["t", p.x + w / 2, p.y],
          ["r", p.x + w, p.y + h / 2],
          ["b", p.x + w / 2, p.y + h],
          ["l", p.x, p.y + h / 2]
        ];
        anchors.forEach(function (a) {
          html +=
            '<g data-anchor="' + a[0] + '" data-anchor-node="' + esc(single.id) +
            '" style="pointer-events:all;cursor:crosshair">' +
            '<circle cx="' + a[1] + '" cy="' + a[2] + '" r="6" fill="#fff" stroke="#3370FF" stroke-width="1.6"/>' +
            '<path d="M' + (a[1] - 2.6) + ',' + a[2] + 'h5.2M' + a[1] + ',' + (a[2] - 2.6) +
            'v5.2" stroke="#3370FF" stroke-width="1.4" stroke-linecap="round"/></g>';
        });
      }
    }

    // hover
    const hoverId = DB.state.hoverNode;
    if (hoverId && !DB.state.drag) {
      const hoverNode = DB.getNode(hoverId);
      if (hoverNode && !hoverNode._hidden) {
        const p = screen(hoverNode, 0, 0);
        const w = hoverNode.w * view.scale;
        const h = hoverNode.h * view.scale;
        if (!DB.state.selection.nodes.has(hoverNode.id)) {
          html +=
            '<rect x="' + (p.x - 2) + '" y="' + (p.y - 2) + '" width="' + (w + 4) + '" height="' + (h + 4) +
            '" rx="3" fill="none" stroke="#3370FF" stroke-width="1" opacity="0.55" pointer-events="none"/>';
        }
        if (hoverNode.kind !== "mind") {
          const anchors = [
            ["t", p.x + w / 2, p.y],
            ["r", p.x + w, p.y + h / 2],
            ["b", p.x + w / 2, p.y + h],
            ["l", p.x, p.y + h / 2]
          ];
          anchors.forEach(function (a) {
            html +=
              '<g data-anchor="' + a[0] + '" data-anchor-node="' + esc(hoverNode.id) +
              '" style="pointer-events:all;cursor:crosshair">' +
              '<circle cx="' + a[1] + '" cy="' + a[2] + '" r="5.5" fill="#fff" stroke="#3370FF" stroke-width="1.5"/>' +
              '<path d="M' + (a[1] - 2.4) + ',' + a[2] + 'h4.8M' + a[1] + ',' + (a[2] - 2.4) +
              'v4.8" stroke="#3370FF" stroke-width="1.3" stroke-linecap="round"/></g>';
          });
        }
        if (hoverNode.mind && !hoverNode.mind.collapsed && DB.mindChildren(hoverNode).length) {
          const side = hoverNode.mind.side === "left" ? -1 : 1;
          const cx = side > 0 ? p.x + w + 12 : p.x - 12;
          const cy = p.y + h / 2;
          html +=
            '<g data-collapse="' + esc(hoverNode.id) + '" style="pointer-events:all;cursor:pointer">' +
            '<circle cx="' + cx + '" cy="' + cy + '" r="9" fill="#fff" stroke="#3370FF" stroke-width="1.4"/>' +
            '<path d="M' + (cx - 4) + ',' + cy + 'h8" stroke="#3370FF" stroke-width="1.6" stroke-linecap="round"/></g>';
        }
      }
    }

    // reparent target
    if (DB.state.drag && DB.state.drag.mindTargetId) {
      const target = DB.getNode(DB.state.drag.mindTargetId);
      if (target) {
        const p = screen(target, 0, 0);
        const w = target.w * view.scale;
        const h = target.h * view.scale;
        html +=
          '<rect x="' + (p.x - 5) + '" y="' + (p.y - 5) + '" width="' + (w + 10) + '" height="' + (h + 10) +
          '" rx="8" fill="#3370FF" fill-opacity="0.08" stroke="#3370FF" stroke-width="2" stroke-dasharray="5 4" pointer-events="none"/>' +
          '<g pointer-events="none"><rect x="' + (p.x + w / 2 - 46) + '" y="' + (p.y + h + 12) +
          '" width="92" height="22" rx="11" fill="#3370FF"/><text x="' + (p.x + w / 2) + '" y="' + (p.y + h + 23) +
          '" text-anchor="middle" dominant-baseline="central" font-family="' + esc(U.FONT_STACK) +
          '" font-size="11" fill="#fff">移入此主题</text></g>';
      }
    }

    // marquee
    if (DB.state.marquee) {
      const m = DB.state.marquee;
      const p = screen(null, m.x, m.y);
      html +=
        '<rect x="' + p.x + '" y="' + p.y + '" width="' + m.w * view.scale + '" height="' + m.h * view.scale +
        '" fill="#3370FF" fill-opacity="0.07" stroke="#3370FF" stroke-width="1" stroke-dasharray="4 3" pointer-events="none"/>';
    }

    // temp connection
    if (DB.state.temp) {
      const t = DB.state.temp;
      const a = screen(null, t.x1, t.y1);
      const b = screen(null, t.x2, t.y2);
      const dx = Math.max(30, Math.abs(b.x - a.x) * 0.4);
      const d =
        "M" + a.x + "," + a.y + " C" + (a.x + (b.x >= a.x ? dx : -dx)) + "," + a.y + " " +
        (b.x - (b.x >= a.x ? dx : -dx)) + "," + b.y + " " + b.x + "," + b.y;
      const dir = { x: b.x - a.x, y: b.y - a.y };
      html +=
        '<path d="' + d + '" fill="none" stroke="#3370FF" stroke-width="1.8" stroke-dasharray="5 4" pointer-events="none"/>' +
        '<path d="' + DB.router.arrowPath(b, dir, 9) + '" fill="#3370FF" pointer-events="none"/>' +
        '<circle cx="' + a.x + '" cy="' + a.y + '" r="4" fill="#fff" stroke="#3370FF" stroke-width="1.6" pointer-events="none"/>';
    }

    // resize size badge
    if (DB.state.drag && DB.state.drag.mode === "resize" && single) {
      const p = screen(single, single.w, single.h);
      const label = Math.round(single.w) + " × " + Math.round(single.h);
      html +=
        '<g pointer-events="none"><rect x="' + (p.x - 42) + '" y="' + (p.y + 10) + '" width="84" height="22" rx="6" fill="#1F2329" opacity="0.86"/>' +
        '<text x="' + p.x + '" y="' + (p.y + 21) + '" text-anchor="middle" dominant-baseline="central" font-family="' +
        esc(U.FONT_STACK) + '" font-size="11" fill="#fff">' + label + "</text></g>";
    }

    layer.style.pointerEvents = "none";
    layer.innerHTML = html;
  };

  /* --------------------------------------------------------------- minimap */

  R.minimap = function () {
    const svg = DB.dom && DB.dom.minimapSvg;
    if (!svg || !DB.state.doc) return;
    const nodes = DB.state.doc.nodes;
    if (!nodes.length) {
      svg.innerHTML = "";
      return;
    }
    const W = 184;
    const H = 118;
    const pad = 10;
    const bb = U.bboxOfNodes(nodes);
    const scale = Math.min((W - pad * 2) / Math.max(bb.w, 40), (H - pad * 2) / Math.max(bb.h, 30));
    const ox = (W - bb.w * scale) / 2 - bb.x * scale;
    const oy = (H - bb.h * scale) / 2 - bb.y * scale;
    R._mini = { scale: scale, ox: ox, oy: oy };
    const c = DB.colors();
    let html = "";
    nodes.forEach(function (n) {
      if (n._hidden) return;
      const fill = n.kind === "mind" ? (n.mind.parentId ? c.mindChild : c.mindRootFill) : n.fill === "none" ? "none" : n.fill;
      html +=
        '<rect x="' + (n.x * scale + ox) + '" y="' + (n.y * scale + oy) + '" width="' + Math.max(1.5, n.w * scale) +
        '" height="' + Math.max(1.5, n.h * scale) + '" rx="1.5" fill="' + esc(fill) + '" stroke="' +
        esc(n.stroke === "none" ? "transparent" : n.stroke) + '" stroke-width="0.6"/>';
    });
    const view = DB.state.view;
    const stage = DB.dom.stage;
    const sr = stage ? stage.getBoundingClientRect() : { width: 800, height: 600 };
    const vx = (-view.x / view.scale) * scale + ox;
    const vy = (-view.y / view.scale) * scale + oy;
    const vw = (sr.width / view.scale) * scale;
    const vh = (sr.height / view.scale) * scale;
    html +=
      '<rect x="' + vx + '" y="' + vy + '" width="' + vw + '" height="' + vh +
      '" fill="#3370FF" fill-opacity="0.06" stroke="#3370FF" stroke-width="1" rx="2"/>';
    svg.innerHTML = html;
  };

  /* ------------------------------------------------------------------- all */

  R.all = function () {
    if (!DB.state.doc) return;
    DB.layout.all();
    R.edges();
    R.nodes();
    R.applyView();
    R.overlay();
    R.minimap();
  };

  R.hover = function () {
    // lightweight hover refresh: re-render nodes (cursor state) and overlay
    R.nodes();
    R.overlay();
  };
})();
