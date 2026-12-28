#!/usr/bin/env bash
# 云猫笔记 · 云电脑开源版 · Android 本地打包
# 复用 CloudCat/Native 用过的 JDK 18 / Android SDK / Gradle 9.3.1 与 ~/.gradle 依赖缓存（默认离线）。
# 用法：bash scripts/build-android.sh [--sync] [--online]
#   --sync    先由 desktop/dist 同步 mobile/www（需要先执行 build-mac.sh 生成 dist），默认直接用现成 mobile/www
#   --online  允许 Gradle 联网（一般不需要，本地缓存已齐）
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
VERSION="$(tr -d '[:space:]' < "$ROOT/VERSION")"
OUT="$ROOT/release/$VERSION"
mkdir -p "$OUT"

# 复用本机已装好的 JDK / Android SDK / Gradle（与 Native 一致）
if [ -z "${JAVA_HOME:-}" ] && [ -d "/Library/Java/JavaVirtualMachines/jdk-18.0.1.1.jdk/Contents/Home" ]; then
  export JAVA_HOME="/Library/Java/JavaVirtualMachines/jdk-18.0.1.1.jdk/Contents/Home"
fi
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
if [ -z "${GRADLE_BIN:-}" ]; then
  GRADLE_BIN="$(ls -1 "$HOME"/.gradle/wrapper/dists/gradle-9.3.1-bin/*/gradle-9.3.1/bin/gradle 2>/dev/null | head -1 || true)"
  export GRADLE_BIN
fi

SYNC=0
EXTRA=()
for arg in "$@"; do
  case "$arg" in
    --sync) SYNC=1 ;;
    *) EXTRA+=("$arg") ;;
  esac
done

cd "$ROOT/mobile"
if [ "$SYNC" = "1" ]; then
  bash ./build-apk.sh ${EXTRA[@]+"${EXTRA[@]}"}
else
  bash ./build-apk.sh --skip-sync ${EXTRA[@]+"${EXTRA[@]}"}
fi

cp "$ROOT/mobile/云猫笔记-Android-$VERSION.apk" "$OUT/"
echo "==> 完成：$OUT/云猫笔记-Android-$VERSION.apk"
ls -lh "$OUT"