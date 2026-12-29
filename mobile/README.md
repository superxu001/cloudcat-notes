# 云猫笔记 · 移动端（Android）· v1.3.0

基于 Android 原生 WebView 壳打包的移动端应用，Web 资源位于 `www/`，Android 工程位于 `android/`。

## 目录说明

| 路径 | 说明 |
| --- | --- |
| `www/` | 移动端 Web 资源（`app.js`、`mobile.js`、`mobile-store.js`、`index.html` 及内嵌模块页面） |
| `android/` | Android 原生 WebView 壳工程（Java + Gradle） |
| `build-apk.sh` | 同步 Web 资源并构建 APK（读取根目录 `VERSION` 命名产物） |
| `sync-web.mjs` | 从桌面前端同步 Web 资源并注入移动端适配层 |
| `pc-sync.mjs` | 电脑端局域网同步服务（只读读取电脑端数据，供手机扫码拉取） |
| `publish-web-update-github.mjs` | 将 `www/` 打成 Web 页面包并上传到 GitHub Release（`cloudcat-notes-<tag>-web.zip`），供开源版客户端免安装热更新页面 |
| `boot-splash.html` | 冷启动过渡背景片段 |

## 构建

```bash
./build-apk.sh
```

产物默认输出为 `云猫笔记-Android-v1.3.0.apk`。Android 工程包名 `com.yunmao.notes.mobile`，最低系统 Android 8.0（API 26），targetSdk 37；版本号 `versionCode 10300` / `versionName v1.3.0`。

Linux 环境构建需自行准备 JDK 17+、Android SDK Platform 37.0 / Build-Tools 37.0.0 与 Gradle 9.3.1，并通过 `JAVA_HOME`、`ANDROID_HOME`、`GRADLE_BIN` 指定路径后执行：

```bash
./build-apk.sh --online --skip-sync
```

## 功能概览

- **底部可配置导航 + 悬浮 FAB**：默认笔记 / 小记 / 日程 / 待办 / 项目，可在「设置 → 底部功能」增删（可选联系人）并排序，超过 5 个时显示前 4 个 +「更多」。
- **知识库**：支持多个知识库、知识库首页与全部知识库页、笔记/文件夹跨库移动，目录与文档设置随电脑同步下发。
- **项目与需求**：项目需求看板、需求详情、产品/研发/测试/业务四类负责人，移动端轻量化布局与交互。
- **联系人**：全屏新建/编辑表单（顶部取消/保存）、长按时长阈值防误触、看板新增入口等移动端交互。
- **设置页**：全屏卡片分组 + 二级页面（外观 / 功能 / 底部功能 / 粘贴 / 手机同步 / 数据与存储 / 关于云猫笔记）。
- **待办**：清单式界面，记住上次打开的工作区 / 清单 / 智能视图。
- **笔记 / 小记 / 日程 / 项目 / 联系人**：独立全局搜索、全屏表单、阅读与编辑双态、长按操作等移动端交互。
- **存储与同步**：笔记数据保存在应用私有 SQLite 数据库 `cloudcat.db`，离线可用；支持局域网扫码增量同步与阿里云 OSS 增量同步（配置可在设置中维护），可开启「仅 Wi‑Fi 自动同步」；支持笔记、目录、知识库、日程、小记、待办、项目、需求、联系人与设置同步；图片默认不加载，点击或下载后再展示；超过 20MB 的附件默认过滤；设置中可切换毛玻璃悬浮底栏效果。

## 应用内更新（开源版 · GitHub Release）

- 设置 → 关于云猫笔记 → 检查更新读取 GitHub 仓库 `superxu001/cloudcat-notes` 的最新 Release（`releases/latest`），**不依赖 OSS 配置**：
  - Release 带有 `cloudcat-notes-<tag>-web.zip` 且 `webCode` 大于客户端当前页面包版本 → 下载页面包 zip、校验 SHA-256、解压后切换页面，**应用内热更新、免重装 APK**；
  - 否则若带 `cloudcat-notes-<tag>-android.apk` 且版本高于当前安装包 → 应用内下载 APK 并调起系统安装器覆盖安装。
- 版本号约定：`webCode`（页面包版本）与 `versionCode` 一致，由 tag 推导：`主*10000 + 次*100 + 修订`（如 `v1.3.0` → `10300`）；每次发版时把 `www/mobile.js` 里的 `MOBILE_WEB_BUILD` 同步为该版本号。
- 页面包 zip 根目录附带 `web-bundle.json`（`webCode` / `webVersion` / `minNativeVersionCode`）：客户端安装前会校验 `minNativeVersionCode`，当前 APK 版本过低时提示先更新客户端（此时检查更新里若同时存在新版 APK，会切换为 APK 更新）。
- 发布页面包：`node publish-web-update-github.mjs --tag v1.3.0 --notes "更新说明"`（默认读取 `mobile/www` 与根目录 `VERSION`；设置 `GITHUB_TOKEN` / `GH_TOKEN` 后自动上传并覆盖同名资产，`--dry-run` 只生成 zip，无 token 时打印 `gh release upload` 命令）。
  - 默认 `minNativeVersionCode` = 本 tag 的 `versionCode`（旧客户端会转为 APK 更新）；若只是 Web 改动且兼容旧客户端，发布时加 `--min-native 10200`（旧客户端版本号）或 `--min-native 0`（不限制），旧版 APK 就能直接热更新页面、免重装。
- **热更新安全机制**：原生壳启动时优先加载应用私有目录的页面包（`files/web/current`），无页面包时加载内置 assets；新页面 15 秒内未向原生确认（例如 JS 语法错误）则自动回退上一版或内置页面；切换时迁移本地界面偏好（主题、底栏配置、待办上次视图等）。
- Android 12+ 冷启动采用透明图标 + 同色背景，直接衔接应用内过渡页。

## 示例数据与隐私

- 首次启动默认开启虚构示例数据（笔记、小记、待办、日程、联系人、项目），可在「设置 → 示例数据」关闭或一键删除。
- 示例数据不包含任何真实用户的笔记、联系人、账号密钥或数据库内容。
- 本仓库不包含任何个人数据、本地数据库、附件或真实云服务凭据。
