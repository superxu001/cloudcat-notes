# 云猫笔记 · Tauri 桌面版

这是把现有单文件 HTML 笔记应用包成**原生桌面软件**的方案。前端代码原样复用，只在外层加一个 Rust 壳，换来：

- 开机自启、关闭窗口只隐藏不退出（点 Dock 图标唤回，菜单栏不再放托盘图标）
- 后台定时把数据库快照上传到阿里云 OSS
- 原生 SQLite（不再依赖手动启动 Python 服务）
- 跨平台：macOS / Windows / Linux 同一套代码
- 体积约 10–20 MB（对比 Electron 的 100 MB+）

## 目录结构

```
项目根/
├── 云猫笔记.html             ← 前端唯一源文件（桌面/浏览器共用）
├── 云猫笔记-移动版.html
├── scripts/prepare-web.mjs   ← 把前端复制到 dist/
├── package.json              ← Tauri CLI
├── dist/                     ← 构建产物（自动生成，可删）
└── src-tauri/
    ├── Cargo.toml
    ├── tauri.conf.json
    ├── capabilities/default.json
    └── src/
        ├── main.rs
        ├── lib.rs            ← 命令、窗口事件（关窗隐藏 / Dock 唤回）、定时备份
        ├── db.rs             ← SQLite（与浏览器方案同 schema）
        └── oss.rs            ← OSS V1 签名上传
```

## 开发运行

```bash
# 首次：装依赖
npm install

# 开发模式：tauri dev + 开发服务器，保存 app.js / HTML 后 WebView 自动刷新
npm run dev

# 只起开发服务器（不开 APP），可直接在 Chrome 里打开 http://127.0.0.1:5180/ 验证
npm run dev:server

# 打包成 .app / .dmg
npm run build
```

> Rust 工具链需已安装：`rustup default stable`。若终端找不到 `cargo`，
> 先执行 `export PATH="$HOME/.cargo/bin:$PATH"`（`~/.cargo/env` 也可）。
> 首次 `cargo build` 会编译约 445 个 crate，需数分钟；之后增量很快。

`dev` 已不再跑 `npm run prepare`：开发服务器直接服务源码，不生成 `dist/`。
只有 `npm run build` 才需要把前端复制进 `dist/` 并嵌入二进制。
如需保留旧行为，用 `npm run dev:prepare`。

## 数据位置

桌面版**不再读写项目目录的 `cloudcat.db`**，而是用系统标准应用数据目录：

- macOS：`~/Library/Application Support/com.cloudcat.notes/cloudcat.db`
- Windows：`%APPDATA%\com.cloudcat.notes\cloudcat.db`
- Linux：`~/.local/share/com.cloudcat.notes/cloudcat.db`

**迁移现有笔记**，两种方式：

1. **自动**：用 `npm run dev` 从项目根启动时，若应用数据目录没有数据库，会自动复制项目根的 `cloudcat.db`。
2. **手动（推荐）**：双击 `云猫笔记.app` 打开 → 设置 → 存储方案 → **导入旧数据** → 选择项目里的 `cloudcat.db`。这种方式不受启动目录影响，最可靠。

> 已经验证：导入 12 篇文档（含 343K、431K 字符的长文）全部完整，导入后自动重新加载。

设置面板里有「打开数据目录」按钮，可直接跳转。

## 自动备份到 OSS

应用数据目录下的 `oss-config.json`：

```json
{
  "endpoint": "oss-cn-hangzhou.aliyuncs.com",
  "bucket": "你的bucket",
  "accessKeyId": "你的AK",
  "accessKeySecret": "你的SK",
  "prefix": "cloudcat/",
  "auto_interval_min": 30,
  "keep": 30
}
```

- `auto_interval_min`：自动备份间隔（分钟），`0` 关闭
- 备份内容：数据库一致性快照（`VACUUM INTO`，WAL 模式下不会读到半截数据）
- 云端路径：`{prefix}db/cloudcat-20261209-2315.db`
- 也可在设置面板点「立即备份」触发

> 备份是**全量快照**，不是增量。每份约等于数据库大小，按 `keep` 自行控制云端保留量。

## 与浏览器方案的关系

两套可以并存，互不影响：

| | 浏览器方案 | Tauri 桌面版 |
|---|---|---|
| 启动 | 双击 `启动云猫笔记.command` | 双击 App 图标 |
| 数据 | 项目目录 `cloudcat.db` | 应用数据目录 |
| 后台能力 | 无（需手动起服务） | 托盘常驻 + 定时备份 |
| 手机访问 | 支持（局域网） | 不支持（纯本地） |
| 多设备同步 | OSS 脚本手动跑 | 自动定时 |

