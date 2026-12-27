/* global window, document */
(function () {
  "use strict";

  const DB = (window.DB = window.DB || {});
  const U = (DB.util = {});
  const FONT_STACK =
    '"Inter", -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
  U.FONT_STACK = FONT_STACK;

  U.uid = function (prefix) {
    return (
      (prefix || "n") +
      Math.random().toString(36).slice(2, 8) +
      Date.now().toString(36).slice(-4)
    );
  };

  U.clamp = function (v, min, max) {
    return Math.min(max, Math.max(min, v));
  };

  U.round = function (v, digits) {
    const m = Math.pow(10, digits || 0);
    return Math.round(v * m) / m;
  };

  U.clone = function (value) {
    return JSON.parse(JSON.stringify(value));
  };

  U.escape = function (value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  };

  U.debounce = function (fn, wait) {
    let timer = null;
    const wrapped = function () {
      const args = arguments;
      const ctx = this;
      clearTimeout(timer);
      timer = setTimeout(function () {
        fn.apply(ctx, args);
      }, wait);
    };
    wrapped.cancel = function () {
      clearTimeout(timer);
    };
    wrapped.flush = function () {
      clearTimeout(timer);
      fn();
    };
    return wrapped;
  };

  U.throttle = function (fn, wait) {
    let last = 0;
    let timer = null;
    return function () {
      const now = Date.now();
      const args = arguments;
      const ctx = this;
      const remain = wait - (now - last);
      if (remain <= 0) {
        last = now;
        fn.apply(ctx, args);
      } else if (!timer) {
        timer = setTimeout(function () {
          timer = null;
          last = Date.now();
          fn.apply(ctx, args);
        }, remain);
      }
    };
  };

  U.fontString = function (node) {
    const weight = node.fontWeight || 400;
    const size = node.fontSize || 14;
    return weight + " " + size + "px " + FONT_STACK;
  };

  let measureCtx = null;
  U.measure = function (text, font) {
    if (!measureCtx) {
      const c = document.createElement("canvas");
      measureCtx = c.getContext("2d");
    }
    measureCtx.font = font;
    return measureCtx.measureText(text).width;
  };

  /** Wrap text to maxWidth, preserving explicit newlines and preferring word breaks. */
  U.wrap = function (text, maxWidth, font) {
    const raw = String(text == null ? "" : text);
    const lines = [];
    const paragraphs = raw.split("\n");
    const width = Math.max(12, maxWidth);

    for (let p = 0; p < paragraphs.length; p++) {
      const para = paragraphs[p];
      if (para === "") {
        lines.push("");
        continue;
      }
      let line = "";
      let lastSpace = -1;
      for (let i = 0; i < para.length; i++) {
        const ch = para[i];
        const test = line + ch;
        if (line !== "" && U.measure(test, font) > width) {
          if (lastSpace > 2 && ch !== " ") {
            lines.push(line.slice(0, lastSpace));
            line = line.slice(lastSpace + 1) + ch;
          } else {
            lines.push(line);
            line = ch === " " ? "" : ch;
          }
          lastSpace = -1;
          if (line) {
            for (let j = line.length - 1; j >= 0; j--) {
              if (line[j] === " ") {
                lastSpace = j;
                break;
              }
            }
          }
        } else {
          line = test;
          if (ch === " ") lastSpace = line.length - 1;
        }
      }
      lines.push(line);
    }
    return lines.length ? lines : [""];
  };

  U.tint = function (hex, alpha) {
    const h = String(hex || "#3370ff").replace("#", "");
    const full = h.length === 3 ? h[0] + h[0] + h[1] + h[1] + h[2] + h[2] : h;
    const r = parseInt(full.slice(0, 2), 16) || 0;
    const g = parseInt(full.slice(2, 4), 16) || 0;
    const b = parseInt(full.slice(4, 6), 16) || 0;
    return "rgba(" + r + "," + g + "," + b + "," + alpha + ")";
  };

  U.mix = function (hexA, hexB, t) {
    function parse(h) {
      h = String(h || "#000").replace("#", "");
      if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
      return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
    }
    const a = parse(hexA);
    const b = parse(hexB);
    const c = a.map(function (v, i) {
      return Math.round(v + (b[i] - v) * t);
    });
    return "#" + c.map(function (v) {
      return v.toString(16).padStart(2, "0");
    }).join("");
  };

  U.toWorld = function (pt, view) {
    return { x: (pt.x - view.x) / view.scale, y: (pt.y - view.y) / view.scale };
  };

  U.toScreen = function (pt, view) {
    return { x: pt.x * view.scale + view.x, y: pt.y * view.scale + view.y };
  };

  U.rectsIntersect = function (a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  };

  U.pointInRect = function (p, r) {
    return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
  };

  U.bboxOfNodes = function (nodes) {
    if (!nodes || !nodes.length) return null;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    nodes.forEach(function (n) {
      minX = Math.min(minX, n.x);
      minY = Math.min(minY, n.y);
      maxX = Math.max(maxX, n.x + n.w);
      maxY = Math.max(maxY, n.y + n.h);
    });
    return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
  };

  U.unionRect = function (a, b) {
    if (!a) return b;
    if (!b) return a;
    const x = Math.min(a.x, b.x);
    const y = Math.min(a.y, b.y);
    return {
      x: x,
      y: y,
      w: Math.max(a.x + a.w, b.x + b.w) - x,
      h: Math.max(a.y + a.h, b.y + b.h) - y,
    };
  };

  U.padRect = function (r, pad) {
    return { x: r.x - pad, y: r.y - pad, w: r.w + pad * 2, h: r.h + pad * 2 };
  };

  U.download = function (filename, content, mime) {
    const blob = content instanceof Blob ? content : new Blob([content], { type: mime || "application/octet-stream" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 2000);
  };

  U.safeFilename = function (name) {
    return String(name || "board").replace(/[\\/:*?"<>|]+/g, "-").trim() || "board";
  };

  U.clipboardWrite = function (text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).catch(function () {});
    }
    return Promise.resolve();
  };

  U.isEditable = function (el) {
    if (!el) return false;
    const tag = el.tagName ? el.tagName.toLowerCase() : "";
    return tag === "input" || tag === "textarea" || tag === "select" || el.isContentEditable;
  };

  U.formatKey = function (e) {
    const parts = [];
    if (e.metaKey) parts.push("⌘");
    if (e.ctrlKey && !e.metaKey) parts.push("Ctrl");
    if (e.altKey) parts.push("⌥");
    if (e.shiftKey) parts.push("⇧");
    let key = e.key;
    if (key === " ") key = "Space";
    else if (key.length === 1) key = key.toUpperCase();
    if (!["Meta", "Control", "Alt", "Shift"].includes(key)) parts.push(key);
    return parts.join("");
  };

  U.raf = (function () {
    let queued = false;
    const list = [];
    function run() {
      queued = false;
      const jobs = list.slice();
      list.length = 0;
      jobs.forEach(function (fn) {
        try {
          fn();
        } catch (err) {
          console.error(err);
        }
      });
    }
    return function (fn) {
      list.push(fn);
      if (!queued) {
        queued = true;
        requestAnimationFrame(run);
      }
    };
  })();

  /* ------------------------------------------------------------------ icons */

  const ICONS = {
    select:
      '<path d="M5.6 3.8 18.8 12l-6 1.9-2.7 5.8z" fill="currentColor" stroke="none"/>',
    hand:
      '<path d="M8.2 12V7.4a1.55 1.55 0 1 1 3.1 0V11"/><path d="M11.3 10.6V6.1a1.55 1.55 0 1 1 3.1 0V11"/><path d="M14.4 10.8V7.2a1.55 1.55 0 1 1 3.1 0V14c0 4-2.6 7-6.6 7-2.6 0-4.2-1.1-5.6-3.1l-2.2-3.2a1.8 1.8 0 0 1 2.8-2.2L8.2 15"/>',
    shapes:
      '<rect x="3.2" y="3.2" width="9" height="9" rx="2.4"/><circle cx="16.6" cy="16.6" r="4.4"/>',
    connector:
      '<circle cx="5.2" cy="5.2" r="2.1"/><circle cx="18.8" cy="18.8" r="2.1"/><path d="M7.3 7.1c4.8-.2 2.6 9.4 9.4 9.6"/>',
    text: '<path d="M5 5.2h14M12 5.2v13.6M8.8 18.8h6.4"/>',
    sticky:
      '<path d="M4.6 4.6h14.8v9.6l-5.2 5.2H4.6z"/><path d="M14.2 19.4v-5.2h5.2"/>',
    mind:
      '<rect x="2.8" y="9.4" width="6.4" height="5.2" rx="2.6"/><rect x="14.8" y="2.8" width="6.4" height="4.6" rx="2.3"/><rect x="14.8" y="16.6" width="6.4" height="4.6" rx="2.3"/><path d="M9.2 12h2.9v-7h2.7M12.1 12v7h2.7"/>',
    undo: '<path d="M9.2 14.2 3.8 9l5.4-5.2"/><path d="M3.8 9h9.9a6.2 6.2 0 0 1 0 12.4h-3"/>',
    redo: '<path d="m14.8 14.2 5.4-5.2-5.4-5.2"/><path d="M20.2 9h-9.9a6.2 6.2 0 0 0 0 12.4h3"/>',
    plus: '<path d="M12 5.5v13M5.5 12h13"/>',
    minus: '<path d="M5.5 12h13"/>',
    fit: '<path d="M4 9.2V4h5.2M14.8 4H20v5.2M20 14.8V20h-5.2M9.2 20H4v-5.2"/>',
    grid:
      '<path d="M5 5h.01M12 5h.01M19 5h.01M5 12h.01M12 12h.01M19 12h.01M5 19h.01M12 19h.01M19 19h.01" stroke-width="2.6"/>',
    sun:
      '<circle cx="12" cy="12" r="4.1"/><path d="M12 2.4v2.1M12 19.5v2.1M4.2 4.2l1.5 1.5M18.3 18.3l1.5 1.5M2.4 12h2.1M19.5 12h2.1M4.2 19.8l1.5-1.5M18.3 5.7l1.5-1.5"/>',
    moon: '<path d="M20.6 13.4A8.8 8.8 0 1 1 10.6 3.4a7 7 0 0 0 10 10z"/>',
    download:
      '<path d="M12 3.5v12M7.2 10.8 12 15.6l4.8-4.8M4.5 20.5h15"/>',
    upload:
      '<path d="M12 15.5v-12M7.2 8.2 12 3.4l4.8 4.8M4.5 20.5h15"/>',
    help:
      '<circle cx="12" cy="12" r="9"/><path d="M9.6 9.2a2.5 2.5 0 1 1 3.5 2.3c-.8.4-1.1 1-1.1 2"/><path d="M12 17.1h.01" stroke-width="2.4"/>',
    trash:
      '<path d="M4.2 6.8h15.6M9.4 6.8V3.9h5.2v2.9M6.3 6.8l.9 13.3h9.6l.9-13.3"/><path d="M10 10.5v6M14 10.5v6"/>',
    copy:
      '<rect x="8.8" y="8.8" width="11.4" height="11.4" rx="2.2"/><path d="M5.5 15.2H4.8A1.8 1.8 0 0 1 3 13.4V4.8A1.8 1.8 0 0 1 4.8 3h8.6a1.8 1.8 0 0 1 1.8 1.8v.7"/>',
    duplicate:
      '<rect x="8.8" y="8.8" width="11.4" height="11.4" rx="2.2"/><path d="M5.5 15.2H4.8A1.8 1.8 0 0 1 3 13.4V4.8A1.8 1.8 0 0 1 4.8 3h8.6a1.8 1.8 0 0 1 1.8 1.8v.7"/>',
    front:
      '<rect x="3.4" y="7.6" width="12.2" height="12.2" rx="2.2"/><path d="M8.4 3.4h10.2a2 2 0 0 1 2 2v10.2"/>',
    back:
      '<rect x="8.4" y="8.4" width="12.2" height="12.2" rx="2.2"/><path d="M15.6 3.4H5.4a2 2 0 0 0-2 2v10.2"/>',
    bold:
      '<path d="M7.4 4.2h5.8a4 4 0 0 1 0 8H7.4zM7.4 12.2h6.6a4 4 0 0 1 0 8H7.4z" stroke-width="1.6"/>',
    "align-left": '<path d="M4 6h16M4 12h10M4 18h13"/>',
    "align-center": '<path d="M4 6h16M7 12h10M5.5 18h13"/>',
    "align-right": '<path d="M4 6h16M10 12h10M7 18h13"/>',
    "align-top": '<path d="M6 4v16M12 4v10M18 4v13"/>',
    "align-middle": '<path d="M6 4v16M12 7v10M18 5.5v13"/>',
    "align-bottom": '<path d="M6 4v16M12 10v10M18 7v13"/>',
    close: '<path d="M6 6l12 12M18 6 6 18"/>',
    check: '<path d="M4.8 12.6 9.6 17.4 19.2 7.8"/>',
    link:
      '<path d="M10.2 13.8a4 4 0 0 0 5.7 0l2.6-2.6a4 4 0 0 0-5.7-5.7l-1.5 1.5"/><path d="M13.8 10.2a4 4 0 0 0-5.7 0l-2.6 2.6a4 4 0 0 0 5.7 5.7l1.5-1.5"/>',
    more:
      '<path d="M12 5.4h.01M12 12h.01M12 18.6h.01" stroke-width="2.6"/>',
    "chevron-down": '<path d="M6 9.2l6 6 6-6"/>',
    "chevron-right": '<path d="M9.2 6l6 6-6 6"/>',
    "arrow-left": '<path d="M19 12H5M11 6l-6 6 6 6"/>',
    "arrow-right": '<path d="M5 12h14M13 6l6 6-6 6"/>',
    expand: '<path d="M9 3.8H3.8V9M15 3.8h5.2V9M20.2 15v5.2H15M9 20.2H3.8V15"/>',
    collapse: '<path d="M3.8 9H9V3.8M20.2 9H15V3.8M15 20.2V15h5.2M9 20.2V15H3.8"/>',
    branch:
      '<circle cx="6" cy="6" r="2.2"/><circle cx="18" cy="12" r="2.2"/><circle cx="6" cy="18" r="2.2"/><path d="M8.2 6h3.3a2 2 0 0 1 2 2v2a2 2 0 0 0 2 2M8.2 18h3.3a2 2 0 0 0 2-2v-2"/>',
    template:
      '<rect x="3.2" y="3.2" width="7.4" height="7.4" rx="2"/><rect x="13.4" y="3.2" width="7.4" height="7.4" rx="2"/><rect x="3.2" y="13.4" width="7.4" height="7.4" rx="2"/><path d="M17.1 13.6v6.6M13.8 16.9h6.6"/>',
    pointer:
      '<path d="M5.6 3.8 18.8 12l-6 1.9-2.7 5.8z" fill="currentColor" stroke="none"/>',
    moonDot: '<path d="M20.6 13.4A8.8 8.8 0 1 1 10.6 3.4a7 7 0 0 0 10 10z"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01" stroke-width="2"/>',
    eye: '<path d="M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12s-3.5 6.5-9.5 6.5S2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.6"/>',
    lock: '<rect x="4.5" y="10" width="15" height="10" rx="2.2"/><path d="M8 10V7.6a4 4 0 0 1 8 0V10"/>',
    minusSquare: '<rect x="3.5" y="3.5" width="17" height="17" rx="4"/><path d="M8 12h8"/>',
    plusSquare: '<rect x="3.5" y="3.5" width="17" height="17" rx="4"/><path d="M12 8v8M8 12h8"/>',
    corner: '<path d="M4 4v9a3 3 0 0 0 3 3h13"/><path d="M4 4h7M20 16v4"/>',
    dotgrid:
      '<path d="M5 5h.01M12 5h.01M19 5h.01M5 12h.01M12 12h.01M19 12h.01M5 19h.01M12 19h.01M19 19h.01" stroke-width="2.6"/>',
    linegrid:
      '<path d="M4 4h16v16H4zM4 9.3h16M4 14.6h16M9.3 4v16M14.6 4v16"/>',
    blank: '<rect x="3.5" y="3.5" width="17" height="17" rx="3.5"/>',
  };

  U.icon = function (name, extraClass) {
    const inner = ICONS[name] || ICONS.info;
    return (
      '<svg class="ico ' +
      (extraClass || "") +
      '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      inner +
      "</svg>"
    );
  };

  U.hasIcon = function (name) {
    return !!ICONS[name];
  };

  /* --------------------------------------------------------- shape previews */

  /* Feishu-like shape geometry shared by canvas renderer and shape panel preview */
  U.shapePath = function (shape, w, h) {
    const k = Math.min(26, w * 0.18);
    const kt = Math.min(22, h * 0.22);
    const r = Math.min(14, w / 2, h / 2);
    const rr = function (x, y, ww, hh, rad) {
      rad = Math.min(rad, ww / 2, hh / 2);
      return "M" + (x + rad) + "," + y + " H" + (x + ww - rad) + " Q" + (x + ww) + "," + y + " " + (x + ww) + "," + (y + rad) +
        " V" + (y + hh - rad) + " Q" + (x + ww) + "," + (y + hh) + " " + (x + ww - rad) + "," + (y + hh) +
        " H" + (x + rad) + " Q" + x + "," + (y + hh) + " " + x + "," + (y + hh - rad) +
        " V" + (y + rad) + " Q" + x + "," + y + " " + (x + rad) + "," + y + " Z";
    };
    switch (shape) {
      case "roundRect": case "start": return rr(0, 0, w, h, shape === "start" ? h / 2 : r);
      case "rect": return rr(0, 0, w, h, 8);
      case "diamond": return "M" + w / 2 + ",0 L" + w + "," + h / 2 + " L" + w / 2 + "," + h + " L0," + h / 2 + " Z";
      case "parallelogram": return "M" + k + ",0 L" + w + ",0 L" + (w - k) + "," + h + " L0," + h + " Z";
      case "trapezoid": return "M" + k + ",0 L" + (w - k) + ",0 L" + w + "," + h + " L0," + h + " Z";
      case "pentagon": return "M" + w * 0.5 + ",0 L" + w + "," + h * 0.36 + " L" + w * 0.82 + "," + h + " L" + w * 0.18 + "," + h + " L0," + h * 0.36 + " Z";
      case "hexagon": return "M" + k + ",0 L" + (w - k) + ",0 L" + w + "," + h / 2 + " L" + (w - k) + "," + h + " L" + k + "," + h + " L0," + h / 2 + " Z";
      case "octagon": { const c = Math.min(22, w * 0.18, h * 0.28); return "M" + c + ",0 L" + (w - c) + ",0 L" + w + "," + c + " L" + w + "," + (h - c) + " L" + (w - c) + "," + h + " L" + c + "," + h + " L0," + (h - c) + " L0," + c + " Z"; }
      case "star": {
        const cx = w / 2, cy = h / 2, ro = Math.min(w, h) / 2, ri = ro * 0.42, pts = [];
        for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5; const rad = i % 2 ? ri : ro; pts.push((cx + Math.cos(a) * rad).toFixed(1) + "," + (cy + Math.sin(a) * rad).toFixed(1)); }
        return "M" + pts.join(" L") + " Z";
      }
      case "cross": {
        const tx = w * 0.32, ty = h * 0.32, x1 = (w - tx) / 2, x2 = x1 + tx, y1 = (h - ty) / 2, y2 = y1 + ty;
        return "M" + x1 + ",0 L" + x2 + ",0 L" + x2 + "," + y1 + " L" + w + "," + y1 + " L" + w + "," + y2 + " L" + x2 + "," + y2 + " L" + x2 + "," + h + " L" + x1 + "," + h + " L" + x1 + "," + y2 + " L0," + y2 + " L0," + y1 + " L" + x1 + "," + y1 + " Z";
      }
      case "cloud": {
        const cx = w / 2, cy = h * 0.56, s = Math.min(w, h);
        return "M" + w * 0.22 + "," + h * 0.82 + " C" + w * 0.04 + "," + h * 0.82 + " " + w * 0.03 + "," + h * 0.5 + " " + w * 0.2 + "," + h * 0.47 +
          " C" + w * 0.16 + "," + h * 0.22 + " " + w * 0.42 + "," + h * 0.08 + " " + w * 0.54 + "," + h * 0.26 +
          " C" + w * 0.68 + "," + h * 0.02 + " " + w * 0.95 + "," + h * 0.22 + " " + w * 0.82 + "," + h * 0.46 +
          " C" + w * 0.99 + "," + h * 0.52 + " " + w * 0.94 + "," + h * 0.82 + " " + w * 0.76 + "," + h * 0.82 + " Z";
      }
      case "cylinder": {
        const ry = Math.min(12, h * 0.16);
        return "M0," + ry + " A" + w / 2 + "," + ry + " 0 0 1 " + w + "," + ry + " L" + w + "," + (h - ry) + " A" + w / 2 + "," + ry + " 0 0 1 0," + (h - ry) + " Z";
      }
      case "doc": {
        const wave = Math.min(14, h * 0.16);
        return "M0,0 L" + w + ",0 L" + w + "," + (h - wave) + " C" + w * 0.66 + "," + (h + wave * 0.5) + " " + w * 0.33 + "," + (h - wave * 2) + " 0," + (h - wave) + " Z";
      }
      case "card": {
        const c = Math.min(22, h * 0.34);
        return "M" + c + ",0 L" + (w - c) + ",0 L" + w + "," + c + " L" + w + "," + h + " L0," + h + " L0," + c + " Z";
      }
      case "cube": {
        const d = Math.min(18, h * 0.24, w * 0.12);
        return "M0," + d + " L" + (w - d) + ",0 L" + w + "," + d + " L" + w + "," + (h - d) + " L" + d + "," + h + " L0," + (h - d) + " Z";
      }
      case "triangle": return "M" + w / 2 + ",0 L" + w + "," + h + " L0," + h + " Z";
      case "rightTriangle": return "M0,0 L0," + h + " L" + w + "," + h + " Z";
      case "arrowRight": {
        const sh = h * 0.26, hx = w - Math.min(w * 0.3, h * 0.62);
        return "M0," + (h / 2 - sh) + " L" + hx + "," + (h / 2 - sh) + " L" + hx + ",0 L" + w + "," + h / 2 + " L" + hx + "," + h + " L" + hx + "," + (h / 2 + sh) + " L0," + (h / 2 + sh) + " Z";
      }
      case "arrowLeft": {
        const sh = h * 0.26, hx = Math.min(w * 0.3, h * 0.62);
        return "M" + w + "," + (h / 2 - sh) + " L" + hx + "," + (h / 2 - sh) + " L" + hx + ",0 L0," + h / 2 + " L" + hx + "," + h + " L" + hx + "," + (h / 2 + sh) + " L" + w + "," + (h / 2 + sh) + " Z";
      }
      case "arrowDouble": {
        const sh = h * 0.24, hx = Math.min(w * 0.24, h * 0.56);
        return "M" + hx + "," + (h / 2 - sh) + " L" + (w - hx) + "," + (h / 2 - sh) + " L" + (w - hx) + ",0 L" + w + "," + h / 2 + " L" + (w - hx) + "," + h + " L" + (w - hx) + "," + (h / 2 + sh) + " L" + hx + "," + (h / 2 + sh) + " L" + hx + "," + h + " L0," + h / 2 + " L" + hx + ",0 Z";
      }
      case "chevron": {
        const c = Math.min(24, w * 0.2);
        return "M0,0 L" + (w - c) + ",0 L" + w + "," + h / 2 + " L" + (w - c) + "," + h + " L0," + h + " L" + c + "," + h / 2 + " Z";
      }
      case "teardrop": return "M" + w * 0.5 + ",0 C" + w * 0.72 + "," + h * 0.26 + " " + w + "," + h * 0.5 + " " + w + "," + h * 0.68 + " A" + w * 0.5 + "," + h * 0.32 + " 0 1 1 0," + h * 0.68 + " C0," + h * 0.5 + " " + w * 0.28 + "," + h * 0.26 + " " + w * 0.5 + ",0 Z";
      case "delay": return "M0,0 L" + (w - h / 2) + ",0 A" + h / 2 + "," + h / 2 + " 0 0 1 " + (w - h / 2) + "," + h + " L0," + h + " Z";
      case "manualInput": return "M0," + h * 0.26 + " L" + w + ",0 L" + w + "," + h + " L0," + h + " Z";
      case "process": return rr(0, 0, w, h, Math.min(12, w * 0.08, h * 0.2));
      case "dataIO": return "M" + k + ",0 L" + w + ",0 L" + (w - k) + "," + h + " L0," + h + " Z";
      case "directData": {
        const rx = Math.min(20, w * 0.16, h / 2);
        return "M" + rx + ",0 L" + (w - rx) + ",0 A" + rx + "," + h / 2 + " 0 0 1 " + (w - rx) + "," + h +
          " L" + rx + "," + h + " A" + rx + "," + h / 2 + " 0 0 1 " + rx + ",0 Z";
      }
      case "manualOperation": return "M0,0 L" + w + ",0 L" + (w - k) + "," + h + " L" + k + "," + h + " Z";
      case "preparation": return "M" + k + ",0 L" + (w - k) + ",0 L" + w + "," + h / 2 + " L" + (w - k) + "," + h + " L" + k + "," + h + " L0," + h / 2 + " Z";
      case "offPage": return "M0,0 L" + w + ",0 L" + w + "," + (h * 0.62) + " L" + w / 2 + "," + h + " L0," + (h * 0.62) + " Z";
      case "onPage": return "M0," + h / 2 + " A" + w / 2 + "," + h / 2 + " 0 1 1 " + w + "," + h / 2 + " A" + w / 2 + "," + h / 2 + " 0 1 1 0," + h / 2 + " Z";
      case "or": return "M0," + h * 0.46 + " A" + w / 2 + "," + h * 0.46 + " 0 1 1 " + w + "," + h * 0.46 + " A" + w / 2 + "," + h * 0.46 + " 0 1 1 0," + h * 0.46 + " Z";
      case "merge": return "M0,0 L" + w + ",0 L" + w / 2 + "," + h + " Z";
      case "summing": return "M0," + h / 2 + " A" + w / 2 + "," + h / 2 + " 0 1 1 " + w + "," + h / 2 + " A" + w / 2 + "," + h / 2 + " 0 1 1 0," + h / 2 + " Z";
      case "internalStorage": return rr(0, 0, w, h, 6);
      case "display": { const dk = Math.min(20, w * 0.16); return "M" + dk + ",0 H" + w + " V" + h + " H" + dk + " Q0," + h + " 0," + h / 2 + " Q0,0 " + dk + ",0 Z"; }
      case "extract": return "M" + w / 2 + ",0 L" + w + "," + h + " L0," + h + " Z";
      case "predefined": return rr(0, 0, w, h, 8);
      case "classBox": return rr(0, 0, w, h, 6);
      case "package": {
        const tabW = Math.min(w * 0.42, 120), tabH = Math.min(24, h * 0.28);
        return "M0,0 L" + tabW + ",0 L" + (tabW + 12) + "," + tabH + " L" + w + "," + tabH + " L" + w + "," + h + " L0," + h + " Z";
      }
      case "swimlane": case "swimlaneV": case "swimlaneGrid": return rr(0, 0, w, h, 6);
      case "speech": {
        const r2 = Math.min(16, h * 0.26), ty = h * 0.78, tx = Math.min(34, w * 0.2);
        return "M" + r2 + ",0 L" + (w - r2) + ",0 Q" + w + ",0 " + w + "," + r2 + " L" + w + "," + (ty - r2) + " Q" + w + "," + ty + " " + (w - r2) + "," + ty +
          " L" + (tx + 16) + "," + ty + " L" + tx + "," + h + " L" + (tx + 2) + "," + ty + " L" + r2 + "," + ty + " Q0," + ty + " 0," + (ty - r2) + " L0," + r2 + " Q0,0 " + r2 + ",0 Z";
      }
      case "roundSpeech": {
        const ty = h - Math.min(20, h * 0.28), tailX = w * 0.62;
        return "M" + w / 2 + "," + Math.min(h * 0.2, h * 0.5) + " C" + w * 0.92 + ",0 " + w + ",0 " + w + "," + Math.min(h * 0.25, ty / 2) + " C" + w + "," + ty * 0.8 + " " + w * 0.92 + "," + ty + " " + w * 0.76 + "," + ty + " L" + (tailX + 12) + "," + ty + " L" + tailX + "," + h + " L" + (tailX - 2) + "," + ty + " C" + w * 0.12 + "," + ty + " 0," + ty * 0.8 + " 0," + Math.min(h * 0.25, ty / 2) + " C0,0 " + w * 0.08 + ",0 " + w / 2 + "," + Math.min(h * 0.2, h * 0.5) + " Z";
      }
      case "line": case "dashedLine": return "M0," + h / 2 + " L" + w + "," + h / 2;
      case "arrow": case "arrowLine": {
        const y = h / 2, hd = Math.min(14, w * 0.18);
        return "M0," + y + " L" + w + "," + y + " M" + (w - hd) + "," + (y - hd * 0.6) + " L" + w + "," + y + " L" + (w - hd) + "," + (y + hd * 0.6);
      }
      case "doubleArrowLine": {
        const y = h / 2, hd = Math.min(14, w * 0.18);
        return "M0," + y + " L" + w + "," + y + " M" + hd + "," + (y - hd * 0.6) + " L0," + y + " L" + hd + "," + (y + hd * 0.6) + " M" + (w - hd) + "," + (y - hd * 0.6) + " L" + w + "," + y + " L" + (w - hd) + "," + (y + hd * 0.6);
      }
      default: return rr(0, 0, w, h, 8);
    }
  };
  U.shapeDecor = function (shape, w, h, stroke, sw, dash) {
    const a = ' fill="none" stroke="' + stroke + '" stroke-width="' + sw + '"' + (dash ? ' stroke-dasharray="5 4"' : '');
    if (shape === "cylinder") {
      const ry = Math.min(12, h * 0.16);
      return '<ellipse cx="' + w / 2 + '" cy="' + ry + '" rx="' + w / 2 + '" ry="' + ry + '"' + a + "/>";
    }
    if (shape === "cube") {
      const d = Math.min(18, h * 0.24, w * 0.12);
      return '<path d="M0,' + d + " L" + d + "," + (h - d) + " L" + d + "," + h + ' M' + (w - d) + ',' + d + " L" + (w - d) + "," + (h - d) + '"' + a + "/>";
    }
    if (shape === "classBox") {
      const y1 = h * 0.34, y2 = h * 0.62;
      return '<path d="M0,' + y1 + " H" + w + " M0," + y2 + " H" + w + '"' + a + "/>";
    }
    if (shape === "predefined") {
      const x = Math.min(18, w * 0.12);
      return '<path d="M' + x + ',0 V' + h + " M" + (w - x) + ",0 V" + h + '"' + a + "/>";
    }
    if (shape === "card") {
      const c = Math.min(22, h * 0.34);
      return '<path d="M' + (w - c) + ",0 L" + (w - c) + "," + c + " L" + w + "," + c + '"' + a + "/>";
    }
    if (shape === "swimlane") {
      // 横向泳道：左侧标题列 + 上下两条泳道
      const hw = Math.min(64, w * 0.16);
      return '<path d="M' + hw + ",0 V" + h + " M" + hw + "," + (h / 2) + " H" + w + '"' + a + "/>";
    }
    if (shape === "swimlaneV") {
      // 纵向泳道：顶部标题行 + 左右两条泳道
      const hd = Math.min(40, h * 0.16);
      return '<path d="M0,' + hd + " H" + w + " M" + (w / 2) + "," + hd + " V" + h + '"' + a + "/>";
    }
    if (shape === "swimlaneGrid") {
      // 泳道矩阵：3 列 × 2 行
      return '<path d="M' + (w / 3) + ",0 V" + h + " M" + (w * 2 / 3) + ",0 V" + h + " M0," + (h / 2) + " H" + w + '"' + a + "/>";
    }
    if (shape === "directData") {
      const rx = Math.min(20, w * 0.16, h / 2);
      return '<path d="M' + (w - rx) + ",0 A" + rx + "," + (h / 2) + " 0 0 1 " + (w - rx) + "," + h + '"' + a + "/>";
    }
    if (shape === "or") {
      return '<path d="M' + (w * 0.62) + "," + (h * 0.88) + " L" + w + "," + (h * 0.88) + '"' + a + "/>";
    }
    if (shape === "summing") {
      return '<path d="M' + (w * 0.2) + "," + (h * 0.2) + " L" + (w * 0.8) + "," + (h * 0.8) +
        " M" + (w * 0.8) + "," + (h * 0.2) + " L" + (w * 0.2) + "," + (h * 0.8) + '"' + a + "/>";
    }
    if (shape === "internalStorage") {
      const o = Math.min(14, w * 0.14, h * 0.24);
      return '<path d="M' + o + ",0 V" + (h - 0) + " M0," + o + " H" + (w) + '"' + a + "/>";
    }
    return "";
  };

  U.shapePreview = function (shape, opts) {
    const w = 40;
    const h = 28;
    const o = opts || {};
    const fill = o.fill || "none";
    const stroke = o.stroke || "currentColor";
    const sw = o.strokeWidth == null ? 1.4 : o.strokeWidth;
    let body = "";
    switch (shape) {
      case "roundRect":
        body = '<rect x="3" y="6" width="34" height="16" rx="8"/>';
        break;
      case "diamond":
        body = '<path d="M20 4 36 14 20 24 4 14z"/>';
        break;
      case "ellipse":
        body = '<ellipse cx="20" cy="14" rx="16.5" ry="10"/>';
        break;
      case "parallelogram":
        body = '<path d="M9 6h28l-6 16H3z"/>';
        break;
      case "hexagon":
        body = '<path d="M10 6h20l6 8-6 8H10l-6-8z"/>';
        break;
      case "cylinder":
        body = '<path d="M7 8.6v10.8c0 2 5.8 3.6 13 3.6s13-1.6 13-3.6V8.6"/><ellipse cx="20" cy="8.6" rx="13" ry="3.6"/>';
        break;
      case "doc":
        body = '<path d="M5 5.5h30v13.4c-4.6 0-5.5 4-10.4 4s-6.4-4-10.3-4-6 2.6-9.3 2.6z"/>';
        break;
      case "directData":
        body = '<path d="M10 5.5h12a8.5 8.5 0 0 1 0 17H10a8.5 8.5 0 0 1 0-17Z"/><path d="M27.5 5.5a8.5 8.5 0 0 1 0 17"/>';
        break;
      case "preparation":
        body = '<path d="M10 5.5h20l6 8.5-6 8.5H10L4 14z"/>';
        break;
      case "offPage":
        body = '<path d="M4 4.5h32v11.8L20 24 4 16.3z"/>';
        break;
      case "onPage":
        body = '<ellipse cx="20" cy="14" rx="11.5" ry="9.5"/>';
        break;
      case "or":
        body = '<ellipse cx="19" cy="12.8" rx="10" ry="8.3"/><path d="M25.5 21.1H36"/>';
        break;
      case "merge":
        body = '<path d="M4 5.5h32L20 23z"/>';
        break;
      case "summing":
        body = '<ellipse cx="20" cy="14" rx="10" ry="9.5"/><path d="M13.2 7.6l13.6 12.8M26.8 7.6 13.2 20.4"/>';
        break;
      case "internalStorage":
        body = '<rect x="4.5" y="5.5" width="31" height="17" rx="2"/><path d="M4.5 10.5h31M10 10.5v12"/>';
        break;
      case "display":
        body = '<path d="M10 5.5h25.5v17H10Q3.5 22 3.5 14T10 5.5z"/>';
        break;
      case "extract":
        body = '<path d="M20 5 36 22.5H4z"/>';
        break;
      case "text":
        body = '<path d="M11 7h18M20 7v15M15.5 22h9"/>';
        break;
      case "start":
        body = '<rect x="3" y="7" width="34" height="14" rx="7"/>';
        break;
      case "swimlane":
        body = '<rect x="4" y="4" width="32" height="20" rx="2.5"/><path d="M12 4v20M12 14h24"/>';
        break;
      case "swimlaneV":
        body = '<rect x="4" y="4" width="32" height="20" rx="2.5"/><path d="M4 10h32M20 10v14"/>';
        break;
      case "swimlaneGrid":
        body = '<rect x="4" y="4" width="32" height="20" rx="2.5"/><path d="M14.7 4v20M25.3 4v20M4 14h32"/>';
        break;
      case "process":
        body = '<rect x="4" y="6" width="32" height="16" rx="4"/>';
        break;
      case "delay":
        body = '<path d="M5 5.5h18.5a8.5 8.5 0 0 1 0 17H5z"/>';
        break;
      case "predefined":
        body = '<rect x="4" y="6" width="32" height="16" rx="2"/><path d="M9 6v16M31 6v16"/>';
        break;
      case "manualInput":
        body = '<path d="M4 9.5 36 5v17H4z"/>';
        break;
      case "manualOperation":
        body = '<path d="M4 5.5h32l-4 17H8z"/>';
        break;
      default: {
        const lineShape = /^(line|dashedLine|arrow|arrowLine|doubleArrowLine)$/.test(shape);
        const ph = lineShape ? 8 : 18, py = lineShape ? 10 : 5, bodyW = 34;
        const d = U.shapePath(shape, bodyW, ph);
        const dash = shape === "dashed" ? ' stroke-dasharray="4 3"' : "";
        body = '<g transform="translate(3,' + py + ')"><path d="' + d + '"' + dash + "/>" +
          U.shapeDecor(shape, bodyW, ph, stroke, sw, dash) + "</g>";
      }
    }
    return (
      '<svg viewBox="0 0 40 28" fill="' +
      fill +
      '" stroke="' +
      stroke +
      '" stroke-width="' +
      sw +
      '" stroke-linejoin="round" stroke-linecap="round">' +
      body +
      "</svg>"
    );
  };
})();
