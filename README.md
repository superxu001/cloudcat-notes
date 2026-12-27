# 云猫笔记（CloudCat Notes）· v1.1.0

> 把笔记、日程、待办收进一个安静的工作台。

云猫笔记是一款**本地优先**的跨端知识工作台：文档、小记、日程、待办、项目、画板、思维笔记与联系人，全在一个软件里。支持 Windows、macOS（Apple 芯片）和 Android，数据只存在你自己的电脑和手机里，不经过第三方服务。

**官网与界面预览：** <https://superxu001.github.io/cloudcat-notes-site/>

## 功能一览

- **文档 · 数据表**：富文本、引用、高亮与图标库；插入数据表就是结构化记录，字段、筛选和看板视图都支持。
- **小记**：一个输入框随手记；`#标签` 自动归类，图片可粘贴、可拖拽，`⌘ + Enter` 保存。
- **日程**：迷你月历配月 / 周 / 日视图，点日期直接新建；支持订阅外部日历（只读）。
- **待办**：今天、最近 7 天、收集箱与自定义清单；标签、摘要、已完成归档一应俱全。
- **项目**：需求卡片、优先级、进度与里程碑自动汇总；每个项目聚合笔记、待办、日程和成员。
- **画板**：无限画布，支持泳道流程图、便签、连线与箭头，配模板库、缩略图与缩放。
- **思维笔记**：左边写大纲，右边实时长成思维导图；多色分支区分层级，折叠、调整都顺手。
- **联系人**：记录联系人档案与备注；正文里 `@` 某人，相关笔记都会出现在他的主页。

## 手机端

Android 版按手机习惯重新设计，不是把电脑界面缩小：默认底部是笔记、小记、日程、待办、项目；打开笔记先看到干净的阅读界面，想改再点小笔；右上角搜索能一次找到所有内容。数据存在手机本地，离线照常写；想和电脑同步时，扫一下二维码就行。

## 数据与隐私

- **数据在自己手里**：笔记默认保存在自己的电脑和手机里，不上传云端，也没有我们的服务器。
- **不注册、不登录、不绑账号**：打开就能写、能查、能整理。
- **同步是可选项**：同一个 Wi-Fi 下扫码直连，电脑端数据只读，不会被手机改掉；也可以用自己的 OSS，数据只进自己的存储桶，不经过第三方服务。
- **离线可用**：不同步也能写、能查、能整理，断网照常使用，同步随时可以关掉。

## 下载

三端安装包均已开放下载，版本说明与 SHA-256 校验值见 [GitHub Releases v1.1.0](https://github.com/superxu001/cloudcat-notes/releases/tag/v1.1.0)。

| 平台 | 系统要求 | 安装包 |
| --- | --- | --- |
| Windows | Windows 10 / 11 · 64 位 | [安装版 3.8 MB](https://github.com/superxu001/cloudcat-notes/releases/download/v1.1.0/cloudcat-notes-v1.1.0-windows-x64-setup.exe) · [免安装版 8.4 MB](https://github.com/superxu001/cloudcat-notes/releases/download/v1.1.0/cloudcat-notes-v1.1.0-windows-x64-portable.exe) |
| macOS | macOS 12+ · Apple 芯片（arm64） | [dmg 4.9 MB](https://github.com/superxu001/cloudcat-notes/releases/download/v1.1.0/cloudcat-notes-v1.1.0-macOS-arm64.dmg) · [app.zip 4.5 MB](https://github.com/superxu001/cloudcat-notes/releases/download/v1.1.0/cloudcat-notes-v1.1.0-macOS-arm64.app.zip) |
| Android | Android 8.0+ | [APK 2.0 MB](mobile/云猫笔记-Android-v1.1.0.apk) |

Android 安装包同时放在仓库的 [`mobile/`](mobile/) 目录中。

## 项目结构

```
cloudcat-notes/
├── VERSION                 # 版本号：v1.1.0
├── README.md
├── desktop/                # 桌面端（Windows / macOS，Tauri 2）
└── mobile/                 # 移动端（Android）
```

## 开发与构建

桌面端基于 HTML + JavaScript 与 Tauri 2 原生壳，移动端基于 Android WebView + SQLite。

### 桌面端（desktop/）

```bash
cd desktop
npm install
npm run build        # 生成 dist/ 并执行 Tauri 构建
```

- 入口页面：`desktop/云猫笔记.html`，主逻辑：`desktop/app.js`
- 原生壳：`desktop/src-tauri/`
- 更多说明见 `desktop/README.md`、`desktop/TAURI.md`

### 移动端（mobile/）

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

## 开源与隐私

本仓库为开源版本，不包含任何个人数据、本地数据库、附件或真实云服务凭据。首次启动的引导内容均为虚构示例，可在「设置 → 示例数据」关闭或一键删除；示例不会写入任何真实用户内容。

## 版本

v1.1.0（开源版版本号独立维护）
