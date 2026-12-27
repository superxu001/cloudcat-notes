# 云猫笔记 · 移动端（Android）· v1.1.0

基于 Android 原生 WebView 壳打包的移动端应用，Web 资源位于 `www/`，Android 工程位于 `android/`。

## 目录说明

| 路径 | 说明 |
| --- | --- |
| `www/` | 移动端 Web 资源（`app.js`、`mobile.js`、`mobile-store.js`、`index.html` 及内嵌模块页面） |
| `android/` | Android 原生 WebView 壳工程（Java + Gradle） |
| `build-apk.sh` | 同步 Web 资源并构建 APK |
| `sync-web.mjs` | 从桌面前端同步 Web 资源并注入移动端适配层 |
| `pc-sync.mjs` | 电脑端局域网同步服务（只读读取电脑端数据，供手机扫码拉取） |
| `publish-update.mjs` | 发布 APK 与 `latest.json` 到 OSS，供 App 内「检查更新」使用 |
| `boot-splash.html` | 冷启动过渡背景片段 |

## 构建

```bash
./build-apk.sh
```

产物默认输出为 `云猫笔记-Android-v1.1.0.apk`。Android 工程包名 `com.yunmao.notes.mobile`，最低系统 Android 8.0（API 26）。

Linux 环境构建需自行准备 JDK 17+、Android SDK Platform 37.0 / Build-Tools 37.0.0 与 Gradle 9.3.1，并通过 `JAVA_HOME`、`ANDROID_HOME`、`GRADLE_BIN` 指定路径后执行：

```bash
./build-apk.sh --online --skip-sync
```

## 存储与同步

- 笔记数据保存在应用私有 SQLite 数据库 `cloudcat.db`，离线可用。
- 支持局域网扫码增量同步与阿里云 OSS 增量同步（配置可在设置中维护），可开启「仅 Wi‑Fi 自动同步」。
- 支持笔记、目录、日程、小记、待办、项目、需求、联系人与设置同步；手机端独有的修改在合并时保留。
- 默认不加载图片，含图片笔记显示占位图标，点击或下载后再展示。
- 设置中可切换毛玻璃悬浮底栏效果。

## 应用内更新

- 设置 → 关于 → 检查更新会读取 OSS 上的 `app/latest.json`，下载 APK 并校验 SHA-256 后调起系统安装器。
- 使用 `node publish-update.mjs --apk 云猫笔记-Android-v1.1.0.apk` 发布新版本（默认读取 `~/.config/cloudcat/oss-config.json`，也可用 `--config` 指定，凭据不会写入仓库）。
- Android 12+ 冷启动采用透明图标 + 同色背景，直接衔接应用内过渡页。

## 示例数据与隐私

- 首次启动默认开启虚构示例数据（笔记、小记、待办、日程、联系人、项目），可在「设置 → 示例数据」关闭或一键删除。
- 示例数据不包含任何真实用户的笔记、联系人、账号密钥或数据库内容。
- 本仓库不包含任何个人数据、本地数据库、附件或真实云服务凭据。