#!/usr/bin/env bash
# Render runs this script to build Edos (see render.yaml). It installs the packages and Chromium,
# and it downloads Litestream and rclone. The checksums stop a changed download.
set -euo pipefail
cd "$(dirname "$0")/../.."

LITESTREAM_VERSION=0.5.21
LITESTREAM_SHA256=c6bf22d41d4d33a1b7bdcab72babba74f412d20b3404ac4079dd32902c914cb6
RCLONE_VERSION=1.76.1
RCLONE_SHA256=76e009a1d5d9325eeec3f9e0f6140c48f7b06a8cc66cec4d8ce8f1024ffa6c31

# 0 puts Chromium in node_modules, so that the browser is part of the build. env.sh sets the same value.
export PLAYWRIGHT_BROWSERS_PATH=0

# The build needs the dev dependencies: tsc compiles the server, and the terminal tools use tsx.
npm ci --include=dev
# The server runs the compiled code in dist/. Code that tsx compiles at run time needs about 60 MB more.
npm run build
# The headless shell is the smallest Chromium build. Playwright uses it for headless pages.
npx playwright install --only-shell chromium

mkdir -p bin
bash scripts/render/chromium-libs.sh

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

curl -fsSL -o "$tmp/litestream.tar.gz" \
  "https://github.com/benbjohnson/litestream/releases/download/v${LITESTREAM_VERSION}/litestream-${LITESTREAM_VERSION}-linux-x86_64.tar.gz"
echo "${LITESTREAM_SHA256}  $tmp/litestream.tar.gz" | sha256sum -c -
tar -xzf "$tmp/litestream.tar.gz" -C bin litestream

curl -fsSL -o "$tmp/rclone.zip" \
  "https://downloads.rclone.org/v${RCLONE_VERSION}/rclone-v${RCLONE_VERSION}-linux-amd64.zip"
echo "${RCLONE_SHA256}  $tmp/rclone.zip" | sha256sum -c -
if command -v unzip >/dev/null; then
  unzip -q -j -o "$tmp/rclone.zip" "rclone-v${RCLONE_VERSION}-linux-amd64/rclone" -d bin
else
  python3 -c "import sys, zipfile; open('bin/rclone', 'wb').write(zipfile.ZipFile(sys.argv[1]).read(sys.argv[2]))" \
    "$tmp/rclone.zip" "rclone-v${RCLONE_VERSION}-linux-amd64/rclone"
fi
chmod +x bin/litestream bin/rclone

# Each deploy brings the styles that are in the repo. The file sync leaves them out.
ls templates | sed 's|.*|/&/**|' > bin/builtin-templates.txt

bin/litestream version
bin/rclone version | head -n 1
