#!/usr/bin/env bash
# Makes the README's pictures (docs/images/) from the simulator. Needs `pnpm dev` running, and ImageMagick.
# Run it with the dev server's plain address, so the plates stay blank.
set -euo pipefail
cd "$(dirname "$0")/.."
shots=$(mktemp -d)
out=../docs/images
mkdir -p "$out"
SCALE=2 node scripts/shots.mjs "$shots" drive:80 drive:108 living-open energy-both@energy energy-engine-charging@energy+tap \
	live-family+inside crm-due@trips+fuel crm-due@trips+costs crm-due@service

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
for name in drive-80 living-open energy-both-energy crm-due-trips-fuel; do
	four+=("$shots/$name-portrait-framed.png")
done
magick montage "${four[@]}" -background none -tile 4x1 -geometry 560x+16+0 "$shots/screens.png"
cwebp -quiet -q 86 -alpha_q 100 "$shots/screens.png" -o "$out/screens.webp"
while read -r shot name; do
	cwebp -quiet -q 86 "$shots/$shot-framed.png" -o "$out/$name.webp"
done <<-'END'
	live-family-inside-portrait inside
	energy-engine-charging-energy-tap-portrait hybrid-close-up
	crm-due-trips-costs-portrait costs
	crm-due-service-portrait service
	drive-108-landscape landscape
END
rm -r "$shots"
