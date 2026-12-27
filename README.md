# 云猫笔记（CloudCat Notes）· v1.1.0

本地优先的跨端笔记应用：PC 端基于 HTML + JavaScript 与 Tauri 2 原生壳，移动端基于 Android WebView + SQLite。

## 下载安装包

GitHub Releases v1.1.0：<https://github.com/superxu001/cloudcat-notes/releases/tag/v1.1.0>

| 平台 | 文件 |
| --- | --- |
| macOS（Apple Silicon / arm64） | `cloudcat-notes-v1.1.0-macOS-arm64.dmg` |
| macOS 解压版（.app.zip） | `cloudcat-notes-v1.1.0-macOS-arm64.app.zip` |
| Windows x64 安装版 | `cloudcat-notes-v1.1.0-windows-x64-setup.exe` |
| Windows x64 免安装版 | `cloudcat-notes-v1.1.0-windows-x64-portable.exe` |
| Android（APK） | `cloudcat-notes-v1.1.0-android.apk` |

## 目录结构

```
云猫笔记APP/
├── VERSION                 # 版本号：v1.1.0
├── README.md
├── desktop/                # PC 端（macOS / Tauri）源码
└── mobile/                 # 移动端（Android）源码
```

## 功能概览

- 笔记：多级目录、富文本文档、折叠块、表格、数据表、代码块、思维笔记、画板
- 小记：轻量记录流，自动 `#标签` 分类、置顶、连续记录统计
- 待办：工作区 / 清单 / 标签、日期提醒、优先级、看板与列表视图
- 日程：月 / 周 / 日视图、外部日历订阅、事项与笔记双向关联
- 联系人：联系人档案、@ 提及、相关笔记
- 项目：项目看板、需求管理、里程碑、人员、关联笔记 / 待办 / 日程
- 同步：局域网扫码增量同步、阿里云 OSS 增量同步（可选），支持仅 Wi-Fi 自动同步、同步日志与 OSS 只读 / 编辑态
- 提醒：待办与笔记日期到期提醒（桌面系统级本地通知 + 应用内提醒），可设置到期时 / 提前 5 分钟 / 30 分钟 / 1 小时 / 1 天等提醒时间
- 移动端：底部导航可配置（可增删、排序，可选联系人）、全屏卡片式设置页、待办记住上次工作区、毛玻璃悬浮底栏（设置可切换）、默认图片占位与按需加载、编辑前实时拉取、App 内检查更新与下载安装、Web 页面包热更新（免安装更新页面）、Android 12+ 冷启动直达过渡页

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
- 更多说明见 `desktop/README.md`、`desktop/TAURI.md`

## 移动端开发与构建（mobile/）

```bash
cd mobile
./build-apk.sh       # 同步 Web 资源并构建 Android APK
```

- Web 资源：`mobile/www/`
- Android 工程：`mobile/android/`
- 包名：`com.yunmao.notes.mobile`
- 应用内更新发布脚本：`mobile/publish-update.mjs`（需自行提供 OSS 配置，配置不会提交到仓库）
- Web 页面包热更新发布脚本：`mobile/publish-web-update.mjs`（需自行提供 OSS 配置，配置不会提交到仓库）
- 更多说明见 `mobile/README.md`

## 版本

v1.1.0（云电脑开源版版本号独立维护）
