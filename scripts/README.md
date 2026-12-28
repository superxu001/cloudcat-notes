# 云猫笔记 · 云电脑开源版 · 本地打包与版本管理

源码在上一级目录（`desktop/`、`mobile/`）；本目录是本机（macOS）的打包与版本管理脚本。
打包工具**全部复用本机 / CloudCat/Native 已有的**，不重新安装、不重新下载。

## 复用的工具链

| 工具 | 位置 |
| --- | --- |
| Tauri CLI | `../Native/desktop/node_modules/.bin/tauri`（@tauri-apps/cli） |
| Rust / cargo | `~/.cargo`（rustc 1.100.1，目标 aarch64-apple-darwin） |
| Android SDK | `~/Library/Android/sdk`（platform android-37.0、build-tools 37.0.0、NDK 27.1） |
| Gradle | `~/.gradle/wrapper/dists/gradle-9.3.1-bin/*/gradle-9.3.1/bin/gradle` |
| JDK | `/Library/Java/JavaVirtualMachines/jdk-18.0.1.1.jdk/Contents/Home` |
| Gradle 依赖缓存 | `~/.gradle/caches`（AGP 9.1.1 已缓存，Android 打包默认 `--offline`） |

可用 `CLOUDCAT_NATIVE`、`JAVA_HOME`、`ANDROID_HOME`、`GRADLE_BIN` 覆盖默认路径。

## 打包

```bash
# macOS → release/v1.2.0/云猫笔记-v1.2.0-macOS-arm64.dmg 和 .app.zip
bash scripts/build-mac.sh

# Android → release/v1.2.0/云猫笔记-Android-v1.2.0.apk
bash scripts/build-android.sh          # 直接用现成 mobile/www
bash scripts/build-android.sh --sync   # 先由 desktop/dist 同步 mobile/www 再打包

# Windows（交叉编译）→ release/v1.2.0/云猫笔记-v1.2.0-windows-x64-setup.exe 和 -portable.exe
bash scripts/build-windows.sh
```

### Windows 的前置说明

本机（Mac）目前没有可复用的 Windows 交叉编译工具链：`CloudCat/Native/_历史版本/Windows/` 仍是预留目录，
`~/.cargo` 里也没有 `cargo-xwin` 和 `x86_64-pc-windows-msvc` 目标。`build-windows.sh` 会先检查依赖、缺什么直接列出（不会自动下载）。
两条路：

1. 用 GitHub Actions 的 `windows-latest` runner 构建（`npx tauri build --bundles nsis`），v1.2.0 起的 Windows 安装包由该方式产出；
2. 在本机一次性补装 `rustup target add x86_64-pc-windows-msvc`、`cargo install cargo-xwin --locked` 等，之后用 `build-windows.sh`。

## 版本管理（参考 Native）

- 每个版本归档到 `_历史版本/V<版本>-baseline-<YYYYMMDD>/`，含源码快照、`baseline-manifest.json` 和同名 zip，详见 `_历史版本/README.md`。
- 更新 `VERSION` 并打完包后执行：

```bash
node scripts/baseline.mjs              # 生成新基线（源码快照 + manifest + zip）
node scripts/baseline.mjs --no-zip     # 只建目录不打包 zip
node scripts/baseline.mjs --date 20261227
```
