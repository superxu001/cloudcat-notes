# 画板 · 流程图 & 思维导图

一个**零依赖、零构建**的 HTML 画板编辑器。交互参考飞书 / 钉钉文档：工具栏选形状、画布拖拽绘制、锚点拉线、双击编辑、Tab 生长思维导图、右侧属性面板、框选对齐、撤销重做、PNG / SVG / JSON 导出。

打开 `index.html` 即可使用，也可以直接嵌入现有 Web 笔记软件。

![画板界面](preview.png)

## 快速开始

```bash
# 方式一：直接双击（file:// 可用）
open index.html

# 方式二：本地静态服务
python3 -m http.server 8080
# 打开 http://localhost:8080/
```

- 首次打开会载入一张「报销审批 + 产品规划」示例画板。
- 想回到干净示例：`index.html?reset=1`（只清除本画板的 localStorage 存档，不影响其他数据）。
- 所有数据默认保存在浏览器 `localStorage` 的 `dsh-board-v1`，每 650ms 自动保存，关闭页面前再保存一次。

## 操作速查

### 画布 / 视图

| 操作 | 方式 |
| --- | --- |
| 选择 / 移动 | 单击图元；拖动 |
| 多选 | `Shift` / `⌘` 点选，或空白处拖框 |
| 平移画布 | 空白处拖动、`Space` 拖动、滚轮 / 触控板双指 |
| 缩放 | `⌘/Ctrl + 滚轮`、`⌘+` / `⌘-`、`⌘0` 重置 100% |
| 适应画布 | `Shift+1`；适应选区 `Shift+2`；也可点左下角缩放条 |
| 网格 / 小地图 | 左下角眼睛 / 网格按钮 |
| 撤销 / 重做 | `⌘Z` / `Shift+⌘Z`（Windows 用 Ctrl） |

移动图元时会显示智能对齐参考线；拖动时自动吸附到相邻图元的中心 / 边缘。

### 流程图

| 操作 | 方式 |
| --- | --- |
| 新建形状 | 点工具栏形状按钮，选 9 种形状之一，然后在画布拖动；单击则用默认尺寸 |
| 添加文本 / 便签 | `T` / `N`，或工具栏对应按钮 |
| 连线 | 从选中图元四周的锚点拖到另一个图元；`L` 进入连线模式后从图元拖出 |
| 编辑文字 / 连线标签 | 双击图元 / 双击连线中点；选中后 `Enter` 或 `F2` |
| 换行 | `Shift+Enter`；`Enter` 提交 |
| 删除 | `Delete` / `Backspace` |
| 复制 / 粘贴 / 副本 | `⌘C` / `⌘V` / `⌘D` |
| 属性 | 选中后在右侧面板改形状、填充、边框、粗细、圆角、虚线、字号、颜色、对齐、层级、对齐 / 分布 |
| 右键 | 编辑、复制、副本、置顶 / 置底、删除；空白处可新建形状 / 便签 / 思维导图 |

连线默认智能折线，可在右侧属性面板切换折线 / 直线 / 曲线，并设置起点 / 终点箭头、虚线和标签。

### 思维导图

| 操作 | 方式 |
| --- | --- |
| 新建导图 | `M`，在画布点击放置中心主题 |
| 添加子主题 | 选中主题按 `Tab` |
| 添加同级主题 | 选中主题按 `Enter` |
| 提升层级 | `Shift+Tab` |
| 编辑主题 | `F2` / 双击 / `Enter`（编辑中再按 Enter 提交） |
| 左 / 右分支 | 选中一级分支后在右侧面板「左移 / 右移」 |
| 拖拽换父级 | 拖动分支到另一个主题上，出现高亮后松开 |
| 折叠 / 展开 | 主题右侧的圆形加减号 |
| 分支颜色 | 右侧面板 8 色，作用于整个一级分支 |
| 解散分支 | 右侧面板「解散分支」，会变成独立导图 |

根主题、一级分支和子主题的尺寸 / 折行由布局引擎自动计算；根主题始终保持视觉居中。

## 文件结构

