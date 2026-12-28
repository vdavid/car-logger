#!/usr/bin/env bash
# Makes the README's pictures (docs/images/) from the simulator. Needs `pnpm dev` running, and ImageMagick.
# Run it with the dev server's plain address, so the plates stay blank.
set -euo pipefail
cd "$(dirname "$0")/.."
shots=$(mktemp -d)
out=../docs/images
mkdir -p "$out"
SCALE=2 node scripts/shots.mjs "$shots" real-driving real-parked energy-engine-charging@energy energy-engine-charging@energy+tap \
	real-driving@trips real-parked@service

# Round corners and a thin edge: the app is nearly black, and GitHub's page is white or nearly black.
frame() {
	local w h
	read -r w h < <(magick identify -format '%w %h\n' "$1")
	magick "$1" \( -size "${w}x$h" xc:black -fill white -draw "roundrectangle 1,1 $((w - 2)),$((h - 2)) 44,44" \) \
		-alpha off -compose CopyOpacity -composite \
		-compose over -fill none -stroke '#4b515c' -strokewidth 3 -draw "roundrectangle 2,2 $((w - 3)),$((h - 3)) 43,43" "$2"
}
for shot in "$shots"/*.png; do frame "$shot" "${shot%.png}-framed.png"; done

four=()
for name in real-driving real-parked energy-engine-charging-energy real-driving-trips; do
	four+=("$shots/$name-portrait-framed.png")
done
magick montage "${four[@]}" -background none -tile 4x1 -geometry 560x+16+0 "$shots/screens.png"
cwebp -quiet -q 86 -alpha_q 100 "$shots/screens.png" -o "$out/screens.webp"
cwebp -quiet -q 86 "$shots/energy-engine-charging-energy-tap-portrait-framed.png" -o "$out/hybrid-close-up.webp"
cwebp -quiet -q 86 "$shots/real-parked-service-portrait-framed.png" -o "$out/service.webp"
cwebp -quiet -q 86 "$shots/real-driving-landscape-framed.png" -o "$out/landscape.webp"
rm -r "$shots"
