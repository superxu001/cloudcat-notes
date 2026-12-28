#!/usr/bin/env bash
# 云猫笔记 · 云电脑开源版 · Windows 交叉打包（macOS 本机 → x86_64-pc-windows-msvc）
#
# 说明：本机目前没有可复用的 Windows 交叉编译工具链（CloudCat/Native/_历史版本/Windows 还是预留目录，
#       ~/.cargo 里也没有 cargo-xwin）。本脚本先做依赖检查，缺什么会直接列出，不会自动下载安装。
# 需要的一次性前置：
#   rustup target add x86_64-pc-windows-msvc
#   cargo install cargo-xwin --locked
#   llvm-rc / lld-link / clang-cl（LLVM，cargo-xwin 会用；可用 brew install llvm 或 Xcode 的 llvm）
#   makensis（NSIS；本机 electron-builder 缓存里有：~/Library/Caches/electron-builder/nsis/nsis-3.0.4.1/mac/makensis）
#
# 用法：bash scripts/build-windows.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
NATIVE="${CLOUDCAT_NATIVE:-$(cd "$ROOT/.." && pwd)/Native}"
VERSION="$(tr -d '[:space:]' < "$ROOT/VERSION")"
OUT="$ROOT/release/$VERSION"
mkdir -p "$OUT"

export PATH="$NATIVE/desktop/node_modules/.bin:$HOME/.cargo/bin:/opt/homebrew/bin:$PATH"

NSIS_CACHE="$HOME/Library/Caches/electron-builder/nsis/nsis-3.0.4.1/mac"
if ! command -v makensis >/dev/null 2>&1 && [ -x "$NSIS_CACHE/makensis" ]; then
  export PATH="$NSIS_CACHE:$PATH"
fi

MISSING=0
need() { # name, hint
  if ! command -v "$1" >/dev/null 2>&1; then
    echo "  [缺失] $1 —— $2" >&2
    MISSING=1
  fi
}

echo "==> 检查 Windows 交叉编译依赖"
need cargo-xwin "cargo install cargo-xwin --locked"
need llvm-rc    "LLVM（brew install llvm 或 Xcode 自带）"
need lld-link   "LLVM"
need clang-cl   "LLVM"
need makensis   "NSIS（本机缓存：$NSIS_CACHE）"
if ! rustup target list --installed 2>/dev/null | grep -qx 'x86_64-pc-windows-msvc'; then
  echo "  [缺失] Rust 目标 x86_64-pc-windows-msvc —— rustup target add x86_64-pc-windows-msvc" >&2
  MISSING=1
fi

if [ "$MISSING" != "0" ]; then
  echo "==> Windows 交叉编译工具链不完整，已退出（可继续用云主机上配好的 cargo-xwin + NSIS 流程打包）" >&2
  exit 1
fi

cd "$ROOT/desktop"
echo "==> 1/2 准备前端 dist"
node scripts/prepare-web.mjs

echo "==> 2/2 tauri build（cargo-xwin + NSIS）"
tauri build --runner cargo-xwin --target x86_64-pc-windows-msvc --bundles nsis

TRIPLE_DIR="$ROOT/desktop/src-tauri/target/x86_64-pc-windows-msvc/release"
SETUP="$(ls -t "$TRIPLE_DIR"/bundle/nsis/*.exe 2>/dev/null | head -1 || true)"
PORTABLE="$TRIPLE_DIR/cloudcat.exe"
if [ -z "$SETUP" ] || [ ! -f "$PORTABLE" ]; then
  echo "构建产物缺失：$SETUP 或 $PORTABLE" >&2
  exit 1
fi

cp "$SETUP" "$OUT/云猫笔记-$VERSION-windows-x64-setup.exe"
cp "$PORTABLE" "$OUT/云猫笔记-$VERSION-windows-x64-portable.exe"
echo "==> 完成："
ls -lh "$OUT"