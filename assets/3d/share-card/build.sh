#!/bin/sh
# Renders the pictures on the /per4max and /per4max-catalog share cards, from the
# chairs' own source. Needs Blender 5.2 and ImageMagick; a few minutes on a CPU.
#   sh assets/3d/share-card/build.sh
# Then: node scripts/make-og.mjs per4max per4max-catalog (on a new file name).
set -eu
here=$(cd "$(dirname "$0")" && pwd); tmp=$(mktemp -d)
trap 'rm -r "$tmp"' EXIT
trap 'exit 1' INT TERM
bl() { nice blender -b --factory-startup --python-exit-code 1 --python "$@"; }
bl "$here/../pickleball-chair/build_chair.py" -- "$tmp/court.glb" --draft
bl "$here/../per4max-catalog/build_catalog.py" -- thunder-basketball "$tmp/apart.glb" --draft
one() {
  bl "$here/render_card.py" -- "$1" "$tmp/$1.glb" "$tmp/$1.png"
  convert "$tmp/$1.png" -strip -quality 93 -define webp:method=6 "$here/$1.webp"
}
one court
one apart
