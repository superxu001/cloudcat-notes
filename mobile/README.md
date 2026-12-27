# 云猫笔记 · 移动端（Android）· v1.1.0

手机端，不是把电脑界面缩小。

把云猫笔记装进口袋：打开就能记、能查、能安排。数据只保存在你自己的手机里，不上传，也不经过第三方服务；不注册、不登录也能一直用下去。想和电脑同步时，在同一个 Wi-Fi 下扫码直连，或者使用自己的 OSS。

- 官网：<https://superxu001.github.io/cloudcat-notes-site/>
- APK 下载：[云猫笔记-Android-v1.1.0.apk](./云猫笔记-Android-v1.1.0.apk)

基于 Android 原生 WebView 壳打包，Web 资源位于 `www/`，Android 工程位于 `android/`。

## 目录说明

| 路径 | 说明 |
| --- | --- |
| `www/` | 移动端 Web 资源（`app.js`、`mobile.js`、`mobile-store.js`、`index.html` 及内嵌模块页面） |
| `android/` | Android 原生 WebView 壳工程（Java + Gradle） |
| `build-apk.sh` | 同步 Web 资源并构建 APK |
| `sync-web.mjs` | 从桌面前端同步 Web 资源并注入移动端适配层 |
| `pc-sync.mjs` | 电脑端局域网同步服务（只读读取电脑端数据，供手机扫码拉取） |
| `publish-update.mjs` | 发布 APK 与 `latest.json` 到 OSS，供 App 内「检查更新」使用 |
| `publish-web-update.mjs` | 将 `www/` 打成 Web 页面包并发布 `web-latest.json`，供客户端免安装热更新页面 |
| `boot-splash.html` | 冷启动过渡背景片段 |

## 构建

```bash
./build-apk.sh
```

产物默认输出为 `云猫笔记-Android-v1.1.0.apk`。Android 工程包名 `com.yunmao.notes.mobile`，最低系统 Android 8.0（API 26），targetSdk 37。

Linux 环境构建需自行准备 JDK 17+、Android SDK Platform 37.0 / Build-Tools 37.0.0 与 Gradle 9.3.1，并通过 `JAVA_HOME`、`ANDROID_HOME`、`GRADLE_BIN` 指定路径后执行：

```bash
./build-apk.sh --online --skip-sync
```

## 功能概览

- **按手机习惯设计的界面**：默认底部导航为笔记 / 小记 / 日程 / 待办 / 项目，打开笔记先看到干净的阅读界面，想改再点小笔；右上角搜索能一次找到所有内容。
- **底部可配置导航 + 悬浮 FAB**：默认笔记 / 小记 / 日程 / 待办 / 项目，可在「设置 → 底部功能」增删（可选联系人）并排序，超过 5 个时显示前 4 个 +「更多」。
- **设置页**：全屏卡片分组 + 二级页面（外观 / 功能 / 底部功能 / 粘贴 / 手机同步 / 数据与存储 / 关于云猫笔记）。
- **待办**：滴答式界面，记住上次打开的工作区 / 清单 / 智能视图。
- **笔记 / 小记 / 日程 / 项目 / 联系人**：独立全局搜索、全屏表单、阅读与编辑双态、长按操作等移动端交互。
- **本地存储与同步**：数据保存在应用私有 SQLite 数据库 `cloudcat.db`，离线可用；同步是可选功能，支持同一 Wi-Fi 下扫码直连，或使用自己的 OSS（配置可在设置中维护），可开启「仅 Wi‑Fi 自动同步」；默认不加载图片，含图片笔记显示占位图标，点击或下载后再展示；设置中可切换毛玻璃悬浮底栏效果。

## 应用内更新

- 设置 → 关于云猫笔记 → 检查更新会读取 OSS 上的 `app/latest.json`，下载 APK 并校验 SHA-256 后调起系统安装器。
- 使用 `node publish-update.mjs --apk 云猫笔记-Android-v1.1.0.apk` 发布新版本（默认读取 `~/.config/cloudcat/oss-config.json`，也可用 `--config` 指定，凭据不会写入仓库）。
- **Web 页面包热更新**：原生壳启动时优先加载应用私有目录的页面包（`files/web/current`），无页面包时加载内置 assets；检查更新先查 `app/web-latest.json`，有兼容当前客户端且 `webCode` 更大的页面包时，下载 zip、校验 SHA-256、解压后切换页面，无需重装 APK；新页面 15 秒内未向原生确认（例如 JS 语法错误）则自动回退上一版或内置页面；切换时迁移本地界面偏好（主题、底栏配置、待办上次视图等）。使用 `node publish-web-update.mjs --web-version v1.1.0-web.1 --web-code 2 --notes "更新说明"` 发布。
- Android 12+ 冷启动采用透明图标 + 同色背景，直接衔接应用内过渡页。

## 隐私说明

- 不注册、不登录、不绑账号，数据默认保存在手机本地，离线可用。
- 同步是可选功能：同一个 Wi-Fi 下扫码直连，电脑端数据只读；也可以使用自己的 OSS，数据不经过第三方服务。
- 首次启动默认开启虚构示例数据（笔记、小记、待办、日程、联系人、项目），可在「设置 → 示例数据」关闭或一键删除；示例数据不包含任何真实用户的笔记、联系人、账号密钥或数据库内容。
- 本仓库不包含任何个人数据、本地数据库、附件或真实云服务凭据。
