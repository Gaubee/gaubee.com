#!/usr/bin/env bash
# Android / Web 打包环境（source 本文件后再跑 nsh package）。
#
# 版本约束：本工程为 nsh 0.11.1 混合模板（TSX 根入口 + ext/gaubee-x-native Rust nshm）。
# nsh CLI 必须与依赖的 nsh-core/nsh-engine 版本一致（0.11.1），否则 `nsh package`
# 会因版本不匹配拒绝构建。默认使用 PATH 里的 nsh（先 `nsh --version` 确认 0.11.1）；
# 若本机默认不是 0.11.1，可用 NSH_HOME/NSH_BIN 指向安装目录。
#
#   source scripts/android-env.sh
#   nsh package --target android --abi arm64-v8a -o .nsh/out/android \
#     --keystore "$HOME/.android/debug.keystore" --key-alias androiddebugkey \
#     --keystore-password android
#
# 签名链连续性（重要）：已发布版本用的是固定那把 debug key，
# 证书 SHA-256 = a5916c5d54b053a6960ebe5cbef2c6f3ffa40f6d90db9e576fd0c7e5b2106e1d
# （v0.1.24 实测同值）。换机器构建时**必须**把旧机的 ~/.android/debug.keystore
# 拷过来，否则 nsh 会新建一把随机 debug key，已装用户升级会因签名不匹配被拒。
# 查当前 APK 指纹：apksigner verify --print-certs <apk> | grep -i 'certificate SHA-256'
#
# nsh 0.11.1 默认 targetSdk 36，打包器需要 platforms/android-36/android.jar（旧 0.8.1 是 android-35）；
# 缺平台时 sdkmanager 安装：sdkmanager "platforms;android-36"。
set -euo pipefail

if [ -n "${NSH_HOME:-}" ] && [ -x "${NSH_HOME}/bin/nsh" ]; then
  export PATH="$NSH_HOME/bin:$PATH"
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
# bindgen（quickjs-jit-sys）用系统 clang 时找不到 NDK 的 stdio.h：显式给 sysroot。
export BINDGEN_EXTRA_CLANG_ARGS_aarch64_linux_android="${BINDGEN_EXTRA_CLANG_ARGS_aarch64_linux_android---sysroot=$ANDROID_NDK_HOME/toolchains/llvm/prebuilt/darwin-x86_64/sysroot}"