如果只想用桌面版，浏览器方案的文件可以保留不动——它们不会干扰桌面版。

## 前端适配说明

`云猫笔记.html` 里的 `Store` 适配层新增了 `tauri` 模式：

```js
isTauri()          // 检测 window.__TAURI__
Store.detect()     // 桌面壳内直接走原生 SQLite
Store.load()       // invoke('get_state')
Store.flush()      // invoke('put_state', { json })
```

浏览器里这些分支不会触发，行为完全不变。Service Worker 在桌面壳内也会跳过注册，避免缓存不一致。


## 重要：Tauri 全局变量冲突（踩过的坑）

Tauri 2 会向页面注入一个全局 `window.isTauri`。如果前端脚本在顶层用
`const isTauri = ...` / `function isTauri()` 声明同名变量，**WebKit（JavaScriptCore）
会直接抛 `SyntaxError: Can't create duplicate variable that shadows a global property`，
整个脚本一行都不会执行** —— 表现就是界面骨架出来了、但工具栏空白、侧栏点不动。

Chrome（V8）对此宽松，所以同一份文件在浏览器里完全正常，极易漏测。

**约定：前端不要用以下名字做顶层声明**

| 保留名 | 来源 |
|---|---|
| `isTauri` | Tauri 2 注入 |
| `__TAURI__` | `withGlobalTauri: true` |
| `__TAURI_INTERNALS__` | Tauri IPC |

本项目用 `inTauriShell()` 代替。

另外主脚本已外置为 `app.js`（不再内联在 HTML 里），便于在壳内单独调试，
也避免 HTML 过大时 WebView 解析异常。

## 启动自检

应用启动后会把界面状态写到数据目录的 `ready.json`：

```json
{"mode":"tauri","docs":12,"toolbar":true,"toolbarBtns":20,"sidebarItems":6,"hasEditor":true}
```

排查界面问题时先看这个文件：`toolbarBtns: 0` 说明脚本没跑起来。

## 快速迭代：构建耗时实测

本机（Apple Silicon / macOS）实测，2026-12-10：

| 场景 | 命令 | 耗时 | 说明 |
|---|---|---|---|
| 改前端后完整打包 `.app` | `npm run build` | **38 s** | 前端资源编译期嵌入二进制，改一行 JS 也要重新链接 ~9 MB |
| 只编译 Rust、不打包 | `cargo build --release` | 48 s | 瓶颈在链接，不在打包 |
| 首次 `tauri dev` | `npm run dev` | 94–99 s | debug profile 首次要编译 445 个 crate |
| 再次 `tauri dev`（Rust 未改） | `npm run dev` | 3.6 s 编译 + 启动 | debug 增量 |
| **改前端 → 界面生效** | 保存 `app.js` | **约 1.7 s** | dev server SSE 广播 → WebView 自动 reload，不编译 Rust |

结论：**日常迭代用 `npm run dev`，不要每次都 `npm run build`。**
开发服务器由 `tauri.conf.json` 的 `devUrl` + `beforeDevCommand` 接入。
已验证 dev WebView 的 `location.href` 为 `http://127.0.0.1:5180/`，
且保存 `app.js` 后 `ready.json` 时间戳在 2 秒内更新（日志出现 `[dev] 变更 -> app.js`）。

### 推荐开发流程

1. `npm run dev:server` + Chrome 打开 `http://127.0.0.1:5180/` —— DevTools 全套调试，秒级刷新
2. `node tests/browser-e2e.mjs` —— 53 项完整功能回归（约 1 分钟）
3. `node tests/r11-e2e.mjs` —— 36 项专项：真实点击 / 粘贴 / 输入 / 切视图
4. `node tests/chip-e2e.mjs` —— 10 项日期/人员控件专项
5. `node tests/r13-e2e.mjs` —— 7 项排版专项：图片并排 / chip 不被拉伸
6. `node tests/r14-e2e.mjs` —— 8 项交互专项：日期面板 / 品牌横幅 / 收起细条 / @ 面板
7. `node tests/r15-e2e.mjs` —— 13 项细节专项：三角 / 目录图标 / 面板定位 / 内部链接 / 字号 / 版本 / 删除 / 颜色 / 表格填充
8. `node tests/r18-e2e.mjs` —— 7 项交互专项（手柄/链接/图片/行列/账号/外置资源）
9. `npm run dev` —— 在真实 WKWebView 里点一遍新功能（HTML 通过 ≠ APP 通过）
10. 需要交付时 `npm run build` —— 38 秒出 `.app`
7. 桌面冒烟（`.run-e2e` 标记）—— 13 项确认壳没坏

### 热重载实现

`scripts/dev-server.mjs` 提供静态服务 + SSE `/__reload`：

