#!/usr/bin/env bash
# 云猫笔记 Android APK 一键构建脚本
# 用法：./build-apk.sh [--online] [--skip-sync]
#   --online     允许 Gradle 联网下载依赖（首次在全新机器构建时使用）
#   --skip-sync  跳过从 desktop/dist 同步 mobile/www
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
ANDROID_DIR="$ROOT/android"
VERSION="$(tr -d '[:space:]' < "$ROOT/../VERSION" 2>/dev/null || echo v1.2.0)"
OUT_APK="$ROOT/云猫笔记-Android-$VERSION.apk"
ONLINE=0
SKIP_SYNC=0
for arg in "$@"; do
  case "$arg" in
    --online) ONLINE=1 ;;
    --skip-sync) SKIP_SYNC=1 ;;
    *) echo "未知参数：$arg" >&2; exit 2 ;;
  esac
done

if [ "$SKIP_SYNC" != "1" ] && [ -d "$ROOT/../desktop/dist" ]; then
  echo "==> 同步桌面 Web 产物并注入移动端适配"
  (cd "$ROOT" && node sync-web.mjs)
fi

# Java 17+（优先使用本机 JDK 18；也可通过 JAVA_HOME 指定）
if [ -z "${JAVA_HOME:-}" ]; then
  if [ -x "/Library/Java/JavaVirtualMachines/jdk-18.0.1.1.jdk/Contents/Home/bin/java" ]; then
    export JAVA_HOME="/Library/Java/JavaVirtualMachines/jdk-18.0.1.1.jdk/Contents/Home"
  elif [ -x "/usr/libexec/java_home" ]; then
    export JAVA_HOME="$(/usr/libexec/java_home -v 17+ 2>/dev/null || true)"
  fi
fi

# Android SDK 路径
if [ -z "${ANDROID_HOME:-}" ]; then
  if [ -f "$ANDROID_DIR/local.properties" ]; then
    SDK_LINE="$(grep '^sdk.dir=' "$ANDROID_DIR/local.properties" | head -1 | cut -d= -f2-)"
    export ANDROID_HOME="$SDK_LINE"
  else
    export ANDROID_HOME="$HOME/Library/Android/sdk"
  fi
fi
if [ ! -d "$ANDROID_HOME/platforms/android-37.0" ]; then
  echo "未找到 Android SDK Platform 37.0：$ANDROID_HOME/platforms/android-37.0" >&2
  exit 1
fi

# Gradle 9.3.1（AGP 9.1.1 要求）：优先 gradlew，其次环境变量 GRADLE_BIN，再次本机缓存
GRADLE="${GRADLE_BIN:-}"
if [ -z "$GRADLE" ]; then
  if [ -x "$ANDROID_DIR/gradlew" ]; then
    GRADLE="$ANDROID_DIR/gradlew"
  else
    GRADLE="$(ls -1 "$HOME"/.gradle/wrapper/dists/gradle-9.3.1-bin/*/gradle-9.3.1/bin/gradle 2>/dev/null | head -1 || true)"
  fi
fi
if [ -z "$GRADLE" ] && command -v gradle >/dev/null 2>&1; then GRADLE="$(command -v gradle)"; fi
if [ -z "$GRADLE" ] || [ ! -x "$GRADLE" ]; then
  echo "未找到 Gradle 9.3.1，请设置 GRADLE_BIN 或安装 Gradle 9.3.1" >&2
  exit 1
fi

ARGS=(assembleRelease --console=plain)
if [ "$ONLINE" != "1" ]; then ARGS+=(--offline); fi

echo "==> 构建 Release APK（${GRADLE}）"
(cd "$ANDROID_DIR" && "$GRADLE" "${ARGS[@]}")
cp "$ANDROID_DIR/app/build/outputs/apk/release/app-release.apk" "$OUT_APK"
echo "==> 已生成：$OUT_APK"
ls -lh "$OUT_APK"
