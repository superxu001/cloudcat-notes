/* global window */
(function () {
  "use strict";

  const DB = window.DB;
  const U = DB.util;

  const L = (DB.layout = {});

  function mindDepth(node) {
    return DB.mindDepth(node);
  }

  function textMaxWidth(node) {
    if (node.kind === "mind") {
      const depth = node._depth != null ? node._depth : mindDepth(node);
      if (depth === 0) return 300;
      if (depth === 1) return 224;
      return 196;
    }
    if (node.kind === "text") return 360;
    if (node.kind === "note") return Math.max(80, node.w - 36);
    switch (node.shape) {
      case "diamond":
        return Math.max(50, node.w * 0.56);
      case "ellipse": case "circle":
        return Math.max(50, node.w * 0.74);
      case "hexagon": case "octagon": case "pentagon":
        return Math.max(50, node.w * 0.7);
      case "cylinder": case "cloud":
        return Math.max(50, node.w * 0.72);
      case "parallelogram": case "trapezoid": case "triangle": case "rightTriangle":
        return Math.max(50, node.w * 0.56);
      case "star": case "cross": case "teardrop":
        return Math.max(40, node.w * 0.52);
      case "speech": case "roundSpeech":
        return Math.max(50, node.w * 0.68);
      case "offPage": case "merge": case "display": case "process":
        return Math.max(50, node.w * 0.72);
      case "directData": case "dataIO": case "manualOperation": case "preparation": case "extract":
        return Math.max(50, node.w * 0.6);
      case "onPage": case "or": case "summing":
        return Math.max(36, node.w * 0.56);
      case "classBox": case "package": case "swimlane": case "swimlaneV": case "swimlaneGrid": case "internalStorage":
        return Math.max(50, node.w - 36);
      default:
        return Math.max(50, node.w - 32);
    }
  }

  L.padding = function (node) {
    if (node.kind === "mind") return { x: 14, y: 9 };
    if (node.kind === "text") return { x: 2, y: 2 };
    if (node.kind === "note") return { x: 18, y: 16 };
    if (node.shape === "diamond") return { x: 12, y: 12 };
    return { x: 16, y: 12 };
  };

  /**
   * Measure and fit a node's text. Mutates node.w/h for auto-sized kinds and
   * caches line metrics on `_lines`, `_lh`, `_textH` for the renderer.
   */
  L.fitNode = function (node) {
    const font = U.fontString(node);
    const pad = L.padding(node);
    let maxW = textMaxWidth(node);
    let lines;
    let neededH;
    const minH = node.kind === "mind"
      ? node._depth === 0 || (node._depth == null && !node.mind.parentId)
        ? 44
        : node._depth === 1
        ? 36
        : 32
      : node.kind === "text"
      ? 24
      : node.kind === "note"
      ? 96
      : node.shape === "diamond"
      ? 84
      : 40;

    if (node.kind === "mind") {
      const depth = node._depth != null ? node._depth : mindDepth(node);
      const isRoot = !node.mind.parentId || depth === 0;
      const minW = isRoot ? 92 : depth === 1 ? 68 : 56;
      const raw = String(node.text == null ? "" : node.text);
      const paras = raw ? raw.split("\n") : [""];
      let natural = 0;
      paras.forEach(function (p) {
        natural = Math.max(natural, U.measure(p || " ", font));
      });
      let targetW = U.clamp(natural + pad.x * 2, minW, maxW);
      lines = U.wrap(raw, targetW - pad.x * 2, font);
      let contentW = 0;
      lines.forEach(function (line) {
        contentW = Math.max(contentW, U.measure(line, font));
      });
      targetW = U.clamp(Math.max(minW, contentW + pad.x * 2 + 1), minW, maxW);
      const lineH = Math.round((node.fontSize || 14) * 1.5);
      const textH = lines.length * lineH;
      const targetH = Math.max(minH, textH + pad.y * 2);
      const cx = node.x + node.w / 2;
      const cy = node.y + node.h / 2;
      node.w = Math.round(targetW);
      node.h = Math.round(targetH);
      node.x = Math.round(cx - node.w / 2);
      node.y = Math.round(cy - node.h / 2);
      node._lines = lines;
      node._lh = lineH;
      node._textH = textH;
      node._padX = pad.x;
      node._padY = pad.y;
      return node;
    }

    if (node.kind === "text") {
      const raw = String(node.text == null ? "" : node.text);
      const paras = raw ? raw.split("\n") : [""];
      let natural = 0;
      paras.forEach(function (p) {
        natural = Math.max(natural, U.measure(p || " ", font));
      });
      const targetW = U.clamp(Math.ceil(natural) + pad.x * 2 + 2, 28, maxW);
      lines = U.wrap(raw, targetW - pad.x * 2, font);
      const lineH = Math.round((node.fontSize || 14) * 1.5);
      let contentW = 0;
      lines.forEach(function (line) {
        contentW = Math.max(contentW, U.measure(line, font));
      });
      node.w = Math.round(U.clamp(contentW + pad.x * 2 + 2, 28, maxW));
      node.h = Math.round(Math.max(minH, lines.length * lineH + pad.y * 2));
      node._lines = lines;
      node._lh = lineH;
      node._textH = lines.length * lineH;
      node._padX = pad.x;
      node._padY = pad.y;
      return node;
    }

    if (node.kind === "note") {
      lines = U.wrap(node.text, maxW, font);
      const lineH = Math.round((node.fontSize || 14) * 1.55);
      const targetH = Math.max(minH, lines.length * lineH + pad.y * 2);
      node.h = Math.max(node.h, Math.round(targetH));
      node._lines = lines;
      node._lh = lineH;
      node._textH = lines.length * lineH;
      node._padX = pad.x;
      node._padY = pad.y;
      node.w = Math.max(node.w, 120);
      return node;
    }

    // shapes
    lines = node.text ? U.wrap(node.text, maxW, font) : [];
    const lineH = Math.round((node.fontSize || 14) * 1.5);
    const extra = node.shape === "diamond" ? 22 : node.shape === "ellipse" ? 8 : 0;
    neededH = lines.length ? lines.length * lineH + pad.y * 2 + extra : 0;
    if (neededH > node.h) node.h = Math.round(neededH);
    node.h = Math.max(node.h, minH);
    node._lines = lines;
    node._lh = lineH;
    node._textH = lines.length * lineH;
    node._padX = pad.x;
    node._padY = pad.y;
    return node;
  };

  L.fitAll = function () {
    DB.state.doc.nodes.forEach(function (node) {
      L.fitNode(node);
    });
  };

  L.hideDescendants = function (node) {
    const kids = DB.mindChildren(node);
    kids.forEach(function (child) {
      child._hidden = true;
      L.hideDescendants(child);
    });
  };

  L.measureSubtree = function (node, depth) {
    node._depth = depth;
    node._hidden = false;
    L.fitNode(node);
    if (node.mind.collapsed) {
      L.hideDescendants(node);
      node._subH = node.h;
      return node._subH;
    }
    const kids = DB.mindChildren(node);
    if (!kids.length) {
      node._subH = node.h;
      return node._subH;
    }
    const gap = depth === 0 ? 14 : 10;
    let total = 0;
    kids.forEach(function (child, i) {
      total += L.measureSubtree(child, depth + 1);
      if (i < kids.length - 1) total += gap;
    });
    node._subH = Math.max(node.h, total);
    return node._subH;
  };

  L.placeSubtree = function (node, top, depth, side) {
    node._hidden = false;
    node._depth = depth;
    if (node.mind.parentId) node.mind.side = side;
    node.y = Math.round(top + (node._subH - node.h) / 2);
    if (node.mind.collapsed) {
      L.hideDescendants(node);
      return;
    }
    const kids = DB.mindChildren(node);
    if (!kids.length) return;
    const gap = depth === 0 ? 14 : 10;
    const hgap = depth === 0 ? 58 : 44;
    let total = 0;
    kids.forEach(function (child, i) {
      total += child._subH || child.h;
      if (i < kids.length - 1) total += gap;
    });
    let cursor = node.y + node.h / 2 - total / 2;
    kids.forEach(function (child) {
      if (side === "right") {
        child.x = Math.round(node.x + node.w + hgap);
      } else {
        child.x = Math.round(node.x - child.w - hgap);
      }
      L.placeSubtree(child, cursor, depth + 1, side);
      cursor += (child._subH || child.h) + gap;
    });
  };

  L.layoutTree = function (root) {
    L.fitNode(root);
    const cx = root.x + root.w / 2;
    const cy = root.y + root.h / 2;
    root._depth = 0;
    root._hidden = false;
    root._subH = root.h;
    if (root.mind.collapsed) {
      L.hideDescendants(root);
      return;
    }
    const kids = DB.mindChildren(root);
    if (!kids.length) return;
    const sides = ["right", "left"];
    sides.forEach(function (side) {
      const group = kids.filter(function (k) {
        return (k.mind.side || "right") === side;
      });
      if (!group.length) return;
      let total = 0;
      group.forEach(function (child, i) {
        child.mind.side = side;
        total += L.measureSubtree(child, 1);
        if (i < group.length - 1) total += 14;
      });
      let top = cy - total / 2;
      group.forEach(function (child) {
        child.x = Math.round(
          side === "right" ? root.x + root.w + 58 : root.x - child.w - 58
        );
        L.placeSubtree(child, top, 1, side);
        top += (child._subH || child.h) + 14;
      });
    });
    // keep root center stable if its own size changed during fitting
    root.x = Math.round(cx - root.w / 2);
    root.y = Math.round(cy - root.h / 2);
  };

  L.normalize = function () {
    const ids = new Set(DB.state.doc.nodes.map(function (n) { return n.id; }));
    DB.state.doc.nodes.forEach(function (n) {
      if (n.kind !== "mind" || !n.mind) return;
      n._hidden = false;
      if (n.mind.parentId && !ids.has(n.mind.parentId)) {
        n.mind.parentId = null;
        n.mind.side = "right";
        n.mind.color = DB.colors().mindRootFill;
        n.mind.treeId = n.mind.treeId || U.uid("t");
      }
      if (!n.mind.color) {
        n.mind.color = n.mind.parentId
          ? DB.mindParent(n).mind.color || DB.BRANCH_COLORS[0]
          : DB.colors().mindRootFill;
      }
    });
  };

  L.all = function () {
    if (!DB.state.doc) return;
    L.normalize();
    L.fitAll();
    DB.state.doc.nodes.forEach(function (n) {
      n._hidden = false;
    });
    DB.mindTrees().forEach(function (root) {
      L.layoutTree(root);
    });
  };

  L.branchColor = function (node) {
    if (!node || !node.mind) return DB.colors().edge;
    return node.mind.color || DB.BRANCH_COLORS[0];
  };

  L.descendantCount = function (node) {
    return DB.mindDescendants(node).length;
  };
})();
