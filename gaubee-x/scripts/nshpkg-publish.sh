#!/usr/bin/env bash
# 把单个应用目录打成签名的 .nshpkg，并用 root.pub 验证。
#
#   ./scripts/nshpkg-publish.sh <app-dir> [--out DIR]
#
# 应用目录必须有 nsh.json（id/version/build）；密钥从 .keys 加密 zip 临时解出。
# 约定：每个应用一个包，id 形如 com.gaubee.x.<app>，证书覆盖 com.gaubee.x.*。
set -euo pipefail

HERE="$(cd "$(dirname "$0")/.." && pwd)"
APP_DIR="${1:-}"
[[ -n "$APP_DIR" ]] || { echo "usage: $0 <app-dir> [--out DIR]" >&2; exit 2; }
shift || true
OUT_DIR="$HERE/dist/nshpkg"
if [[ "${1:-}" == "--out" && -n "${2:-}" ]]; then OUT_DIR="$2"; fi
APP_DIR="$(cd "$APP_DIR" && pwd)"
[[ -f "$APP_DIR/nsh.json" ]] || { echo "error: $APP_DIR/nsh.json not found" >&2; exit 1; }
mkdir -p "$OUT_DIR"

"$HERE/scripts/nshpkg-keyring.sh" with-keys -- bash -lc '
  set -euo pipefail
  keys="$NSHPKG_KEY_DIR"
  app_dir="$1"; out_dir="$2"
  id=$(python3 -c "import json,sys; print(json.load(open(sys.argv[1]))[\"id\"])" "$app_dir/nsh.json")
  build=$(python3 -c "import json,sys; print(json.load(open(sys.argv[1]))[\"build\"])" "$app_dir/nsh.json")
  pkg="$out_dir/${id}-${build}.nshpkg"
  nsh publish "$app_dir" --key "$keys/release.secret" --cert "$keys/release.cert" -o "$pkg"
  nsh verify "$pkg" --root "$keys/root.pub"
  echo "package: $pkg"
' -- "$APP_DIR" "$OUT_DIR"
