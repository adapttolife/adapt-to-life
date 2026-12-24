#!/bin/sh
# Rebuilds the web model: Blender 5.2 models it, glTF Transform makes it small.
#   sh assets/3d/pickleball-chair/build.sh public/models/pickleball-chair-v2.glb.gz
# Files under /models/ are cached for a long time, so a changed model gets a new name.
set -eu
here=$(dirname "$0"); out=$1; tmp=$(mktemp -d)
gt="npx --yes @gltf-transform/cli@4.5.1"
blender -b --factory-startup --python-exit-code 1 --python "$here/build_chair.py" -- "$tmp/raw.glb"
$gt weld "$tmp/raw.glb" "$tmp/weld.glb"
$gt simplify "$tmp/weld.glb" "$tmp/lite.glb" --ratio 0.25 --error 0.0005
$gt meshopt "$tmp/lite.glb" "$tmp/out.glb" --level high --quantize-color 8
gzip -9nc "$tmp/out.glb" > "$out"
rm -r "$tmp"
