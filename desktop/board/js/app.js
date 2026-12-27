/* global window, document, setTimeout */
(function () {
  "use strict";

  const DB = window.DB;
  const U = DB.util;

  function node(shape, x, y, w, h, text, extra) {
    const opts = Object.assign({ shape: shape, x: x, y: y, w: w, h: h, text: text }, extra || {});
    return DB.model.createNode(opts);
  }

  function buildDemo() {
    const doc = DB.newDoc("示例画板");
    doc.settings.grid = "dots";
    doc.settings.snap = true;

    const title = node("text", 205, 78, 300, 36, "报销审批流程", {
      fontSize: 24,
      fontWeight: 650,
      align: "left",
      textColor: DB.colors().text
    });
    const start = node("start", 225, 140, 160, 52, "开始");
    const submit = node("rect", 225, 225, 160, 62, "提交报销单");
    const judge = node("diamond", 205, 325, 200, 104, "金额 > 5000？");
    const approve = node("doc", 505, 335, 170, 84, "财务复核");
    const rejected = node("rect", 225, 485, 160, 60, "退回补充");
    const done = node("start", 510, 485, 160, 52, "结束");

    const root = DB.model.createMindRoot(1120, 330, "笔记软件规划");
    const editor = DB.model.createMindChild(root, "编辑器", "right");
    const collab = DB.model.createMindChild(root, "协作", "right");
    const mobile = DB.model.createMindChild(root, "移动端", "left");
    const ai = DB.model.createMindChild(root, "AI 能力", "left");
    const block = DB.model.createMindChild(editor, "块编辑", "right");
    const backlink = DB.model.createMindChild(editor, "双链引用", "right");
    const comment = DB.model.createMindChild(collab, "评论批注", "right");
    const history = DB.model.createMindChild(collab, "历史版本", "right");
    const sync = DB.model.createMindChild(mobile, "多端同步", "left");
    const offline = DB.model.createMindChild(mobile, "离线可用", "left");
    const summary = DB.model.createMindChild(ai, "智能摘要", "left");
    const outline = DB.model.createMindChild(ai, "自动大纲", "left");

    doc.nodes = [
      title, start, submit, judge, approve, rejected, done,
      root, editor, collab, mobile, ai, block, backlink, comment, history, sync, offline, summary, outline
    ];

    doc.edges = [
      DB.model.createEdge(start, submit, { fromAnchor: "b", toAnchor: "t" }),
      DB.model.createEdge(submit, judge, { fromAnchor: "b", toAnchor: "t" }),
      DB.model.createEdge(judge, approve, { fromAnchor: "r", toAnchor: "l", label: "是" }),
      DB.model.createEdge(judge, rejected, { fromAnchor: "b", toAnchor: "t", label: "否" }),
      DB.model.createEdge(rejected, submit, { fromAnchor: "l", toAnchor: "l", label: "重新提交", type: "curve" }),
      DB.model.createEdge(approve, done, { fromAnchor: "b", toAnchor: "t" })
    ];

    return doc;
  }

  function start() {
    // `?reset=1` is a convenience hook for demos: discard the saved board.
    try {
      const params = new URLSearchParams(location.search);
      if (params.has("reset")) localStorage.removeItem(DB.STORAGE_KEY);
      // `?preview=1`: read-only thumbnail preview embedded in a note (no toolbars/selection/handles)
      DB.preview = params.get("preview") === "1";
      if (DB.preview) {
        document.documentElement.classList.add("preview");
        document.body.classList.add("preview");
      }
    } catch (err) { /* older browsers */ }

    // Create a doc first: the UI shell reads settings during init.
    DB.state.doc = DB.newDoc("未命名画板");
    DB.state.tool = "select";
    DB.state.activeShape = "rect";
    DB.ui.init();
    DB.interactions.attach();
    DB.edit.attach();

    DB.embedded = DB.studio && window.parent !== window;
    if(DB.embedded){ DB.loadDoc(DB.state.doc);return; }
    const hadSaved = DB.loadSaved();
    let doc;
    if (hadSaved && DB.state.doc) {
      doc = DB.state.doc;
      DB.loadDoc(doc);
      const v = DB.state.view;
      if (!v || (v.scale === 1 && v.x === 0 && v.y === 0)) DB.fitView(110);
      if (!doc.nodes.length) DB.fitView(110);
    } else {
      doc = buildDemo();
      DB.state.doc = doc;
      DB.loadDoc(doc);
      DB.fitView(120);
      DB.saveNow();
      setTimeout(function () {
        DB.ui.toast("示例画板已就绪：双击图元编辑，按 Tab 建思维导图分支");
      }, 700);
    }

    if (DB.dom.docTitle) DB.dom.docTitle.value = doc.title || "未命名画板";
    document.title = (doc.title || "未命名画板") + " · Diagram Board";
    DB.ui.refresh();

    window.addEventListener("beforeunload", function () {
      DB.saveNow();
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }
})();
