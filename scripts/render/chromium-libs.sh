#!/usr/bin/env bash
# build.sh runs this script after it installs Chromium. Chromium needs some system libraries.
# If the build machine does not have them, the script downloads them with apt, which needs no
# root access for a download, and unpacks them into bin/chromium-libs/. env.sh then adds those
# folders to LD_LIBRARY_PATH. If the machine has every library, the script does nothing.
set -euo pipefail
cd "$(dirname "$0")/../.."

shell="$(ls node_modules/playwright-core/.local-browsers/chromium_headless_shell-*/chrome-headless-shell-linux64/chrome-headless-shell)"
rm -rf bin/chromium-libs bin/chromium-ld-path

if ! ldd "$shell" | grep -q "not found"; then
  echo "[chromium] The system has every library that Chromium needs."
  exit 0
fi
echo "[chromium] Missing libraries:"
ldd "$shell" | awk '/not found/ {print "  " $1}'

# Playwright knows the packages for this system, and it prints the missing ones.
packages="$( (npx playwright install-deps --dry-run chromium 2>&1 || true) | awk '/^ +lib/ {print $1}')"
if [ -z "$packages" ]; then
  echo "[chromium] Playwright named no library packages to install." >&2
  exit 1
fi
echo "[chromium] Download:" $packages

apt="$(mktemp -d)"
trap 'rm -rf "$apt"' EXIT
mkdir -p "$apt/lists/partial" "$apt/cache/archives/partial" "$apt/debs"
opts=(-o "Dir::State::Lists=$apt/lists" -o "Dir::Cache=$apt/cache" -o Debug::NoLocking=1 -o "APT::Sandbox::User=$(id -un)")
apt-get "${opts[@]}" -qq update
(cd "$apt/debs" && apt-get "${opts[@]}" -qq download $packages)

mkdir -p bin/chromium-libs
for deb in "$apt"/debs/*.deb; do
  dpkg-deb -x "$deb" bin/chromium-libs
done
find "$PWD/bin/chromium-libs" -name "*.so*" -printf "%h\n" | sort -u | paste -sd: > bin/chromium-ld-path

if LD_LIBRARY_PATH="$(cat bin/chromium-ld-path)" ldd "$shell" | grep "not found"; then
  echo "[chromium] Libraries are still missing after the download." >&2
  exit 1
fi
echo "[chromium] Chromium has every library now."