- `/` 直接映射 `云猫笔记.html`（不做 UA 跳转，避免中文路径问题）
- 给 HTML 注入 `EventSource('/__reload')`，收到消息即 `location.reload()`
- `fs.watch` 监听 `*.html/js/css/webmanifest`，忽略 `dist|node_modules|src-tauri|.git`
- 改动 150 ms 防抖后广播，所有响应带 `cache-control: no-store`

只有改 Rust（`src-tauri/`）才需要重启 `npm run dev`；改前端永远不重编译。

## 自动化测试

四套测试，测的是同一份 `app.js`：

```bash
# 1) 桌面壳：验证"能加载、能渲染、入口齐全"（13 项，含日期/人员控件渲染探测）
touch "$HOME/Library/Application Support/com.cloudcat.notes/.run-e2e"
open 云猫笔记.app
# 结果：~/Library/Application Support/com.cloudcat.notes/e2e-result.json

# 2) 浏览器端：完整功能测试（53 项，自带 headless Chrome）
node tests/browser-e2e.mjs

# 3) 浏览器端：第 11 轮专项（36 项，真实操作界面）
node tests/r11-e2e.mjs

# 4) 浏览器端：日期/人员控件专项（10 项，样式 / 图标 / 整块删除 / 旧数据迁移）
node tests/chip-e2e.mjs

# 5) 浏览器端：排版专项（7 项，图片并排 / chip 不被拉伸）
node tests/r13-e2e.mjs

# 6) 浏览器端：交互专项（8 项，日期面板 / 品牌横幅 / 收起细条 / @ 面板）
node tests/r14-e2e.mjs

# 7) 浏览器端：细节专项（10 项，三角 / 目录图标 / 面板定位 / 内部链接 / 字号 / 版本 / 删除 / 颜色 / 表格填充）
node tests/r15-e2e.mjs
```

**为什么要分两套**：WKWebView 在程序化驱动下不稳定——`execCommand`、`insertBlock`、
`placeCaret*`、甚至侧栏重绘都会随机死锁。这不是产品缺陷（真实用户操作正常），
而是 WebView 的限制。所以编辑类功能放到 Chrome 里用 CDP 验证，桌面壳只测加载与渲染。

### 桌面版测试用例（tests/e2e.js）
| 组 | 内容 |
|---|---|
| A | 工具栏存在、20 个按钮、编辑器、侧栏文档、tauri 模式 |
| B | 文档项可点、6 个视图入口（含标签）齐全、折叠窄图标条、设置面板、日历格子、大纲 |

### 浏览器版测试用例（tests/browser-e2e.mjs）
工具栏 20 按钮逐个 → 输入文字 → 加粗/斜体/下划线/删除线 → H1 → 无序列表 →
待办+勾选 → 引用 → 分割线 → 撤销/重做 → 插入表格 → 块右键菜单（项齐全、转化为子菜单）→
内部链接面板 → 目录树点击 → 侧栏右键菜单 → 文件夹折叠 → 视图切换 →
日历格子 → 设置面板 → 正文宽度 → 大纲 → 搜索过滤 → 导出函数

### 第 11 轮专项（tests/r11-e2e.mjs）
真实派发事件而非只查 DOM：表格列宽拖拽不改总宽 → 创建时间排序 →
`ClipboardEvent` 粘贴外部表格/图片 → 品牌区尺寸 → 标签增/删/视图/搜索 →
设置面板无残留绑定 → 折叠图标条点选与行内「＋」新建 → 画布类隐藏 →
数据表字段渲染 / 旧格式迁移 / 列菜单 / 排序 / 看板 / 添加记录 / 单元格编辑 / 搜索 / 导出 →
日期控件与 `@` 人员控件的插入、点选、Markdown 导出。

## 已知限制

- 目前只支持 macOS 打包（`bundle.targets: ["app","dmg"]`），要出 Windows 版需在 Windows 上跑 `npm run build`，或加 CI
- 自动备份是全量快照，数据库很大（>50MB）时建议调大间隔
- 桌面端资源：`save_asset` 命令把文件写到 data_dir/assets/，`tauri.conf.json` 开启了 `assetProtocol`，前端拿到 `asset://localhost/...`；浏览器端仍是 data URI
- 菜单栏托盘已移除（`TrayIconBuilder` 相关代码已删）：彩色应用图标在 macOS 状态栏会被当模板图渲染成空白方块，且与 Dock 图标重复。若要恢复，需要改用单色 template 图标并重新引入 `tauri::tray`
- 关窗只 hide，所以必须保留 `RunEvent::Reopen` 的 Dock 唤回逻辑，否则窗口会再也打不开
