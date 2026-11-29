#!/usr/bin/env bash
# Builds and tests everything, zips extension/dist, and publishes it as a GitHub release so
# people can install bogzilla without any build tools.
#
#   ./release.sh            version from extension/manifest.json
#
# Bump "version" in extension/manifest.json before releasing again. Needs the gh CLI, logged in.
set -euo pipefail

cd "$(dirname "$0")"
repo="ansonnchan/bogzilla"
version="$(node -p 'require("./extension/manifest.json").version')"
tag="v${version}"
zip="bogzilla-${version}.zip"

[[ -z "$(git status --porcelain)" ]] || { echo "commit your changes first" >&2; exit 1; }
if gh release view "$tag" --repo "$repo" >/dev/null 2>&1; then
  echo "$tag already exists: bump the version in extension/manifest.json" >&2
  exit 1
fi

./setup.sh --test

rm -f "$zip"
(cd extension/dist && zip -qr "../../$zip" .)

notes=$(cat <<EOF
**Install (no build tools needed)**
1. Download \`${zip}\` below and unzip it.
2. Open \`chrome://extensions\` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the unzipped folder.
4. Open https://wordshake.com/boggle and click the bogzilla icon.

To update later, download the new zip, replace the folder, and click reload on bogzilla.
EOF
)

gh release create "$tag" "$zip" --repo "$repo" --target "$(git rev-parse HEAD)" \
  --title "bogzilla ${version}" --notes "$notes"
rm -f "$zip"
