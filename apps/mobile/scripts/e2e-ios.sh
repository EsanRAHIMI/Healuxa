#!/usr/bin/env bash
# Maestro E2E on the iOS Simulator (replaces Detox, whose stream-json 1.x carried advisories).
#   scripts/e2e-ios.sh build   # APP_ENV=e2e Release simulator build, JS bundle embedded
#   scripts/e2e-ios.sh test    # install on a booted (or the named) simulator and run e2e/smoke.yaml
# Needs the Maestro CLI (https://docs.maestro.dev) and the local backends (scripts/e2e-backends.sh).
set -euo pipefail
cd "$(dirname "$0")/.."
DERIVED="${E2E_DERIVED_DATA:-ios/build/e2e}"
APP="$DERIVED/Build/Products/Release-iphonesimulator/Healuxa.app"
DEVICE="${E2E_DEVICE:-iPhone 17}"

case "${1:-}" in
  build)
    APP_ENV=e2e npx expo prebuild --platform ios --clean
    xcodebuild -workspace ios/Healuxa.xcworkspace -scheme Healuxa -configuration Release \
      -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' \
      -derivedDataPath "$DERIVED" CODE_SIGNING_ALLOWED=NO build
    ;;
  test)
    test -d "$APP" || { echo "Missing $APP: run '$0 build' first" >&2; exit 1; }
    xcrun simctl boot "$DEVICE" 2>/dev/null || true
    xcrun simctl bootstatus "$DEVICE" -b
    xcrun simctl install "$DEVICE" "$APP"
    STAMP="$(date +%s)"
    OUT="${E2E_SCREENSHOT_DIR:-artifacts/e2e}"
    mkdir -p "$OUT"
    maestro test --test-output-dir "$OUT" \
      -e EMAIL="e2e-$STAMP@healuxa.test" -e PASSWORD="Local-e2e-$STAMP" e2e/smoke.yaml
    ;;
  *)
    echo "usage: $0 build|test" >&2; exit 2 ;;
esac
