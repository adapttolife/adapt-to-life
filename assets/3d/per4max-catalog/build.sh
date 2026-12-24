#!/usr/bin/env bash
# Builds public/models/per4max/<handle>-v1.glb.gz from build_catalog.py.
# Needs Blender 5.2 and npx. The shading is baked on every core, so it runs
# two chairs at a time. Pass handles to build only those.
# A changed model needs a NEW version number: /models/* is cached for a year.
set -euo pipefail
cd "$(dirname "$0")/../../.."
V=v1
export V OUT=public/models/per4max TMP
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$OUT"
one() {
  set -euo pipefail
  local h=$1 t="$TMP/$1" gt="npx --yes @gltf-transform/cli@4.5.1"
  nice -n 10 blender -b --factory-startup --python-exit-code 1 \
    --python assets/3d/per4max-catalog/build_catalog.py -- "$h" "$t.glb" | grep MODEL
  $gt weld "$t.glb" "$t-w.glb" >/dev/null
  $gt simplify "$t-w.glb" "$t-s.glb" --ratio 0.25 --error 0.0005 >/dev/null
  $gt meshopt "$t-s.glb" "$t-m.glb" --level high --quantize-color 8 >/dev/null
  gzip -9nc "$t-m.glb" >"$OUT/$h-$V.glb.gz"
  ls -l "$OUT/$h-$V.glb.gz" | awk '{print $5, $9}'
}
export -f one
if [ $# -eq 0 ]; then
  set -- thunder-basketball titanium-thunder-basketball thunder-tennis thunder-softball thunder-adjustable x-fit xplorer \
    skye titanium-skye lightning shockwave thunder-mini skye-mini \
    batec-mini-2-electric-handbike batec-electric-2-electric-handbike batec-scrambler-2-electric-handbike
fi
printf '%s\n' "$@" | xargs -P 2 -I{} bash -c 'one "$1"' _ {}
