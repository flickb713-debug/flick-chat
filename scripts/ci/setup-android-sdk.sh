#!/usr/bin/env bash
set -euo pipefail

SDK_ROOT="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-/usr/local/lib/android/sdk}}"
[ -d "$SDK_ROOT" ] || { echo "::error::Android SDK root not found at '$SDK_ROOT'."; exit 1; }

SDKMANAGER=""
if [ -x "$SDK_ROOT/cmdline-tools/latest/bin/sdkmanager" ]; then
  SDKMANAGER="$SDK_ROOT/cmdline-tools/latest/bin/sdkmanager"
else
  SDKMANAGER="$(find "$SDK_ROOT/cmdline-tools" -maxdepth 3 -type f -name "sdkmanager" 2>/dev/null | sort -r | head -n 1 || true)"
fi
[ -n "$SDKMANAGER" ] && [ -x "$SDKMANAGER" ] || SDKMANAGER="$(command -v sdkmanager || true)"
[ -n "$SDKMANAGER" ] && [ -x "$SDKMANAGER" ] || { echo "::error::Could not locate sdkmanager."; exit 1; }

set +o pipefail
yes | "$SDKMANAGER" --sdk_root="$SDK_ROOT" --licenses >/dev/null
LICENSE_STATUS=$?
set -o pipefail
[ "$LICENSE_STATUS" -eq 0 ] || { echo "::error::Failed to accept Android SDK licenses."; exit 1; }

SDK_LIST_FILE="${RUNNER_TEMP:-/tmp}/android-sdk-list.txt"
"$SDKMANAGER" --sdk_root="$SDK_ROOT" --list > "$SDK_LIST_FILE"

PLATFORM_PKG="$(awk -F'|' '{gsub(/^[ \t]+|[ \t]+$/, "", $1); print $1}' "$SDK_LIST_FILE" | grep -E '^platforms;android-37(\.[0-9]+|-ext[0-9]+)?$' | sort -V | tail -n 1 || true)"
[ -n "$PLATFORM_PKG" ] || PLATFORM_PKG="platforms;android-37"

BUILD_TOOLS_PKG="$(awk -F'|' '{gsub(/^[ \t]+|[ \t]+$/, "", $1); print $1}' "$SDK_LIST_FILE" | grep -E '^build-tools;37\.[0-9]+\.[0-9]+$' | sort -V | tail -n 1 || true)"
[ -n "$BUILD_TOOLS_PKG" ] || BUILD_TOOLS_PKG="$(awk -F'|' '{gsub(/^[ \t]+|[ \t]+$/, "", $1); print $1}' "$SDK_LIST_FILE" | grep -E '^build-tools;(36|35)\.[0-9]+\.[0-9]+$' | sort -V | tail -n 1 || true)"
[ -n "$BUILD_TOOLS_PKG" ] || BUILD_TOOLS_PKG="build-tools;36.0.0"

echo "Installing: platform-tools, $PLATFORM_PKG, $BUILD_TOOLS_PKG"
"$SDKMANAGER" --sdk_root="$SDK_ROOT" --install "platform-tools" "$PLATFORM_PKG" "$BUILD_TOOLS_PKG"

if [ ! -e "$SDK_ROOT/platforms/android-37" ]; then
  ALT_PLATFORM_DIR="$(find "$SDK_ROOT/platforms" -maxdepth 1 -mindepth 1 -name "android-37*" | sort -V | tail -n 1 || true)"
  [ -n "$ALT_PLATFORM_DIR" ] && ln -s "$ALT_PLATFORM_DIR" "$SDK_ROOT/platforms/android-37"
fi
[ -d "$SDK_ROOT/platforms/android-37" ] || { echo "::error::Android API 37 platform missing."; exit 1; }

BUILD_TOOLS_VER="${BUILD_TOOLS_PKG#build-tools;}"
BUILD_TOOLS_DIR="$SDK_ROOT/build-tools/$BUILD_TOOLS_VER"
[ -d "$BUILD_TOOLS_DIR" ] || BUILD_TOOLS_DIR="$(find "$SDK_ROOT/build-tools" -maxdepth 1 -mindepth 1 -type d | sort -V | tail -n 1 || true)"
[ -n "$BUILD_TOOLS_DIR" ] && [ -x "$BUILD_TOOLS_DIR/apksigner" ] && [ -x "$BUILD_TOOLS_DIR/zipalign" ] || { echo "::error::build-tools binaries missing."; exit 1; }

echo "ANDROID_HOME=$SDK_ROOT" >> "$GITHUB_ENV"
echo "ANDROID_SDK_ROOT=$SDK_ROOT" >> "$GITHUB_ENV"
echo "ANDROID_BUILD_TOOLS_DIR=$BUILD_TOOLS_DIR" >> "$GITHUB_ENV"
echo "$SDK_ROOT/platform-tools" >> "$GITHUB_PATH"
echo "$BUILD_TOOLS_DIR" >> "$GITHUB_PATH"
echo "$(dirname "$SDKMANAGER")" >> "$GITHUB_PATH"