```
diagram-board/
├── index.html          # 页面骨架与脚本加载顺序
├── styles.css          # 设计变量、布局、面板、弹窗、暗色主题
├── js/
│   ├── util.js         # 基础工具、图标、形状预览、文本测量
│   ├── store.js        # 文档模型、选择、历史、剪贴板、视口、持久化
│   ├── layout.js       # 文本折行、节点尺寸、思维导图自动布局
│   ├── router.js       # 连线锚点选择、折线 / 曲线路由、箭头
│   ├── render.js       # SVG 全量重绘、选择层、小地图
│   ├── edit.js         # textarea 覆盖编辑（图元与连线标签）
│   ├── interactions.js # 指针状态机、快捷键、右键菜单、小地图点击
│   ├── ui.js           # 工具栏、属性面板、弹窗、导入导出、主题
│   └── app.js          # 启动、示例文档、自动保存
├── preview.png         # 示例界面截图
└── LICENSE             # MIT
```

没有 npm、没有打包、没有网络请求；全部是原生 `HTML + CSS + SVG + ES5 语法 JS`，可作为静态资源直接托管。

## 接入笔记软件

### 方案 A：iframe（最快）

```html
<iframe src="/static/diagram-board/index.html"
        style="width:100%;height:640px;border:0;border-radius:12px"></iframe>
```

`file://` 下也可用。若宿主和 iframe 同源，可通过 `contentWindow.DB` 读写文档。

### 方案 B：作为组件嵌进现有页面

把 `#app` 及其样式、脚本放进你的页面，或者保留 `index.html` 的 DOM 结构，然后：

```js
// 初始化
DB.state.doc = DB.newDoc("我的画板");
DB.ui.init();
DB.interactions.attach();
DB.edit.attach();
DB.loadDoc(doc);       // 宿主传入的文档

// 读取 / 写入
const data = DB.exportData();        // { title, nodes, edges, settings, view }
DB.importData(data);
DB.loadDoc(doc);

// 监听变更：包一层保存函数即可
const baseSave = DB.saveNow;
DB.saveNow = function () {
  baseSave();                        // 仍写 localStorage（可选）
  fetch("/api/boards/123", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(DB.exportData())
  });
};

// 替换存档来源
DB.loadSaved = function () { /* 从你的后端读取并 loadDoc */ return true; };
```

数据模型：

```js
node = {
  id, kind: "shape" | "text" | "note" | "mind",
  shape, x, y, w, h, text,
  fill, stroke, strokeWidth, radius, dashed, shadow, opacity,
  fontSize, fontWeight, textColor, align,
  mind: { treeId, parentId, side, collapsed, color }   // 仅 mind
}

edge = {
  id,
  from: { node, anchor: "t" | "r" | "b" | "l" },
  to:   { node, anchor },
  type: "ortho" | "straight" | "curve",
  color, width, dashed,
  startArrow: "none" | "arrow",
  endArrow: "none" | "arrow",
  label
}
```

`DB` 是全局命名空间，按 `util / store / layout / router / render / edit / interactions / ui` 分模块挂载；想替换 localStorage、加协同或接后端，优先改 `store.js` 的 `saveNow / loadSaved` 两个入口即可。

## 设计决策

- **SVG 而不是 Canvas**：文字保持可选中、可搜索，导出 SVG 清晰；节点数量在常规笔记场景（几十到几百）足够流畅。
- **全量重绘 + 小地图**：实现简单、状态一致；布局缓存（`_lines`、`_subH` 等）避免重复测量。
- **锚点 + 自动路由**：连线只记录 `from/to` 和锚点，路由在渲染时计算，所以移动节点后连线自动跟随；折线在出入方向上加短 stub 再圆角转折。
- **键盘优先**：`Tab / Enter / Shift+Tab` 覆盖思维导图最高频操作；`Enter` 提交、`Shift+Enter` 换行符合文档编辑器直觉。
- **属性面板而不是浮动工具条**：笔记软件里右侧面板更稳定，不会遮挡画布中心；面板打开时新节点会自动平移到可视区。
- **主题进入数据层**：切换深浅色时，默认样式的节点 / 连线会按调色板重映射；用户自定义的颜色保持不变。
- **渐进增强**：`localStorage`、`navigator.clipboard`、`ResizeObserver` 等能力都有降级路径；无后端也能完整使用。

## 已知边界

- 桌面优先，移动端只做了基础触摸拖动，未做手势缩放 / 长按菜单。
- 自由连线只支持四个锚点和自动路由，没有贝塞尔控制手柄。
- 导出 PNG 走 Canvas，超大画板会被限制在 8000px 以内。
- `localStorage` 容量约 5MB；大文档建议接入后端或 IndexedDB。
- 暂不支持多人协同、评论、版本历史；这些可以在 `store.js` 的变更入口上扩展。

## License

MIT。可自由用于个人或商业项目，保留版权声明即可。
