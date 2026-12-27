# 云猫笔记 · 桌面版（Tauri）· v1.1.0

本地优先的桌面笔记应用：**HTML 骨架 + 外置 `app.js` 主逻辑**，外层为 Rust 壳（Tauri 2），提供原生 SQLite 存储、自动备份、关窗隐藏（点 Dock 图标唤回）等能力。

## 目录说明

- `云猫笔记.html`、`app.js`：主界面与核心逻辑
- `projects.html`：项目模块（项目、需求、里程碑、人员、关联资源）
- `todo.html`、`memo.html`、`contacts.html`、`mindnote.html`、`feishu-board.html`：内嵌功能模块
- `src-tauri/`：Tauri Rust 原生壳与 SQLite / 同步 / 通知实现
- `scripts/`：构建前资源准备与本地开发服务
- `tests/`：回归与验证脚本（仅开发使用）
- 图标资源：`icon-180.png`、`icon-192.png`、`icon-512.png`

## 开发与构建

```bash
npm install
npm run build        # scripts/prepare-web.mjs 同步前端到 dist/，再执行 tauri build
```

macOS 下把 `src-tauri/target/release/bundle/macos/云猫笔记.app` 部署到所需运行位置后打开即可。

应用内版本号由 `app.js` 的 `APP_VERSION`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml` 统一维护（当前 v1.1.0）。

## 提醒与同步

- 待办与笔记日期提醒支持应用内卡片和系统级本地通知，可配置到期时 / 提前 5 分钟 / 30 分钟 / 1 小时 / 1 天等提醒时间。
- 同步支持局域网扫码增量同步与阿里云 OSS 增量同步；OSS 配置完成后以只读信息展示，可点「编辑」修改，并可在同步中心查看同步日志。

## 示例数据

首次启动默认载入虚构示例数据，可在「设置 → 示例数据」关闭或一键删除；示例不会写入任何真实用户内容。

## 隐私说明

本开源版本不包含任何个人笔记、联系人、数据库文件、OSS 配置或凭据。运行后产生的所有数据均保存在用户本机应用数据目录中。

## 构建与架构记录

更详细的原生壳、数据库、同步协议与踩坑记录见 `TAURI.md`。