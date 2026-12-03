#!/usr/bin/env bash
# gaubee-x nshpkg 密钥环：所有 .secret 都只存在于加密 zip 中。
#
# 存储布局（均不入库）：
#   gaubee-x/.keys/gaubee-x-nshpkg.zip.enc   AES-256 加密后的密钥 zip
#   根目录 .env                               GAUBEE_X_NSHPKG_KEY_PASSPHRASE=...
#
# 用法：
#   ./scripts/nshpkg-keyring.sh init           生成 root/release/update 并封装（已存在则拒绝）
#   ./scripts/nshpkg-keyring.sh status         检查密钥环与 .env 是否就绪（不打印密钥）
#   ./scripts/nshpkg-keyring.sh unlock DIR     解密到 DIR（调用方负责清理）
#   ./scripts/nshpkg-keyring.sh with-keys -- <命令...>
#                                              临时解密、执行命令、退出时自动清理
#   ./scripts/nshpkg-keyring.sh reencrypt      用新的 .env 口令重新加密（换口令时用）
set -euo pipefail

HERE="$(cd "$(dirname "$0")/.." && pwd)"
REPO_ROOT="$(cd "$HERE/.." && pwd)"
ENV_FILE="${GAUBEE_X_ENV_FILE:-$REPO_ROOT/.env}"
KEY_DIR="$HERE/.keys"
ENC_FILE="$KEY_DIR/gaubee-x-nshpkg.zip.enc"
PASS_NAME="GAUBEE_X_NSHPKG_KEY_PASSPHRASE"
APPS="com.gaubee.x.*"
UMASK=077

umask "$UMASK"

fail() { echo "error: $*" >&2; exit 1; }

read_pass() {
  [[ -f "$ENV_FILE" ]] || fail "missing $ENV_FILE"
  local line
  line="$(grep -E "^[[:space:]]*${PASS_NAME}=" "$ENV_FILE" | tail -n 1 || true)"
  [[ -n "$line" ]] || fail "$PASS_NAME is not set in $ENV_FILE"
  local value="${line#*=}"
  value="${value%$'\r'}"
  value="${value#\"}"; value="${value%\"}"
  value="${value#\'}"; value="${value%\'}"
  [[ ${#value} -ge 24 ]] || fail "$PASS_NAME must be at least 24 characters"
  printf '%s' "$value"
}

require_cmds() {
  for cmd in "$@"; do command -v "$cmd" >/dev/null 2>&1 || fail "missing command: $cmd"; done
}

cmd_init() {
  require_cmds nsh zip unzip openssl
  [[ -f "$ENC_FILE" ]] && fail "$ENC_FILE already exists; use reencrypt or move it first"
  local pass tmp
  pass="$(read_pass)"
  tmp="$(mktemp -d)"
  # shellcheck disable=SC2064  # expand the path now: the local is gone at EXIT
  trap "rm -rf '$tmp'" EXIT
  mkdir -p "$tmp/keys"
  local k="$tmp/keys"

  echo "generating root / release / update keys..."
  nsh keygen "$k/root" >/dev/null
  nsh keygen "$k/release" >/dev/null
  nsh keygen "$k/update" >/dev/null
  nsh certify --root "$k/root.secret" --key "$k/release.pub" \
    --apps "$APPS" -o "$k/release.cert" >/dev/null

  cat > "$k/README.md" <<EOF
# gaubee-x nshpkg keyring

- root.secret: 离线根密钥，只用来签发/轮换 release key；泄露等于所有安装包被接管。
- release.secret + release.cert: 签 nshpkg；证书覆盖 ${APPS}。
- update.secret + update.pub: 签 OTA latest.json（如启用）。
- 生成时间: $(date -u +%Y-%m-%dT%H:%M:%SZ)
- 轮换：重新 init 后，用新 root.pub 更新宿主 nsh.json 的 updater.packages.roots。
EOF

  ( cd "$tmp" && zip -q -r -X keys.zip keys )
  mkdir -p "$KEY_DIR"
  printf '%s' "$pass" | openssl enc -aes-256-cbc -pbkdf2 -iter 310000 -salt \
    -in "$tmp/keys.zip" -out "$ENC_FILE" -pass stdin
  chmod 600 "$ENC_FILE"
  echo "wrote $ENC_FILE"
  echo "passphrase stays only in $ENV_FILE"
}

cmd_unlock() {
  require_cmds openssl unzip
  local dest="${1:-}"
  [[ -n "$dest" ]] || fail "usage: $0 unlock DIR"
  [[ -f "$ENC_FILE" ]] || fail "missing $ENC_FILE"
  local pass tmp
  pass="$(read_pass)"
  tmp="$(mktemp)"
  # shellcheck disable=SC2064
  trap "rm -f '$tmp'" EXIT
  printf '%s' "$pass" | openssl enc -d -aes-256-cbc -pbkdf2 -iter 310000 \
    -in "$ENC_FILE" -out "$tmp" -pass stdin
  mkdir -p "$dest"
  chmod 700 "$dest"
  unzip -q -o "$tmp" -d "$dest"
  find "$dest" -type f -exec chmod 600 {} +
  echo "$dest/keys"
}

cmd_with_keys() {
  [[ "${1:-}" == "--" ]] || fail "usage: $0 with-keys -- <command...>"
  shift
  [[ $# -gt 0 ]] || fail "missing command"
  local tmp
  tmp="$(mktemp -d)"
  # shellcheck disable=SC2064  # expand the path now: the local is gone at EXIT
  trap "rm -rf '$tmp'" EXIT
  local keys
  keys="$(cmd_unlock "$tmp")"
  NSHPKG_KEY_DIR="$keys" "$@"
}

cmd_status() {
  echo "env:       $ENV_FILE"
  echo "keyring:   $ENC_FILE"
  if [[ -f "$ENC_FILE" ]]; then
    echo "encrypted: yes ($(wc -c < "$ENC_FILE" | tr -d ' ') bytes)"
  else
    echo "encrypted: no"
  fi
  if grep -qE "^[[:space:]]*${PASS_NAME}=" "$ENV_FILE" 2>/dev/null; then
    echo "passphrase: set"
  else
    echo "passphrase: missing ($PASS_NAME)"
  fi
}

cmd_reencrypt() {
  require_cmds openssl unzip zip
  [[ -f "$ENC_FILE" ]] || fail "missing $ENC_FILE"
  local pass tmp
  pass="$(read_pass)"
  tmp="$(mktemp -d)"
  # shellcheck disable=SC2064  # expand the path now: the local is gone at EXIT
  trap "rm -rf '$tmp'" EXIT
  local keys
  keys="$(cmd_unlock "$tmp/unpacked")"
  ( cd "$tmp/unpacked" && zip -q -r -X "$tmp/keys.zip" keys )
  printf '%s' "$pass" | openssl enc -aes-256-cbc -pbkdf2 -iter 310000 -salt \
    -in "$tmp/keys.zip" -out "$ENC_FILE" -pass stdin
  chmod 600 "$ENC_FILE"
  echo "re-encrypted $ENC_FILE"
}

case "${1:-}" in
  init) shift; cmd_init "$@" ;;
  unlock) shift; cmd_unlock "$@" ;;
  with-keys) shift; cmd_with_keys "$@" ;;
  status) shift; cmd_status "$@" ;;
  reencrypt) shift; cmd_reencrypt "$@" ;;
  *)
    sed -n '2,18p' "$0"
    exit 2
    ;;
esac
