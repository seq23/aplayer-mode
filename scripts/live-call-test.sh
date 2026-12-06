#!/usr/bin/env bash
# One marked TEST live voice call with Cindy Mercer on a real build, signed in as the App Review account:
#   android: the universal APK of the store bundle, on the booted emulator (android-store-build.yml)
#   ios:     the store-config simulator .app, on the booted simulator (ios-live-call.yml)
# Fails (Rule 0) unless the call connected, Cindy spoke, the call was hung up and both shots exist.
# On any failure after the call could have started, the app is force-stopped so the call ends.
# usage: scripts/live-call-test.sh android|ios <app.apk|App.app> <out-dir>   (EMAIL and CODE in env)
set -euo pipefail
platform="$1"; app="$2"; out="$3"; flows="$(cd "$(dirname "$0")/../apps/mobile/store/android-capture" && pwd)"
pkg=com.aplayermode.app
mkdir -p "$out"; out="$(cd "$out" && pwd)"
[ -n "${EMAIL:-}" ] && [ -n "${CODE:-}" ] || { echo "NAMED STOP [APM_REVIEW_SECRETS_MISSING] set APM_REVIEW_EMAIL and APM_REVIEW_CODE"; exit 1; }
shot() { if [ "$platform" = android ]; then adb exec-out screencap -p > "$1" || true; else xcrun simctl io booted screenshot "$1" >/dev/null 2>&1 || true; fi; }
stop_app() { shot "$out/TEST-live-call-failed-here.png"; if [ "$platform" = android ]; then adb shell am force-stop "$pkg" || true; else xcrun simctl terminate booted "$pkg" || true; fi; }
trap 'rc=$?; [ "$rc" != 0 ] && { stop_app; echo "live call TEST FAILED: app stopped so no call keeps running"; }; exit $rc' EXIT
case "$platform" in
  android)
    adb wait-for-device
    adb install -r "$app" ;;
  ios)
    xcrun simctl install booted "$app" ;;
  *) echo "usage: $0 android|ios <app> <out-dir>"; exit 2 ;;
esac
maestro test -e EMAIL="$EMAIL" -e CODE="$CODE" "$flows/sign-in.yaml"
# sign-in.yaml clears app state, which resets permissions: grant the microphone after it (the call needs it).
if [ "$platform" = android ]; then adb shell pm grant "$pkg" android.permission.RECORD_AUDIO; else xcrun simctl privacy booted grant microphone "$pkg"; fi
start=$(date +%s)
# Maestro may only write shots inside its own output folder, so the script shoots the screen itself.
maestro test "$flows/live-call.yaml"
shot "$out/TEST-live-call-speaking.png"
maestro test "$flows/live-call-end.yaml"
shot "$out/TEST-live-call-ended.png"
secs=$(( $(date +%s) - start ))
for f in "$out/TEST-live-call-speaking.png" "$out/TEST-live-call-ended.png"; do [ -s "$f" ] || { echo "capture missing: $f"; exit 1; }; done
echo "OUTPUT live-call-test $platform: TEST voice call with Cindy Mercer connected, she spoke, hung up; flow took ${secs}s"
