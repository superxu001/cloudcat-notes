# 云猫笔记（CloudCat Notes）· v1.3.0

本地优先的跨端笔记应用：PC 端基于 HTML + JavaScript 与 Tauri 2 原生壳，移动端基于 Android WebView + SQLite。

## 目录结构

```
Opensource/
├── VERSION                 # 版本号：v1.3.0
├── README.md
├── desktop/                # PC 端（Tauri）源码
├── mobile/                 # 移动端（Android）源码
├── scripts/                # 本地打包与版本管理脚本
├── release/                # 各版本安装包产物
└── _历史版本/              # 各版本基线快照与安装包归档
```

## 功能概览

- 笔记：多级目录、富文本文档、折叠块、表格、数据表、代码块、思维笔记、画板
- 知识库：多个独立知识库（各自拥有文件夹、文档、标签、收藏与回收站），支持知识库首页、全部知识库页、笔记/文件夹跨库移动与目录拖拽排序、标签面板
- 小记：轻量记录流，自动 `#标签` 分类、置顶、连续记录统计
- 待办：工作区 / 清单 / 标签、日期提醒、优先级、看板与列表视图
- 日程：月 / 周 / 日视图、外部日历订阅、事项与笔记双向关联
- 联系人：联系人档案、@ 提及、相关笔记
- 项目：项目看板、需求看板（按上线月份分列、多条件筛选）、需求详情视图、产品/研发/测试/业务四类负责人、多文档与多链接、里程碑、人员、关联笔记 / 待办 / 日程
- MCP 服务（桌面）：设置 → 快捷与连接 → MCP 服务，默认关闭，仅监听本机 `127.0.0.1`，Bearer Token 认证；内置 18 个工具，写入需手动开启并在写前自动生成数据库快照；详见 `desktop/MCP.md`
- 提醒：待办与笔记日期到期提醒（应用内提醒 + 系统级本地通知），支持到期时 / 提前 5 分钟 / 30 分钟 / 1 小时 / 1 天等提醒时间；桌面端可选同步到 macOS 系统日历（专属日历，应用退出后仍由系统提醒）
- 同步：局域网扫码增量同步、阿里云 OSS 增量同步（可选），支持仅 Wi-Fi 自动同步、同步日志与 OSS 只读 / 编辑态；图片按原文件名上传并按压缩地址加载，超过 20MB 的附件默认过滤，知识库结构随同步下发
- 桌面设置中心：左侧 7 大分类（知识库 / 外观 / 笔记与编辑 / 功能模块 / 快捷与连接 / 同步与数据 / 账户与关于）、设置搜索与底部完成栏
- 移动端：毛玻璃悬浮底栏（设置可切换）、知识库、项目需求看板与轻量化交互、图片默认占位按需加载、App 内检查更新与下载安装、Android 12+ 冷启动直达过渡页
- 检查更新（GitHub）：PC 端「设置 → 账户与关于 → 检查更新」拉取 GitHub 最新 Release 并下载对应平台安装包；移动端从 GitHub 检查更新，支持 Web 页面包应用内热更新（免重装 APK）与 APK 应用内下载安装

## 示例数据与隐私

- 首次启动默认开启**示例数据**（笔记、小记、待办、日程、联系人、项目），内容全部为虚构的引导示例，不包含任何真实用户的笔记、联系人、账号密钥或数据库内容。
- 可在「设置 → 示例数据」关闭开关或点击「一键删除示例数据」，仅删除内置示例，不影响你自行创建的内容；重新开启后会恢复示例。
- 本仓库为开源版本，不包含任何个人数据、本地数据库、附件或真实云服务凭据。

## PC 端开发与构建（desktop/）

```bash
cd desktop
npm install
npm run build        # 生成 dist/ 并执行 Tauri 构建
```

- 入口页面：`desktop/云猫笔记.html`，主逻辑：`desktop/app.js`
- 原生壳：`desktop/src-tauri/`
- 本地打包（复用本机工具链）：在仓库根目录执行 `bash scripts/build-mac.sh`
- 更多说明见 `desktop/README.md`、`desktop/TAURI.md`、`desktop/MCP.md`

## 移动端开发与构建（mobile/）

```bash
cd mobile
./build-apk.sh       # 同步 Web 资源并构建 Android APK
```

- Web 资源：`mobile/www/`
- Android 工程：`mobile/android/`
- 包名：`com.yunmao.notes.mobile`
- 应用内更新（开源版）：设置 → 关于 → 检查更新读取 GitHub 仓库 `superxu001/cloudcat-notes` 的最新 Release（不依赖 OSS 配置）；Release 资产命名约定：`cloudcat-notes-<tag>-android.apk`（APK 更新）、`cloudcat-notes-<tag>-web.zip`（Web 页面包热更新，免重装 APK）。发布页面包：`node mobile/publish-web-update-github.mjs --tag v1.3.0 --notes "更新说明"`（`GITHUB_TOKEN` 自动上传，`--dry-run` 只生成 zip）
- 更多说明见 `mobile/README.md`

## 版本

v1.3.0（云电脑开源版版本号独立维护）
