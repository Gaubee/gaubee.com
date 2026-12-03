#!/usr/bin/env bash
# 构建 gaubee-x Web 并同步到 x.gaubee.com 的静态根。
# 前置：本机有 clang/llvm-ar（brew install llvm），服务器别名可用（默认 gaubee-cloud）。
set -euo pipefail
cd "$(dirname "$0")/.."
HOST="${GAUBEE_X_WEB_HOST:-gaubee-cloud}"
REMOTE_DIR="${GAUBEE_X_WEB_DIR:-/opt/sites/x.gaubee.com/index}"

if ! command -v llvm-ar >/dev/null 2>&1; then
  export PATH="/opt/homebrew/opt/llvm/bin:$PATH"
fi
export CC_wasm32_unknown_unknown="${CC_wasm32_unknown_unknown:-$(command -v clang)}"
export AR_wasm32_unknown_unknown="${AR_wasm32_unknown_unknown:-$(command -v llvm-ar)}"

rm -rf .nsh/out/web
nsh package --target web -o .nsh/out/web
WEB_DIR="$(find .nsh/out/web -mindepth 1 -maxdepth 1 -type d | head -n 1)"
test -n "$WEB_DIR" && test -f "$WEB_DIR/index.html"

/usr/bin/ssh -o BatchMode=yes "$HOST" "mkdir -p '$REMOTE_DIR'"
rsync -az --delete --exclude "download/" "$WEB_DIR"/ "$HOST:$REMOTE_DIR/"
/usr/bin/ssh -o BatchMode=yes "$HOST" "chown -R root:root '$REMOTE_DIR' && du -sh '$REMOTE_DIR'"
echo "deployed: https://x.gaubee.com/"
