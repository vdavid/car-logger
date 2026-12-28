/** Dev only: made-up streets in the colors of OpenStreetMap's own map, so the dark filter has something real to turn around. */
export function placeholderTile(z: number, x: number, y: number): string {
	const seed = (n: number) =>
		Math.abs(Math.sin(x * 12.9898 + y * 78.233 + z + n * 37.719) * 43_758.5453) % 1;
	const houses = [0, 1].flatMap((row) =>
		[0, 1, 2, 3].map((i) => {
			const [w, h] = [22 + seed(i + row * 9) * 14, 26 + seed(i + 20 + row * 9) * 30];
			return `<rect x="${22 + i * 56 + (i > 1 ? 10 : 0)}" y="${26 + row * 128}" width="${w}" height="${h}" fill="#d9d0c9" stroke="#c2b5a9"/>`;
		})
	);
	const park =
		(x + y) % 3 === 0 ? '<rect x="142" y="14" width="102" height="100" fill="#c8facc"/>' : '';
	const water = y % 4 === 1 ? '<rect y="214" width="256" height="42" fill="#aad3df"/>' : '';
	const road = (d: string, width: number, fill: string, edge: string) =>
		`<path d="${d}" stroke="${edge}" stroke-width="${width + 2}"/><path d="${d}" stroke="${fill}" stroke-width="${width}"/>`;
	return `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" font-family="sans-serif" font-size="11">
<rect width="256" height="256" fill="#f2efe9"/>${park}${water}${houses.join('')}
${road('M0 128H256', 9, '#fff', '#bbb')}${road('M128 0V256', 9, '#fff', '#bbb')}${road('M0 6H256', 14, '#fcd6a4', '#a06b00')}
<text x="26" y="132" fill="#333">Placeholder Street</text></svg>`;
}
