#!/usr/bin/env bash
# 把 android/java 下的宿主 Java 类编译成 `android/libraries/miniapp-activity.jar`。
#
# 为什么需要它：`nsh package --target android` 只接受 jar/aar/dex 形式的 Java
# 库（`nsh.json android.libraries`），不编译 Java 源码。这里的类只有两件事：
# 建 NSH 的 trust store、设能力天花板、runPackage，其余全走 NSH 现成实现。
#
# 依赖：JDK 21（JAVA_HOME 或 /opt/homebrew/opt/openjdk@21）与
#       `nsh.aar` 里的 `classes.jar`（从 NSH 0.11.1 Release 取，缓存到
#       `.nsh/android/nsh-embed/`，不入库）。
#
# 用法：`./scripts/build-miniapp-activity.sh`
set -euo pipefail
cd "$(dirname "$0")/.."

NSH_VERSION="${NSH_VERSION:-0.11.1}"
CACHE=".nsh/android/nsh-embed"
JAR_OUT="android/libraries/miniapp-activity.jar"

JAVA_HOME="${JAVA_HOME:-/opt/homebrew/opt/openjdk@21}"
if ! "$JAVA_HOME/bin/javac" -version >/dev/null 2>&1; then
  echo "找不到 javac：请设置 JAVA_HOME（当前 $JAVA_HOME）" >&2
  exit 1
fi

if [ ! -f "$CACHE/classes.jar" ]; then
  echo "读取 nsh.aar（v${NSH_VERSION}）…"
  mkdir -p "$CACHE"
  ZIP="$CACHE/nsh-embed-android.zip"
  if [ ! -f "$ZIP" ]; then
    env -u http_proxy -u https_proxy -u all_proxy \
      curl -fsSL -o "$ZIP" \
      "https://github.com/longbridge/nsh/releases/download/v${NSH_VERSION}/nsh-embed-android.zip"
  fi
  rm -rf "$CACHE/aar"
  unzip -o -q "$ZIP" 'nsh-embed-android/nsh.aar' -d "$CACHE"
  unzip -o -q "$CACHE/nsh-embed-android/nsh.aar" classes.jar -d "$CACHE"
  rm -rf "$CACHE/nsh-embed-android"
fi

ANDROID_SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-/opt/homebrew/share/android-commandlinetools}}"
ANDROID_JAR="$(ls -d "$ANDROID_SDK"/platforms/android-*/android.jar 2>/dev/null | sort -V | tail -1)"
if [ -z "$ANDROID_JAR" ]; then
  echo "找不到 android.jar：请安装 SDK platform（ANDROID_HOME=$ANDROID_SDK）" >&2
  exit 1
fi

# 每次从空目录编译，避免删掉的内部类残留在 jar 里。
rm -rf "$CACHE/classes"
mkdir -p android/libraries "$CACHE/classes"
"$JAVA_HOME/bin/javac" \
  --release 17 -encoding UTF-8 \
  -cp "$CACHE/classes.jar:$ANDROID_JAR" \
  -d "$CACHE/classes" \
  android/java/com/gaubee/x/gaubee/MiniAppActivity.java
"$JAVA_HOME/bin/jar" cf0 "$JAR_OUT" -C "$CACHE/classes" .
# `cf0` 不压缩：几个类只有几 KB，而未压缩的 ZIP 条目能被单测直接读出来做
# 内容校验（`MiniAppActivity.class` 的常量池里能看到实际编译进去的 root/天花板），
# 拉住「改了 Java 源却没重建 jar」的漂移。
echo "已写出 $JAR_OUT"
