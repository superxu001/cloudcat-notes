#!/usr/bin/env bash
# 云猫笔记 · 云电脑开源版 · macOS 本地打包
# 复用 CloudCat/Native 已装好的 @tauri-apps/cli 与 ~/.cargo 里的 Rust 工具链（不重新 npm install / rustup）。
# 用法：bash scripts/build-mac.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
NATIVE="${CLOUDCAT_NATIVE:-$(cd "$ROOT/.." && pwd)/Native}"
VERSION="$(tr -d '[:space:]' < "$ROOT/VERSION")"
VER="${VERSION#v}"
OUT="$ROOT/release/$VERSION"
mkdir -p "$OUT"

TAURI_BIN="$NATIVE/desktop/node_modules/.bin/tauri"
if [ ! -x "$TAURI_BIN" ]; then
  echo "未找到 Native 的 Tauri CLI：$TAURI_BIN" >&2
  exit 1
fi
export PATH="$NATIVE/desktop/node_modules/.bin:$HOME/.cargo/bin:$PATH"

cd "$ROOT/desktop"

echo "==> 1/4 准备前端 dist（node scripts/prepare-web.mjs）"
node scripts/prepare-web.mjs

echo "==> 2/4 tauri build（app + dmg）"
tauri build --bundles app,dmg

APP="$ROOT/desktop/src-tauri/target/release/bundle/macos/云猫笔记.app"
RAW_DMG="$(ls -t "$ROOT"/desktop/src-tauri/target/release/bundle/dmg/*.dmg 2>/dev/null | head -1)"
if [ ! -d "$APP" ] || [ -z "$RAW_DMG" ]; then
  echo "构建产物缺失：$APP 或 bundle/dmg/*.dmg" >&2
  exit 1
fi

echo "==> 3/4 ad-hoc 签名 .app（Tauri 直出可能只有 linker 签名）"
codesign --force --deep --sign - "$APP"
codesign --verify --deep --strict "$APP"

echo "==> 4/4 重打 dmg + 打 .app.zip → $OUT"
STAGE="$(mktemp -d)"
cp -R "$APP" "$STAGE/"
ln -s /Applications "$STAGE/Applications"
FINAL_DMG="$OUT/云猫笔记-$VERSION-macOS-arm64.dmg"
hdiutil create -volname "云猫笔记" -srcfolder "$STAGE" -ov -format UDZO "$FINAL_DMG" >/dev/null
rm -rf "$STAGE"
ditto -c -k --keepParent "$APP" "$OUT/云猫笔记-$VERSION-macOS-arm64.app.zip"

echo "==> 完成："
ls -lh "$OUT"