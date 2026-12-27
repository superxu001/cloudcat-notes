/* global window */
(function () {
  "use strict";

  const DB = window.DB;
  const U = DB.util;

  const R = (DB.router = {});

  const DIR = {
    t: { x: 0, y: -1 },
    r: { x: 1, y: 0 },
    b: { x: 0, y: 1 },
    l: { x: -1, y: 0 }
  };

  R.STUB = 20;

  function center(n) {
    return { x: n.x + n.w / 2, y: n.y + n.h / 2 };
  }

  R.center = center;

  R.anchorPoint = function (node, anchor) {
    switch (anchor) {
      case "t":
        return { x: node.x + node.w / 2, y: node.y };
      case "b":
        return { x: node.x + node.w / 2, y: node.y + node.h };
      case "l":
        return { x: node.x, y: node.y + node.h / 2 };
      case "r":
      default:
        return { x: node.x + node.w, y: node.y + node.h / 2 };
    }
  };

  R.autoSides = function (from, to) {
    const a = center(from);
    const b = center(to);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    if (Math.abs(dx) >= Math.abs(dy)) {
      if (dx >= 0) return ["r", "l"];
      return ["l", "r"];
    }
    if (dy >= 0) return ["b", "t"];
    return ["t", "b"];
  };

  R.opposite = function (side) {
    return side === "r" ? "l" : side === "l" ? "r" : side === "t" ? "b" : side === "b" ? "t" : side;
  };

  R.resolveSides = function (from, to, fromAnchor, toAnchor) {
    const auto = R.autoSides(from, to);
    let s = fromAnchor && fromAnchor !== "auto" ? fromAnchor : null;
    let e = toAnchor && toAnchor !== "auto" ? toAnchor : null;
    if (!s && !e) return auto;
    // 明确从某个连接点出发时，直接对到目标的对侧连接点，避免被强行改成垂直侧而多出无意义的弯折
    if (s && !e) return [s, R.opposite(s)];
    if (!s && e) return [R.opposite(e), e];
    return [s, e];
  };

  function dedupe(points) {
    const out = [];
    points.forEach(function (p) {
      const q = { x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100 };
      const last = out[out.length - 1];
      if (!last || Math.abs(last.x - q.x) > 0.01 || Math.abs(last.y - q.y) > 0.01) {
        out.push(q);
      }
    });
    return out;
  }

  function roundedPath(points, radius) {
    if (!points.length) return "";
    if (points.length === 1) return "M" + points[0].x + "," + points[0].y;
    let d = "M" + points[0].x + "," + points[0].y;
    for (let i = 1; i < points.length - 1; i++) {
      const prev = points[i - 1];
      const cur = points[i];
      const next = points[i + 1];
      const v1 = { x: prev.x - cur.x, y: prev.y - cur.y };
      const v2 = { x: next.x - cur.x, y: next.y - cur.y };
      const l1 = Math.hypot(v1.x, v1.y) || 1;
      const l2 = Math.hypot(v2.x, v2.y) || 1;
      if (Math.abs(v1.x * v2.y - v1.y * v2.x) < 0.01) {
        d += " L" + cur.x + "," + cur.y;
        continue;
      }
      const r = Math.min(radius, l1 / 2, l2 / 2);
      const a = { x: cur.x + (v1.x / l1) * r, y: cur.y + (v1.y / l1) * r };
      const b = { x: cur.x + (v2.x / l2) * r, y: cur.y + (v2.y / l2) * r };
      d += " L" + a.x + "," + a.y + " Q" + cur.x + "," + cur.y + " " + b.x + "," + b.y;
    }
    const last = points[points.length - 1];
    d += " L" + last.x + "," + last.y;
    return d;
  }

  function polylinePoint(points, ratio) {
    let total = 0;
    const segs = [];
    for (let i = 0; i < points.length - 1; i++) {
      const len = Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y);
      segs.push(len);
      total += len;
    }
    if (!total) {
      return { x: points[0].x, y: points[0].y, angle: 0 };
    }
    let dist = total * ratio;
    for (let i = 0; i < segs.length; i++) {
      if (dist <= segs[i] || i === segs.length - 1) {
        const t = segs[i] ? dist / segs[i] : 0;
        const a = points[i];
        const b = points[i + 1];
        return {
          x: a.x + (b.x - a.x) * t,
          y: a.y + (b.y - a.y) * t,
          angle: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI
        };
      }
      dist -= segs[i];
    }
    return { x: points[points.length - 1].x, y: points[points.length - 1].y, angle: 0 };
  }

  function ortho(points) {
    return { points: dedupe(points), curved: true };
  }

  function routeOrtho(start, end, sSide, eSide) {
    const sd = DIR[sSide];
    const ed = DIR[eSide];
    const stub = R.STUB;
    const p1 = { x: start.x + sd.x * stub, y: start.y + sd.y * stub };
    const p2 = { x: end.x + ed.x * stub, y: end.y + ed.y * stub };
    const sHoriz = sSide === "l" || sSide === "r";
    const eHoriz = eSide === "l" || eSide === "r";
    const pts = [{ x: start.x, y: start.y }, p1];

    if (sHoriz && eHoriz) {
      const facing =
        (sSide === "r" && eSide === "l" && p1.x <= p2.x) ||
        (sSide === "l" && eSide === "r" && p1.x >= p2.x);
      // 对侧端口且高度基本在同一行（中心差 ≤ 28px）时直接一条直线，不做 Z 字弯折
      if (facing && Math.abs(start.y - end.y) <= 28 && Math.abs(p1.x - p2.x) > 0.5) {
        return dedupe([start, end]);
      }
      if (Math.abs(p1.y - p2.y) < 0.5) {
        pts.push(p2);
      } else if (facing) {
        const midX = (p1.x + p2.x) / 2;
        pts.push({ x: midX, y: p1.y }, { x: midX, y: p2.y }, p2);
      } else {
        const midY = (p1.y + p2.y) / 2;
        pts.push({ x: p1.x, y: midY }, { x: p2.x, y: midY }, p2);
      }
    } else if (!sHoriz && !eHoriz) {
      const facing =
        (sSide === "b" && eSide === "t" && p1.y <= p2.y) ||
        (sSide === "t" && eSide === "b" && p1.y >= p2.y);
      // 上下对侧端口且水平基本对齐时直接一条直线
      if (facing && Math.abs(start.x - end.x) <= 28 && Math.abs(p1.y - p2.y) > 0.5) {
        return dedupe([start, end]);
      }
      if (Math.abs(p1.x - p2.x) < 0.5) {
        pts.push(p2);
      } else if (facing) {
        const midY = (p1.y + p2.y) / 2;
        pts.push({ x: p1.x, y: midY }, { x: p2.x, y: midY }, p2);
      } else {
        const midX = (p1.x + p2.x) / 2;
        pts.push({ x: midX, y: p1.y }, { x: midX, y: p2.y }, p2);
      }
    } else if (sHoriz) {
      pts.push({ x: p2.x, y: p1.y }, p2);
    } else {
      pts.push({ x: p1.x, y: p2.y }, p2);
    }
    pts.push({ x: end.x, y: end.y });
    return dedupe(pts);
  }

  function bezier(points) {
    const a = points[0];
    const b = points[points.length - 1];
    return { points: [a, b], curved: false };
  }

  R.routeEdge = function (edge) {
    const from = DB.getNode(edge.from.node);
    const to = DB.getNode(edge.to.node);
    if (!from || !to) return null;
    const sides = R.resolveSides(from, to, edge.from.anchor, edge.to.anchor);
    const sSide = sides[0];
    const eSide = sides[1];
    const start = R.anchorPoint(from, sSide);
    const end = R.anchorPoint(to, eSide);

    let points;
    let d;
    let mid;
    let sDir;
    let eDir;

    if (edge.type === "mind") {
      const a = R.mindLink(from, to);
      return a;
    }

    if (edge.type === "curve") {
      const dist = Math.max(36, Math.hypot(end.x - start.x, end.y - start.y) * 0.38);
      const c1 = { x: start.x + DIR[sSide].x * dist, y: start.y + DIR[sSide].y * dist };
      const c2 = { x: end.x + DIR[eSide].x * dist, y: end.y + DIR[eSide].y * dist };
      d =
        "M" + start.x + "," + start.y +
        " C" + c1.x + "," + c1.y + " " + c2.x + "," + c2.y + " " + end.x + "," + end.y;
      points = [start, c1, c2, end];
      const t = 0.5;
      mid = {
        x: Math.pow(1 - t, 3) * start.x + 3 * Math.pow(1 - t, 2) * t * c1.x + 3 * (1 - t) * t * t * c2.x + Math.pow(t, 3) * end.x,
        y: Math.pow(1 - t, 3) * start.y + 3 * Math.pow(1 - t, 2) * t * c1.y + 3 * (1 - t) * t * t * c2.y + Math.pow(t, 3) * end.y,
        angle: 0
      };
      sDir = DIR[sSide];
      eDir = DIR[eSide];
      return { d: d, points: points, start: start, end: end, mid: mid, sSide: sSide, eSide: eSide, sDir: sDir, eDir: eDir, curved: true };
    }

    if (edge.type === "straight") {
      points = [start, end];
      d = "M" + start.x + "," + start.y + " L" + end.x + "," + end.y;
      mid = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2, angle: 0 };
    } else {
      points = routeOrtho(start, end, sSide, eSide);
      d = roundedPath(points, 8);
      mid = polylinePoint(points, 0.5);
    }

    const prev = points[points.length - 2] || start;
    const next = points[1] || end;
    sDir = { x: start.x - next.x, y: start.y - next.y };
    eDir = { x: end.x - prev.x, y: end.y - prev.y };
    return {
      d: d,
      points: points,
      start: start,
      end: end,
      mid: mid,
      sSide: sSide,
      eSide: eSide,
      sDir: sDir,
      eDir: eDir,
      curved: edge.type === "curve"
    };
  };

  R.mindLink = function (parent, child) {
    const side = child.mind && child.mind.side === "left" ? "left" : "right";
    const start = side === "left"
      ? { x: parent.x, y: parent.y + parent.h / 2 }
      : { x: parent.x + parent.w, y: parent.y + parent.h / 2 };
    const end = side === "left"
      ? { x: child.x + child.w, y: child.y + child.h / 2 }
      : { x: child.x, y: child.y + child.h / 2 };
    const dx = Math.max(24, Math.abs(end.x - start.x) * 0.45 + 12);
    const c1 = { x: start.x + (side === "left" ? -dx : dx), y: start.y };
    const c2 = { x: end.x + (side === "left" ? dx * 0.35 : -dx * 0.35), y: end.y };
    const d =
      "M" + start.x + "," + start.y +
      " C" + c1.x + "," + c1.y + " " + c2.x + "," + c2.y + " " + end.x + "," + end.y;
    const t = 0.5;
    const mid = {
      x: Math.pow(1 - t, 3) * start.x + 3 * Math.pow(1 - t, 2) * t * c1.x + 3 * (1 - t) * t * t * c2.x + Math.pow(t, 3) * end.x,
      y: Math.pow(1 - t, 3) * start.y + 3 * Math.pow(1 - t, 2) * t * c1.y + 3 * (1 - t) * t * t * c2.y + Math.pow(t, 3) * end.y,
      angle: 0
    };
    return {
      d: d,
      points: [start, c1, c2, end],
      start: start,
      end: end,
      mid: mid,
      sSide: side === "left" ? "l" : "r",
      eSide: side === "left" ? "r" : "l",
      sDir: { x: side === "left" ? -1 : 1, y: 0 },
      eDir: { x: side === "left" ? 1 : -1, y: 0 },
      curved: true,
      mind: true,
      side: side
    };
  };

  R.arrow = function (tip, dir, size) {
    const len = Math.hypot(dir.x, dir.y) || 1;
    const ux = dir.x / len;
    const uy = dir.y / len;
    const s = size || 9;
    const base = { x: tip.x - ux * s, y: tip.y - uy * s };
    const px = -uy * s * 0.58;
    const py = ux * s * 0.58;
    return [
      { x: tip.x, y: tip.y },
      { x: base.x + px, y: base.y + py },
      { x: base.x - px, y: base.y - py }
    ];
  };

  R.arrowPath = function (tip, dir, size) {
    const pts = R.arrow(tip, dir, size);
    return "M" + pts[0].x + "," + pts[0].y + " L" + pts[1].x + "," + pts[1].y + " L" + pts[2].x + "," + pts[2].y + " Z";
  };

  R.hitPath = function (d) {
    return d;
  };
})();
