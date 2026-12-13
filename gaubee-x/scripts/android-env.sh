#!/usr/bin/env bash
# Android / Web 打包环境（source 本文件后再跑 nsh package）。
#
# 版本约束：本工程 Cargo.toml 锁 nsh 0.8.1，而系统默认 nsh 可能是 0.9+；
# 0.9 的 `nsh package` 会拒绝 0.8 依赖（"built for another nsh"）。
# 因此默认走隔离的 0.8.1 安装：NSH_HOME=~/.nsh081，其中放了 nsh-android /
# nsh-web 两个 runtime（来自 longbridge/nsh v0.8.1 release 资产）。
# 若本机默认 nsh 已升到 0.8.1，可用 NSH081_HOME= NSH081_BIN= 覆盖为系统安装。
#
#   source scripts/android-env.sh
#   nsh package --target android --abi arm64-v8a -o .nsh/out/android
#
# 打包器硬编码找 platforms/android-35/android.jar，只装 37 会报 missing。
set -euo pipefail

NSH081_HOME="${NSH081_HOME-$HOME/.nsh081}"
NSH081_BIN="${NSH081_BIN-$HOME/.nsh081/bin/nsh}"
if [ -x "$NSH081_BIN" ]; then
  export NSH_HOME="$NSH081_HOME"
  export PATH="$NSH081_HOME/bin:$PATH"
fi

ANDROID_HOME="${ANDROID_HOME-/opt/homebrew/share/android-commandlinetools}"
export ANDROID_HOME
export ANDROID_SDK_ROOT="$ANDROID_HOME"
export ANDROID_NDK_HOME="${ANDROID_NDK_HOME-$ANDROID_HOME/ndk/29.0.14206865}"
export ANDROID_NDK_ROOT="$ANDROID_NDK_HOME"
export JAVA_HOME="${JAVA_HOME-/opt/homebrew/opt/openjdk}"
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/build-tools/37.0.0:/opt/homebrew/opt/llvm/bin:$PATH"

# Rust android target 的 C/AR/linker；wasm 打包用 llvm-ar + 系统 clang。
NDK_BIN="$ANDROID_NDK_HOME/toolchains/llvm/prebuilt/darwin-x86_64/bin"
export CC_aarch64_linux_android="$NDK_BIN/aarch64-linux-android31-clang"
export CXX_aarch64_linux_android="$NDK_BIN/aarch64-linux-android31-clang++"
export AR_aarch64_linux_android="$NDK_BIN/llvm-ar"
export CARGO_TARGET_AARCH64_LINUX_ANDROID_LINKER="$CC_aarch64_linux_android"
export CARGO_TARGET_AARCH64_LINUX_ANDROID_AR="$NDK_BIN/llvm-ar"
export CC_wasm32_unknown_unknown="${CC_wasm32_unknown_unknown-$(xcrun --find clang)}"
export AR_wasm32_unknown_unknown="${AR_wasm32_unknown_unknown-/opt/homebrew/opt/llvm/bin/llvm-ar}"
