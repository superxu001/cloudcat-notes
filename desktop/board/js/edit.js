/* global window, document */
(function () {
  "use strict";

  const DB = window.DB;
  const U = DB.util;

  const E = (DB.edit = {});
  let el = null;
  let finishing = false;
  let focusGuardUntil = 0;

  function editor() {
    if (!el) el = DB.dom && DB.dom.textEditor;
    return el;
  }

  E.isEditing = function () {
    return !!DB.state.editing;
  };

  E.startNode = function (id, opts) {
    const node = DB.getNode(id);
    if (!node) return;
    if (DB.state.editing && DB.state.editing.nodeId === id) return;
    if (DB.state.editing) E.finish(true);
    const ta = editor();
    if (!ta) return;

    DB.layout.all();
    DB.render.nodes();
    DB.beginChange();
    DB.state.editing = {
      nodeId: id,
      originalText: node.text,
      originalKind: node.kind,
      isEdge: false,
    };
    DB.render.nodes();
    ta.hidden = false;
    ta.value = node.text || "";
    ta.setAttribute("data-editing", "node");
    styleFor(node);
    E.reposition();
    focusGuardUntil = Date.now() + 180;
    ta.focus({ preventScroll: true });
    if (opts && opts.selectAll) {
      ta.select();
    } else {
      const len = ta.value.length;
      ta.setSelectionRange(len, len);
    }
  };

  E.startEdgeLabel = function (id) {
    const edge = DB.getEdge(id);
    if (!edge) return;
    if (DB.state.editing) E.finish(true);
    const ta = editor();
    if (!ta) return;
    const route = DB.router.routeEdge(edge);
    if (!route) return;
    DB.beginChange();
    DB.state.editing = {
      edgeId: id,
      originalLabel: edge.label,
      isEdge: true,
    };
    DB.render.edges();
    const view = DB.state.view;
    const mid = route.mid;
    ta.hidden = false;
    ta.value = edge.label || "";
    ta.setAttribute("data-editing", "edge");
    ta.style.left = mid.x * view.scale + view.x - 80 + "px";
    ta.style.top = mid.y * view.scale + view.y - 15 + "px";
    ta.style.width = "160px";
    ta.style.height = "30px";
    ta.style.padding = "4px 8px";
    ta.style.border = "1.5px solid #3370FF";
    ta.style.borderRadius = "7px";
    ta.style.background = DB.colors().fill;
    ta.style.color = DB.colors().text;
    ta.style.fontSize = "13px";
    ta.style.fontWeight = "400";
    ta.style.textAlign = "center";
    ta.style.lineHeight = "20px";
    ta.style.boxShadow = "0 0 0 3px rgba(51,112,255,.15)";
    focusGuardUntil = Date.now() + 180;
    ta.focus({ preventScroll: true });
    ta.select();
  };

  function styleFor(node) {
    const ta = editor();
    const view = DB.state.view;
    const scale = view.scale;
    const pad = DB.layout.padding(node);
    const scaleFont = Math.max(6, (node.fontSize || 14) * scale);
    const lh = Math.max(8, (node._lh || 21) * scale);
    const lineCount = (node._lines && node._lines.length) || 1;
    const extraTop =
      node.kind === "note" || node.kind === "text"
        ? pad.y
        : Math.max(pad.y, (node.h - lineCount * (node._lh || 21)) / 2);
    ta.style.left = node.x * scale + view.x + "px";
    ta.style.top = node.y * scale + view.y + "px";
    ta.style.width = Math.max(24, node.w * scale) + "px";
    ta.style.height = Math.max(24, node.h * scale) + "px";
    ta.style.padding = extraTop * scale + "px " + pad.x * scale + "px 0 " + pad.x * scale + "px";
    ta.style.border = "1.5px solid #3370FF";
    ta.style.borderRadius = Math.min(12, Math.max(2, (node.radius || 8) * scale)) + "px";
    ta.style.background = "transparent";
    ta.style.color = node.textColor || DB.colors().text;
    ta.style.fontSize = scaleFont + "px";
    ta.style.fontWeight = node.fontWeight || 400;
    ta.style.textAlign = node.align || "center";
    ta.style.lineHeight = lh + "px";
    ta.style.boxShadow = "0 0 0 3px rgba(51,112,255,.14)";
    ta.style.caretColor = node.textColor || DB.colors().text;
  }

  E.reposition = function () {
    const ed = DB.state.editing;
    if (!ed || ed.isEdge) return;
    const node = DB.getNode(ed.nodeId);
    if (!node) {
      E.hide();
      return;
    }
    styleFor(node);
  };

  E.hide = function () {
    const ta = editor();
    if (ta) {
      ta.hidden = true;
      ta.value = "";
      ta.style.background = "";
    }
    DB.state.editing = null;
  };

  E.finish = function (commit) {
    if (finishing) return;
    const ed = DB.state.editing;
    if (!ed) {
      E.hide();
      return;
    }
    finishing = true;
    try {
      if (ed.isEdge) {
        const edge = DB.getEdge(ed.edgeId);
        if (edge) {
          if (!commit) edge.label = ed.originalLabel;
          edge.label = String(edge.label || "").trim();
        }
        E.hide();
        DB.endChange();
        DB.render.all();
        DB.ui.refresh();
        return;
      }
      const node = DB.getNode(ed.nodeId);
      if (!node) {
        E.hide();
        DB.endChange();
        DB.render.all();
        DB.ui.refresh();
        return;
      }
      if (!commit) node.text = ed.originalText;
      if (node.kind === "text" && !String(node.text || "").trim()) {
        const id = node.id;
        DB.state.doc.nodes = DB.state.doc.nodes.filter(function (n) { return n.id !== id; });
        DB.state.doc.edges = DB.state.doc.edges.filter(function (e) {
          return e.from.node !== id && e.to.node !== id;
        });
        DB.state.selection.nodes.delete(id);
        E.hide();
        DB.endChange();
        DB.clearSelection();
        DB.render.all();
        DB.ui.refresh();
        return;
      }
      E.hide();
      DB.endChange();
      DB.render.all();
      DB.ui.refresh();
    } finally {
      finishing = false;
    }
  };

  E.commit = function () {
    E.finish(true);
  };

  /* ---------------------------------------------------------------- events */

  function onInput() {
    const ed = DB.state.editing;
    if (!ed) return;
    const ta = editor();
    if (ed.isEdge) {
      const edge = DB.getEdge(ed.edgeId);
      if (edge) edge.label = ta.value;
      DB.render.edges();
      DB.render.overlay();
      return;
    }
    const node = DB.getNode(ed.nodeId);
    if (!node) return;
    const value = ta.value;
    node.text = value;
    DB.layout.all();
    DB.render.edges();
    DB.render.nodes();
    DB.render.overlay();
    E.reposition();
  }

  function onKeyDown(ev) {
    const ed = DB.state.editing;
    if (!ed) return;
    if (ev.key === "Escape") {
      ev.preventDefault();
      E.finish(false);
      return;
    }
    if (ed.isEdge) {
      if (ev.key === "Enter" && !ev.shiftKey) {
        ev.preventDefault();
        E.finish(true);
      }
      return;
    }
    const node = DB.getNode(ed.nodeId);
    if (!node) return;
    const isMind = node.kind === "mind";
    if (ev.key === "Tab") {
      ev.preventDefault();
      const after = isMind ? node : null;
      E.finish(true);
      if (after) {
        if (ev.shiftKey) {
          const parent = DB.mindParent(after);
          if (!parent) {
            DB.addMindChild(after, { side: "left" });
          } else {
            DB.outdentMind(after);
          }
        } else if (!DB.mindParent(after)) {
          DB.addMindChild(after, { side: "right" });
        } else {
          DB.addMindChild(after);
        }
      }
      return;
    }
    if (ev.key === "Enter" && !ev.shiftKey) {
      ev.preventDefault();
      const after = isMind ? node : null;
      E.finish(true);
      if (after) DB.addMindSibling(after);
      return;
    }
    if (!isMind && ev.key === "Enter" && !ev.shiftKey) {
      ev.preventDefault();
      E.finish(true);
    }
  }

  function onBlur() {
    if (!DB.state.editing || finishing) return;
    const ta = editor();
    if (ta && Date.now() < focusGuardUntil) {
      // Some environments move focus right after a Tab-created topic; keep editing.
      ta.focus({ preventScroll: true });
      return;
    }
    // toolbar interaction: commit, the toolbar handler runs afterwards
    E.finish(true);
  }

  E.attach = function () {
    const ta = editor();
    if (!ta) return;
    ta.addEventListener("input", onInput);
    ta.addEventListener("keydown", onKeyDown);
    ta.addEventListener("blur", onBlur);
  };
})();
