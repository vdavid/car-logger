/**
 * What the maintenance guides point at: the engine bay, the brakes, the underside, the cowl, and a few things in the
 * cabin and the boot. An illustration: plain shapes that are found at a glance. Looks and places follow photos of this
 * car's bay, brakes, and underside, and Toyota's drawing of the transaxle's plugs. The names are the guides' own.
 *
 * A part is `{ name, at, looks: [[material, mesh], ...] }`, its mesh around `at`. Also:
 * - `out`: which way it comes off, in meters. `hinge` and `openAngle`: how it folds.
 * - `approximate`: why its place isn't sure, for the app to say so.
 * - `marks`: words that belong on it, `{ text, at }` in the part's own space.
 * - `parts`: smaller ones that sit on it and move with it.
 */
import { concat } from './geometry.mjs';
import { box, can, hex, hose, lathe, many, pipe, pleats, prism, put } from './shapes.mjs';

/** `[color, roughness, metalness, opacity]`. */
export const materials = {
	silver: ['#bfc5ca', 0.5, 0.25],
	cast: ['#969da3', 0.6, 0.3],
	steel: ['#b4babf', 0.38, 0.6],
	bright: ['#dfe2e4', 0.25, 0.7],
	black: ['#2a2d30', 0.8, 0],
	dark: ['#3b4045', 0.75, 0.1],
	rubber: ['#17191b', 0.95, 0],
	orange: ['#ff6512', 0.55, 0],
	yellow: ['#f7c412', 0.5, 0],
	milky: ['#f3f1e8', 0.45, 0, 0.5],
	pink: ['#ef4f96', 0.4, 0],
	brakefluid: ['#e3c65c', 0.4, 0],
	white: ['#eeece4', 0.9, 0],
	red: ['#cf2f27', 0.6, 0],
	rust: ['#86513a', 0.95, 0.05],
	lining: ['#55504a', 1, 0],
	blue: ['#2751b8', 0.5, 0.1],
	gray: ['#7c8186', 0.8, 0],
	line: ['#1b1d1f', 0.9, 0]
};

const degrees = Math.PI / 180;
const bolt = (at, turn, wide = 0.014) => put(concat([hex(wide, wide * 0.6), put(can(wide * 0.72, 0.002, { around: 14 }), [0, -wide * 0.3, 0])]), at, turn);

/** A milky tank with something in it up to `full` of its height, two level lines on its front, and a cap. */
function tank({ size: [w, h, d], full, low, high, fluid, cap, capAt = [0, 0], words }) {
	const line = (y) => put(box([w * 0.42, 0.0025, 0.003], 0.001), [-w * 0.18, y * h - h / 2, d / 2 + 0.0005]);
	const fill = full * (h - 0.012);
	const neck = put(can(cap.r * 0.8, 0.03), [capAt[0], h / 2 + 0.008, capAt[1]]);
	return {
		looks: [
			[fluid, put(box([w - 0.01, fill, d - 0.01], 0.012), [0, -h / 2 + 0.006 + fill / 2, 0])],
			['milky', concat([box([w, h, d], 0.018), neck])],
			['line', concat([line(low), line(high)])],
			[cap.look, put(concat([can(cap.r, cap.h, { around: 24 }), many(12, (k) => put(box([0.004, cap.h * 0.8, 0.004], 0.001), [cap.r * Math.cos((k * Math.PI) / 6), 0, cap.r * Math.sin((k * Math.PI) / 6)]))]), [capAt[0], h / 2 + 0.018 + cap.h / 2, capAt[1]])]
		],
		marks: [[words[0], low], [words[1], high]].map(([text, y]) => ({ text, at: [w * 0.22, y * h - h / 2, d / 2 + 0.002] }))
	};
}

const engine = { x: -0.28, z: 1.6 };
/** Where the drive shafts run, which is the front wheels' middle. */
const shaft = { y: 0.34, z: 1.422 };

function bay() {
	const cover = (() => {
		// The silver cover: ribs across, a hollow for the oil cap at the car's right, and its two badges.
		const ribs = many(23, (k) => put(box([0.012, 0.012, 0.24], 0.004), [-0.13 + k * 0.0165, 0.033, 0]));
		return [
			['silver', concat([box([0.52, 0.06, 0.26], 0.02), ribs, put(pipe(0.052, 0.036, 0.016, 24), [-0.19, 0.034, 0.01])])],
			['line', concat([put(can(0.036, 0.004), [-0.19, 0.031, 0.01]), put(box([0.12, 0.003, 0.062], 0.001), [0.145, 0.0405, 0.07])])],
			['bright', put(pipe(0.034, 0.027, 0.004, 28), [0.02, 0.041, 0.075], [0, 0, 0], [1.35, 1, 1])]
		];
	})();
	const block = [
		['cast', concat([put(box([0.5, 0.3, 0.27], 0.025), [0, -0.1, 0]), put(box([0.52, 0.17, 0.25], 0.02), [0, 0.135, -0.01]), many(6, (k) => put(box([0.014, 0.26, 0.29], 0.004), [-0.2 + k * 0.08, -0.1, 0]))])],
		// The oil pan under it, narrower below.
		['dark', concat([put(prism([[-0.23, -0.12], [0.2, -0.12], [0.2, 0.12], [-0.23, 0.12]], 0.05), [0, -0.27, 0]), put(box([0.3, 0.08, 0.19], 0.025), [0.02, -0.325, 0]), put(can(0.075, 0.03), [-0.275, -0.14, 0.02], [0, 0, 90]), put(can(0.045, 0.03), [-0.275, 0.05, 0.08], [0, 0, 90])])],
		// The intake's four pipes at its front, and the belt.
		['black', concat([many(4, (k) => put(hose([[0, 0.14, 0.11], [0, 0.15, 0.17], [0, 0.03, 0.2], [0, -0.06, 0.15]], 0.024, { around: 8, steps: 4 }), [-0.16 + k * 0.1, 0, 0])), put(hose([[0, -0.21, 0], [0, -0.12, 0.09], [0, 0.05, 0.12], [0, 0.08, 0.06], [0, -0.1, -0.07]], 0.007, { closed: true, around: 6 }), [-0.288, 0, 0.02])])]
	];
	const coolant = tank({ size: [0.12, 0.18, 0.18], full: 0.55, low: 0.36, high: 0.66, fluid: 'pink', cap: { r: 0.024, h: 0.014, look: 'line' }, capAt: [0.01, -0.03], words: ['LOW', 'FULL'] });
	const inverterTank = tank({ size: [0.12, 0.13, 0.1], full: 0.5, low: 0.3, high: 0.6, fluid: 'pink', cap: { r: 0.032, h: 0.018, look: 'line' }, capAt: [-0.018, 0.01], words: ['L', 'F'] });
	const brakeTank = tank({ size: [0.13, 0.085, 0.085], full: 0.72, low: 0.35, high: 0.75, fluid: 'brakefluid', cap: { r: 0.026, h: 0.014, look: 'white' }, capAt: [0.01, 0], words: ['MIN', 'MAX'] });
	brakeTank.looks.push(['dark', concat([put(box([0.03, 0.022, 0.026], 0.004), [-0.078, -0.02, 0]), put(hose([[-0.09, -0.02, 0], [-0.12, -0.03, -0.01], [-0.13, -0.09, -0.02]], 0.004, { around: 6 }))])]);
	const stick = 0.52;
	return [
		{ name: 'engine', at: [engine.x, 0.62, engine.z], looks: block },
		{ name: 'engine-cover', at: [-0.29, 0.915, 1.605], looks: cover, out: [0, 0.3, 0] },
		{
			name: 'oil-filler-cap',
			at: [-0.48, 0.958, 1.615],
			out: [0, 0.12, 0],
			looks: [['line', concat([can(0.031, 0.018, { around: 24 }), put(box([0.052, 0.014, 0.012], 0.004), [0, 0.012, 0]), put(can(0.02, 0.03), [0, -0.02, 0])])]]
		},
		{
			name: 'oil-dipstick',
			at: [-0.3, 0.86, 1.785],
			out: [0, stick, 0],
			looks: [
				['yellow', concat([put(hose(Array.from({ length: 8 }, (_, k) => [0.02 * Math.cos((k * Math.PI) / 4), 0.018 * Math.sin((k * Math.PI) / 4) + 0.02, 0]), 0.0055, { closed: true, steps: 3, around: 8 })), put(can(0.009, 0.026), [0, -0.012, 0])])],
				['steel', concat([put(box([0.006, stick - 0.06, 0.0018], 0.0005), [0, -stick / 2, 0]), put(box([0.009, 0.06, 0.003], 0.001), [0, -stick + 0.01, 0])])],
				['line', concat([-0.012, 0.028].map((y) => put(can(0.0032, 0.0042, { around: 10 }), [0, -stick + 0.004 + y, 0], [90, 0, 0])))]
			],
			marks: [{ text: 'LOW', at: [0.012, -stick - 0.008, 0] }, { text: 'FULL', at: [0.012, -stick + 0.032, 0] }]
		},
		{ name: 'oil-dipstick-tube', at: [-0.3, 0.6, 1.765], looks: [['steel', hose([[0, 0.235, 0.02], [0, 0.05, 0.01], [0.01, -0.12, -0.01], [0.02, -0.24, -0.06]], 0.0055, { around: 8 })]] },
		{ name: 'engine-coolant-tank', at: [-0.565, 0.775, 1.8], ...coolant, approximate: undefined },
		{ name: 'inverter-coolant-tank', at: [0.42, 0.86, 1.705], ...inverterTank },
		{ name: 'brake-fluid-tank', at: [0.43, 0.925, 1.59], ...brakeTank },
		{
			name: 'inverter',
			at: [0.39, 0.76, 1.89],
			looks: [
				['cast', concat([box([0.36, 0.13, 0.25], 0.015), many(10, (k) => bolt([-0.165 + (k % 5) * 0.0825, 0.07, k < 5 ? -0.115 : 0.115]))])],
				['black', concat([put(box([0.33, 0.03, 0.21], 0.012), [0, 0.072, 0]), put(box([0.24, 0.022, 0.13], 0.01), [0.035, 0.092, 0.025])])],
				['orange', put(box([0.055, 0.002, 0.012], 0.0005), [-0.02, 0.1045, -0.005])],
				['white', put(box([0.055, 0.002, 0.02], 0.0005), [-0.02, 0.1045, 0.012])]
			]
		},
		{
			name: 'orange-cables',
			at: [0.3, 0.8, 1.75],
			looks: [
				[
					'orange',
					concat([
						...[0, 0.1, 0.2].map((x) => put(box([0.07, 0.06, 0.045], 0.014), [-0.03 + x, 0.005, 0.005])),
						hose([[-0.03, 0.02, 0], [-0.045, 0.08, -0.05], [-0.06, 0.1, -0.12], [-0.05, 0.02, -0.19], [-0.02, -0.2, -0.21]], 0.02),
						hose([[0.07, 0, -0.01], [0.05, 0.015, -0.06], [0, -0.03, -0.1], [-0.03, -0.18, -0.13], [-0.03, -0.27, -0.13]], 0.017),
						hose([[0.17, 0, -0.01], [0.18, -0.02, -0.05], [0.14, -0.1, -0.08], [0.1, -0.2, -0.1], [0.1, -0.27, -0.11]], 0.017)
					])
				],
				['dark', concat([put(pipe(0.024, 0.019, 0.02), [-0.057, 0.095, -0.1], [80, 0, 0]), put(pipe(0.021, 0.016, 0.018), [0.015, -0.015, -0.095], [50, 0, 20])])]
			]
		},
		{
			name: 'air-filter-box',
			at: [-0.045, 0.79, 1.885],
			looks: [
				['black', concat([box([0.25, 0.09, 0.22], 0.012), put(box([0.27, 0.01, 0.24], 0.004), [0, 0.042, 0])])],
				['dark', many(7, (k) => put(box([0.006, 0.07, 0.224], 0.002), [-0.1 + k * 0.033, -0.01, 0]))]
			],
			parts: [
				{
					name: 'air-filter-box-lid',
					at: [0, 0.047, 0],
					out: [0, 0.2, 0],
					looks: [
						['black', concat([put(box([0.27, 0.012, 0.24], 0.004), [0, 0.007, 0]), put(box([0.21, 0.05, 0.19], 0.018), [0.02, 0.034, 0.01]), put(hose([[-0.06, 0.035, -0.06], [-0.15, 0.04, -0.06], [-0.205, 0.03, -0.075], [-0.225, -0.005, -0.13]], 0.034, { around: 14 })), put(pipe(0.04, 0.034, 0.02), [-0.16, 0.041, -0.061], [0, 0, 90])])],
						['bright', concat([[-0.09, 0.121], [0.09, 0.121]].map(([x, z]) => concat([put(box([0.018, 0.045, 0.004], 0.0015), [x, -0.004, z + 0.002]), put(box([0.026, 0.006, 0.01], 0.002), [x, 0.018, z])])))]
					]
				}
			]
		},
		{
			name: 'air-filter',
			at: [-0.045, 0.836, 1.885],
			out: [0, 0.24, 0],
			looks: [
				['white', pleats([0.22, 0.03, 0.165], 22)],
				['rubber', concat([[0, 0.088, 0.24, 0.012], [0, -0.088, 0.24, 0.012]].map(([x, z, w, d]) => put(box([w, 0.014, d], 0.004), [x, 0.008, z])).concat([-0.115, 0.115].map((x) => put(box([0.012, 0.014, 0.18], 0.004), [x, 0.008, 0]))))]
			]
		},
		// What's around them, so the bay looks like the real one.
		{ name: 'bay-resonator', at: [-0.41, 0.8, 1.895], looks: [['black', concat([put(prism([[-0.12, -0.05], [0.13, -0.07], [0.15, 0.02], [0.1, 0.07], [-0.1, 0.06]], 0.1)), put(box([0.17, 0.02, 0.09], 0.01), [0.01, 0.055, 0])])]] },
		{ name: 'bay-fuse-box', at: [0.6, 0.865, 1.66], looks: [['black', concat([box([0.1, 0.09, 0.24], 0.015), put(box([0.08, 0.02, 0.2], 0.01), [0, 0.05, 0])])]] },
		{ name: 'bay-washer-cap', at: [-0.5, 0.82, 1.99], looks: [['dark', concat([can(0.03, 0.016, { around: 24 }), put(can(0.02, 0.12), [0, -0.06, 0])])], ['white', put(box([0.03, 0.002, 0.006], 0.0005), [0, 0.009, 0])]] },
		{
			name: 'bay-front-panel',
			at: [0, 0.853, 2.055],
			looks: [
				['black', concat([put(box([0.92, 0.012, 0.1], 0.005), [0, 0, 0], [14, 0, 0]), ...[-0.33, -0.12, 0.12, 0.33].map((x) => put(can(0.014, 0.008), [x, 0.009, 0], [14, 0, 0]))])],
				['white', put(box([0.085, 0.002, 0.04], 0.0005), [-0.2, 0.0075, 0], [14, 0, 0])],
				['steel', put(box([0.05, 0.02, 0.03], 0.004), [0, 0.012, -0.03])]
			]
		},
		{
			name: 'radiator',
			at: [0, 0.56, 2.05],
			looks: [
				['dark', concat([box([0.66, 0.4, 0.04], 0.006), ...[-0.15, 0.15].map((x) => put(pipe(0.135, 0.125, 0.03, 28), [x, 0, -0.035], [90, 0, 0]))])],
				['black', concat([put(box([0.7, 0.035, 0.05], 0.01), [0, 0.21, 0]), put(box([0.7, 0.035, 0.05], 0.01), [0, -0.21, 0]), ...[-0.15, 0.15].map((x) => concat([put(can(0.035, 0.03), [x, 0, -0.04], [90, 0, 0]), many(5, (k) => put(box([0.035, 0.1, 0.004], 0.001), [x + 0.075 * Math.sin((k * 2 * Math.PI) / 5), 0.075 * Math.cos((k * 2 * Math.PI) / 5), -0.036], [0, 20, (-k * 360) / 5]))]))])]
			]
		},
		{
			name: 'radiator-hoses',
			at: [-0.2, 0.6, 1.9],
			looks: [['rubber', concat([hose([[-0.06, 0.13, 0.13], [-0.1, 0.13, 0.04], [-0.06, 0.12, -0.08], [0.1, 0.1, -0.13], [0.17, 0.06, -0.24]], 0.02), hose([[-0.08, -0.21, 0.13], [-0.12, -0.2, 0.02], [-0.13, -0.12, -0.1], [-0.05, -0.08, -0.17]], 0.02)])]]
		},
		{
			name: 'transaxle',
			at: [0.27, 0.45, 1.56],
			looks: [
				[
					'cast',
					concat([
						// From the engine outward: the bell, the generator and motor's case, the end cover, and the gears low behind.
						put(can(0.17, 0.11, { around: 26, bevel: 0.012 }), [-0.2, 0, 0.03], [0, 0, 90]),
						put(can(0.155, 0.27, { around: 26, bevel: 0.02 }), [-0.02, 0.01, 0.03], [0, 0, 90]),
						put(can(0.13, 0.08, { around: 26, bevel: 0.025 }), [0.145, 0.01, 0.03], [0, 0, 90]),
						put(can(0.105, 0.2, { around: 22, bevel: 0.015 }), [-0.09, -0.11, shaft.z - 1.56], [0, 0, 90]),
						put(box([0.26, 0.1, 0.24], 0.03), [-0.06, -0.155, -0.02]),
						put(box([0.2, 0.09, 0.2], 0.02), [-0.02, 0.15, 0.03]),
						many(9, (k) => put(box([0.014, 0.02, 0.26], 0.005), [-0.13 + k * 0.034, -0.207, -0.02]))
					])
				],
				['steel', concat([many(10, (k) => put(hex(0.013, 0.012), [-0.142, 0.157 * Math.sin((k * Math.PI) / 5), 0.03 + 0.157 * Math.cos((k * Math.PI) / 5)], [0, 0, 90])), put(can(0.05, 0.05), [0.18, 0.05, 0.07], [0, 0, 90])])]
			]
		}
	];
}

/** A wide plug with a six-sided hole, facing up, on a ring in the color of what's behind it. */
const plug = (ring) => [
	[ring, put(can(0.0165, 0.003, { around: 22, bevel: 0.0005 }), [0, 0.0015, 0])],
	['bright', concat([put(pipe(0.0145, 0.0062, 0.009, 22), [0, 0.0075, 0]), put(can(0.009, 0.022), [0, -0.011, 0])])],
	['line', put(hex(0.0105, 0.002), [0, 0.0045, 0])]
];
const facing = (looks, turn) => looks.map(([look, shape]) => [look, put(shape, [0, 0, 0], turn)]);

/** Where a jack or a stand goes: a round pad in a frame of the same yellow, which nothing else down there has. */
const pad = () => [['yellow', concat([can(0.032, 0.01, { around: 24 }), pipe(0.052, 0.043, 0.01, 28)])]];
/** On the sill's lower edge, between its two notches. */
const sillPad = () => [
	['yellow', box([0.02, 0.022, 0.07], 0.004)],
	['line', concat([-0.045, 0.045].map((z) => put(box([0.022, 0.024, 0.01], 0.002), [0, 0, z])))]
];

const sill = [['fl', 1, 0.95], ['fr', -1, 0.95], ['rl', 1, -0.9], ['rr', -1, -0.9]];
const jacks = { front: [0, 0.19, 1.3], rear: [0, 0.258, -1.74] };
/** How far the car is up while it stands on the stands: their feet are this much below the closed car's ground. */
const lift = 0.25;
function tools() {
	return [
		// Only while the car is raised by `lift`: then they reach the floor.
		...sill.map(([corner, s, z]) => ({
			name: `jack-stand-${corner}`,
			at: [0.7 * s, 0.18, z],
			raised: lift,
			looks: [['blue', concat([put(can(0.016, 0.2), [0, -0.12, 0]), put(box([0.034, 0.012, 0.09], 0.003), [0, -0.006, 0]), put(pipe(0.03, 0.02, 0.09), [0, -0.2, 0]), ...[45, 135, 225, 315].map((a) => put(prism([[0.02, -0.022], [0.1, -0.03], [0.1, 0.03], [0.02, 0.022]], 0.008), [0.028 * Math.cos(a * degrees), -0.31, -0.028 * Math.sin(a * degrees)], [0, a, 0], [0.9, 1, 1])), ...[45, 135, 225, 315].map((a) => hose([[0.02, -0.17, 0], [0.105, -0.44, 0]].map(([r, y]) => [r * Math.cos(a * degrees), y, -r * Math.sin(a * degrees)]), 0.012, { around: 6, steps: 1 }))])]]
		})),
		...[['front', ...jacks.front.slice(1), 1], ['rear', ...jacks.rear.slice(1), -1]].map(([end, y, z, way]) => ({
			name: `floor-jack-${end}`,
			at: [0, y - 0.004, z],
			raised: lift,
			looks: [
				['red', concat([put(box([0.17, 0.09, 0.36], 0.02), [0, -y - lift + 0.095, way * 0.23]), hose([[0, -0.03, 0], [0, -y - lift + 0.12, way * 0.3]], 0.026, { steps: 1 }), hose([[0, -y - lift + 0.14, way * 0.4], [0, -y - lift + 0.42, way * 0.8]], 0.014, { steps: 1 })])],
				['line', concat([put(can(0.045, 0.02), [0, -0.014, 0]), ...[-0.1, 0.1].flatMap((x) => [0.08, 0.38].map((d) => put(can(0.035, 0.03), [x, -y - lift + 0.035, way * d], [0, 0, 90])))])]
			]
		})),
	];
}

function under() {
	const boot = (x, s) => many(5, (k) => put(lathe([[0.026, -0.006], [0.044 - k * 0.003, 0], [0.026, 0.006]], 18, true), [x + s * k * 0.012, 0, 0], [0, 0, 90]));
	const notSettled = "Toyota's drawing isn't to scale, and no photo of this car shows it";
	return [
		{ name: 'jack-point-front', at: jacks.front, looks: pad(), approximate: notSettled },
		{ name: 'jack-point-rear', at: jacks.rear, looks: pad(), approximate: notSettled },
		...sill.map(([corner, s, z]) => ({ name: `jack-point-${corner}`, at: [0.7 * s, 0.19, z], looks: sillPad() })),
		// The wrong place to lift it: rusty, plain, and lower than the point behind it.
		{
			name: 'rear-axle-beam',
			at: [0, 0.27, -1.28],
			notForLifting: true,
			looks: [
				['rust', concat([put(box([1.12, 0.075, 0.1], 0.03)), ...[1, -1].map((s) => concat([hose([[0.55 * s, 0, 0.19], [0.56 * s, -0.01, 0], [0.6 * s, 0.03, -0.18]], 0.035), put(can(0.045, 0.06), [0.55 * s, 0, 0.21], [0, 0, 90])]))])],
				['dark', concat([1, -1].flatMap((s) => [many(5, (k) => put(hose(Array.from({ length: 8 }, (_, n) => [0.05 * Math.cos((n * Math.PI) / 4), 0, 0.05 * Math.sin((n * Math.PI) / 4)]), 0.007, { closed: true, steps: 2, around: 6 }), [0.47 * s, 0.07 + k * 0.032, -0.06])), hose([[0.56 * s, 0.02, -0.25], [0.55 * s, 0.36, -0.27]], 0.024, { steps: 1 })]))]
			]
		},
		{ name: 'rear-crossmember', at: [0, 0.31, -1.74], looks: [['dark', concat([box([0.9, 0.06, 0.1], 0.015), put(box([0.14, 0.04, 0.1], 0.012), [0, -0.028, 0])])]] },
		{ name: 'front-subframe', at: [0, 0.235, 1.28], looks: [['dark', concat([box([0.76, 0.06, 0.15], 0.02), put(box([0.16, 0.03, 0.13], 0.01), [0, -0.026, 0]), ...[1, -1].map((s) => concat([put(box([0.09, 0.05, 0.42], 0.02), [0.38 * s, -0.005, 0.2]), hose([[0.4 * s, 0, 0.0], [0.55 * s, -0.01, 0.1], [0.62 * s, 0, 0.14]], 0.025)]))])]] },
		{ name: 'drain-plug', at: [-0.225, 0.253, 1.665], out: [0, -0.1, 0.03], looks: facing([['steel', concat([put(hex(0.014, 0.011), [0, 0.008, 0]), put(can(0.011, 0.003), [0, 0.002, 0]), put(can(0.006, 0.018), [0, -0.008, 0])])], ['bright', put(can(0.0125, 0.0015), [0, 0, 0])]], [160, 0, 0]) },
		{
			name: 'oil-filter',
			at: [-0.11, 0.305, 1.765],
			out: [0, -0.16, 0.04],
			looks: facing([['bright', concat([lathe([[0.03, -0.038], [0.0325, -0.034], [0.0325, 0.03]], 28), many(14, (k) => put(box([0.004, 0.016, 0.002], 0.0008), [0.0325 * Math.cos((k * Math.PI) / 7), 0.028, 0.0325 * Math.sin((k * Math.PI) / 7)], [0, 90 - (k * 180) / 7, 0]))])], ['line', concat([lathe([[0.0325, 0.03], [0.03, 0.037], [0, 0.038]], 28), put(can(0.0275, 0.004), [0, -0.039, 0])])]], [160, 0, 0]),
			approximate: 'Its depth is by eye, from a photo from below'
		},
		{ name: 'oil-filter-seat', at: [-0.11, 0.35, 1.745], looks: [['cast', facing([['cast', concat([can(0.037, 0.02), put(can(0.026, 0.1), [0, -0.05, -0.0])])]], [160, 0, 0])[0][1]]] },
		// Both of the transaxle's own plugs face the car's right, beside and below the right drive shaft.
		{ name: 'transaxle-fill-plug', at: [0.079, 0.342, 1.352], out: [-0.1, 0, 0], looks: facing(plug('red'), [0, 0, 90]), tells: 'Behind the right drive shaft, at its height, facing the right wheel' },
		{ name: 'transaxle-drain-plug', at: [0.079, 0.262, 1.425], out: [-0.1, 0, 0], looks: facing(plug('red'), [0, 0, 90]), tells: 'Straight below the right drive shaft, facing the right wheel' },
		{ name: 'inverter-coolant-drain-plug', at: [0.27, 0.231, 1.6], out: [0, -0.1, 0], looks: facing(plug('pink'), [180, 0, 0]), tells: 'Further forward and to the left, facing the ground', approximate: 'Which way it faces is sure, its distance to the others is by eye' },
		{ name: 'plug-bosses', at: [0.09, 0.3, 1.4], looks: [['cast', concat([[0.042, -0.048], [-0.038, 0.025]].map(([y, z]) => put(can(0.022, 0.022, { around: 22 }), [0.001, y, z], [0, 0, 90])).concat([put(can(0.022, 0.03, { around: 22 }), [0.18, -0.052, 0.2])]))]] },
		{
			name: 'drive-shafts',
			at: [0, shaft.y, shaft.z],
			looks: [
				['steel', concat([hose([[-0.66, 0, 0], [0.09, 0, 0]], 0.014, { steps: 1 }), hose([[0.4, 0, 0], [0.66, 0, 0]], 0.014, { steps: 1 })])],
				['rubber', concat([boot(0.03, -1), boot(0.4, 1), boot(-0.6, 1), boot(0.6, -1)])],
				['cast', concat([put(can(0.045, 0.08), [0.055, 0, 0], [0, 0, 90]), put(can(0.045, 0.1), [0.35, 0, 0], [0, 0, 90])])]
			]
		},
		{ name: 'radiator-drain-cock', at: [0.3, 0.335, 2.03], out: [0, -0.02, -0.06], looks: [['white', concat([put(can(0.009, 0.03), [0, 0, 0], [90, 0, 0]), put(box([0.034, 0.012, 0.006], 0.002), [0, 0, -0.018])])]], approximate: 'By the drawing in the repair manual' },
		{
			name: 'exhaust',
			at: [-0.05, 0.27, -0.2],
			looks: [
				['steel', concat([hose([[-0.12, 0.1, 1.55], [-0.06, 0.02, 1.4], [0, 0, 1.1], [0, 0, 0.4], [0, 0, -0.35], [-0.12, 0.02, -0.8], [-0.2, 0.09, -1.08], [-0.24, 0.02, -1.45], [-0.36, 0.0, -1.62]], 0.024, { steps: 5 }), put(can(0.065, 0.34, { bevel: 0.02 }), [0, 0, 1.0], [90, 0, 0])])],
				['gray', put(can(0.095, 0.36, { bevel: 0.025, around: 24 }), [-0.42, 0.02, -1.66], [90, 90, 0], [1, 1, 1])]
			],
			approximate: 'Its way is by eye, from photos from below'
		},
		// Under the cabin, for the eye: the floor with its beams.
		{ name: 'floor-pan', at: [0, 0.34, -0.1], looks: [['gray', concat([put(box([1.36, 0.02, 2.55], 0.006)), ...[0.38, -0.38].map((x) => put(box([0.08, 0.05, 2.5], 0.012), [x, -0.03, 0])), ...[0.62, -0.62].map((x) => put(box([0.1, 0.09, 2.2], 0.02), [x, -0.05, 0]))])], ['dark', concat([0.24, -0.24, 0.52, -0.52].map((x) => put(box([0.18, 0.008, 1.5], 0.003), [x, -0.045, 0.2])))]] },
		{ name: 'fuel-tank', at: [0.02, 0.29, -0.74], looks: [['black', box([0.84, 0.13, 0.42], 0.045)]] }
	];
}

/** One corner's brake, seen from outside on the car's left: `+x` is out, `-z` back. Lengths from the wheel's middle. */
function brakes(end) {
	const rear = end === 'rear';
	const r = rear ? 0.145 : 0.1375;
	const thick = rear ? 0.012 : 0.025;
	const hat = rear ? 0.095 : 0.075;
	const face = 0.03;
	const mid = -0.03;
	const side = [0, 0, -90];
	const studs = (make) => many(5, (k) => make(0.05715 * Math.sin((k * 2 * Math.PI) / 5), 0.05715 * Math.cos((k * 2 * Math.PI) / 5)));
	const holes = [[0.03, 0.034], [-0.03, -0.034]];
	// Turned along x: `y` in a profile becomes `+x`.
	const disc = [
		['steel', put(lathe(rear ? [[hat, mid - thick / 2], [r, mid - thick / 2], [r, mid + thick / 2], [hat, mid + thick / 2]] : [[hat, mid - thick / 2], [r, mid - thick / 2], [r, mid - 0.004], [r - 0.012, mid - 0.004], [r - 0.012, mid + 0.004], [r, mid + 0.004], [r, mid + thick / 2], [hat, mid + thick / 2]], 48), [0, 0, 0], side)],
		['gray', concat([put(lathe([[hat, mid], [hat, face - 0.004], [hat - 0.004, face], [0.032, face], [0.032, face - 0.01]], 36), [0, 0, 0], side), ...(rear ? [] : [many(24, (k) => put(box([0.008, 0.014, 0.003], 0.0005), [mid, (r - 0.007) * Math.cos((k * Math.PI) / 12), (r - 0.007) * Math.sin((k * Math.PI) / 12)], [(k * 180) / 12, 0, 0]))])])],
		['line', concat(holes.map(([y, z]) => put(can(0.0045, 0.002), [face, y, z], side)))]
	];
	const hub = [
		['cast', concat([put(can(0.07, 0.02, { around: 28 }), [face - 0.022, 0, 0], side), put(can(0.031, 0.05, { around: 24 }), [face - 0.006, 0, 0], side), put(can(0.045, 0.1), [-0.07, 0, 0], side)])],
		['bright', studs((y, z) => put(can(0.006, 0.055, { around: 12, bevel: 0.0015 }), [face + 0.017, y, z], side))]
	];
	const nuts = [['bright', studs((y, z) => concat([put(hex(0.021, 0.02), [face + 0.06, y, z], side), put(can(0.0085, 0.014, { around: 14 }), [face + 0.075, y, z], side), put(can(0.0125, 0.004), [face + 0.051, y, z], side)]))]];
	// The caliper's middle on the disc's band, behind the axle.
	const z = -(r - 0.02);
	const tall = rear ? 0.05 : 0.062;
	const padThick = rear ? 0.01 : 0.012;
	const bracket = [
		['dark', concat([1, -1].flatMap((s) => [put(box([0.075, 0.022, 0.04], 0.006), [mid - 0.006, s * (tall + 0.012), z]), put(box([0.02, 0.03, 0.035], 0.006), [mid - 0.042, s * (tall + 0.008), z - 0.002])]).concat([put(box([0.012, tall * 2 + 0.04, 0.024], 0.005), [mid - 0.046, 0, z + 0.016]), put(box([0.01, tall * 2 + 0.03, 0.02], 0.004), [mid + 0.028, 0, z - 0.012])]))],
		['bright', concat([1, -1].map((s) => put(hex(0.017, 0.012), [mid - 0.058, s * tall * 0.72, z + 0.018], [0, 0, 90])))]
	];
	const padAt = thick / 2 + padThick / 2 + 0.0005;
	const pads = [
		['lining', concat([1, -1].map((s) => put(box([padThick, tall * 1.75, 0.036], 0.003), [mid + s * padAt, 0, z])))],
		['steel', concat([1, -1].flatMap((s) => [put(box([0.005, tall * 1.95, 0.042], 0.002), [mid + s * (padAt + padThick / 2 + 0.0025), 0, z]), ...[1, -1].map((e) => put(box([0.005, 0.012, 0.014], 0.002), [mid + s * (padAt + padThick / 2 + 0.0025), e * tall * 1.0, z + 0.004]))]))]
	];
	const bore = rear ? 0.021 : 0.029;
	const inner = mid - padAt - padThick / 2 - 0.006;
	const caliper = [
		['cast', concat([
			put(box([0.1, tall * 1.3, 0.02], 0.007), [mid - 0.006, 0, z - 0.034]),
			...[1, -1].map((s) => put(box([0.012, tall * 0.5, 0.05], 0.005), [mid + padAt + padThick / 2 + 0.013, s * tall * 0.4, z - 0.012])),
			put(lathe([[0, -0.026], [bore + 0.004, -0.026], [bore + 0.008, -0.02], [bore + 0.008, 0.018], [bore, 0.018]], 26), [inner - 0.024, 0, z - 0.002], side),
			...[1, -1].map((s) => put(box([0.012, 0.03, 0.026], 0.005), [mid - 0.06, s * (tall + 0.008), z - 0.018]))
		])],
		// The piston: round, and hollow toward the pads.
		['bright', put(lathe([[bore, -0.004], [bore, 0.02], [bore - 0.006, 0.02], [bore - 0.006, 0.004], [0, 0.004]], 26), [inner - 0.018, 0, z - 0.002], side)],
		['steel', concat([1, -1].map((s) => bolt([mid - 0.071, s * (tall + 0.008), z - 0.018], [0, 0, 90])))],
		['rubber', hose([[inner - 0.045, 0.014, z - 0.012], [inner - 0.07, 0.04, z + 0.0], [inner - 0.085, 0.11, z + 0.03], [inner - 0.1, 0.19, z + 0.05], [inner - 0.13, 0.24, z + 0.06]], 0.0055, { around: 8 })]
	];
	const pins = [
		['bright', concat([1, -1].map((s) => put(can(0.0045, 0.075, { around: 12 }), [mid - 0.035, s * (tall + 0.008), z - 0.018], side)))],
		['rubber', concat([1, -1].map((s) => put(lathe([[0.006, -0.012], [0.01, -0.009], [0.007, -0.005], [0.01, -0.001], [0.007, 0.003], [0.01, 0.008], [0.008, 0.012]], 16, true), [mid - 0.043, s * (tall + 0.008), z - 0.018], side)))]
	];
	return { disc, hub, nuts, bracket, pads, caliper, pins };
}

function wheels() {
	const list = [];
	for (const [end, z] of [['front', 1.422], ['rear', -1.46]])
		for (const [letter, s] of [['l', 1], ['r', -1]]) {
			const made = brakes(end);
			const corner = end[0] + letter;
			const side = [0, 0, -90];
			// The guides mean the left ones by the plain names. Those on the right are the same, mirrored.
			const tail = s > 0 ? '' : '-right';
			const at = [0.7445 * s, 0.3415, z];
			const part = (name, looks, out) => ({ name, at, mirror: s < 0, looks, ...(out && { out: [out[0] * s, out[1], out[2]] }), key: `${end}-${name.replace(/-(right|fl|fr|rl|rr)$/, '')}` });
			list.push(
				// The wheel well's inner wall, which the source car lacks.
				part(`wheel-well-${corner}`, [['dark', put(prism(Array.from({ length: 13 }, (_, k) => [k % 12 ? -0.4 * Math.sin((k * Math.PI) / 12) : 0.12, -0.38 * Math.cos((k * Math.PI) / 12)]), 0.01), [-0.19, 0, 0], side)]]),
				part(corner === 'fl' ? 'wheel-hub' : `wheel-hub-${corner}`, made.hub),
				part(corner === 'fl' ? 'wheel-nuts' : `wheel-nuts-${corner}`, made.nuts, [0.12, 0, 0]),
				part(`brake-disc-${end}${tail}`, made.disc, [0.25, 0, 0]),
				part(`brake-caliper-${end}${tail}`, made.caliper, [0, 0.06, -0.12]),
				part(`brake-bracket-${end}${tail}`, made.bracket, [0, 0, -0.16]),
				part(`brake-pads-${end}${tail}`, made.pads, [0, 0, -0.1]),
				part(`brake-slide-pins-${end}${tail}`, made.pins, [-0.09, 0, 0])
			);
		}
	return list;
}

function cowl() {
	// Four rows of slots in a plate that slopes toward the hood.
	const slots = [-0.035, -0.012, 0.011, 0.034].map((z) => many(27, (k) => put(box([0.031, 0.004, 0.009], 0.001), [-0.53 + k * 0.037, 0.0032, z])));
	return [
		{
			name: 'cowl-cover',
			at: [0, 1.02, 1.465],
			out: [0, 0.1, 0.25],
			looks: [
				['black', concat([put(box([1.22, 0.008, 0.115], 0.003), [0, 0.018, -0.02], [18, 0, 0]), put(box([1.21, 0.112, 0.01], 0.003), [0, -0.046, 0.041]), put(box([1.2, 0.008, 0.03], 0.003), [0, -0.1, 0.058])])],
				['line', put(concat(slots), [0, 0.018, -0.02], [18, 0, 0])]
			]
		},
		{
			name: 'wiper-motor',
			at: [0.1, 0.965, 1.43],
			out: [0, 0.12, 0.2],
			looks: [
				['steel', concat([hose([[-0.4, 0.01, 0.01], [0.4, 0.01, -0.03]], 0.011, { steps: 1 }), hose([[-0.36, 0.03, 0.02], [0.05, 0.025, 0.02]], 0.006, { steps: 1, around: 8 }), hose([[0.05, 0.025, 0.02], [0.36, 0.03, -0.01]], 0.006, { steps: 1, around: 8 }), ...[-0.38, 0.38].map((x) => put(can(0.014, 0.06), [x, 0.025, x < 0 ? 0.01 : -0.03]))])],
				['dark', concat([put(can(0.032, 0.1, { bevel: 0.008 }), [0.1, -0.015, 0.03], [0, 0, 90]), put(box([0.07, 0.03, 0.07], 0.01), [0.03, -0.005, 0.025])])]
			]
		},
		{ name: 'cowl-brace', at: [0.55, 0.955, 1.49], out: [0, 0.15, 0], looks: [['steel', concat([put(box([0.03, 0.006, 0.2], 0.002), [0, 0, 0]), put(box([0.006, 0.02, 0.19], 0.002), [0.013, -0.008, 0]), ...[-0.085, 0, 0.085].map((z) => bolt([0, 0.006, z], [0, 0, 0], 0.012))])]] },
		{
			name: 'cowl-tray',
			at: [0, 0.905, 1.415],
			out: [0, 0.18, 0.15],
			looks: [['silver', concat([box([1.16, 0.006, 0.16], 0.002), put(box([1.16, 0.03, 0.006], 0.002), [0, 0.013, 0.08]), put(box([1.16, 0.09, 0.006], 0.002), [0, 0.042, -0.08]), many(9, (k) => bolt([-0.52 + k * 0.13, 0.006, 0.06], [0, 0, 0], 0.012))])]]
		},
		...[0, 1, 2, 3].flatMap((k) => {
			const [x, tail] = [-0.42 + k * 0.09, k ? `-${k + 1}` : ''];
			return [
				{
					name: `ignition-coil${tail}`,
					at: [x, 0.868, 1.56],
					out: [0, 0.2, 0],
					key: 'coil',
					looks: [
						['line', concat([put(box([0.034, 0.02, 0.062], 0.005), [0, 0.0, 0.004]), put(can(0.0115, 0.1), [0, -0.055, 0]), put(can(0.0085, 0.03), [0, -0.11, 0])])],
						['gray', put(box([0.02, 0.018, 0.02], 0.004), [0, 0.002, -0.034])],
						['steel', bolt([0, 0.014, 0.028], [0, 0, 0], 0.01)]
					]
				},
				{
					name: `spark-plug${tail}`,
					at: [x, 0.72, 1.56],
					out: [0, 0.32, 0],
					key: 'plug',
					looks: [
						['white', put(lathe([[0.005, 0], [0.0052, 0.03], [0.004, 0.036]], 16), [0, 0.006, 0])],
						['steel', concat([put(hex(0.014, 0.012), [0, 0, 0]), put(can(0.0085, 0.006), [0, -0.009, 0]), put(can(0.0062, 0.024, { around: 14 }), [0, -0.023, 0]), many(6, (n) => put(pipe(0.0069, 0.005, 0.0016, 14), [0, -0.0135 - n * 0.0036, 0])), put(can(0.003, 0.012), [0, 0.046, 0]), put(can(0.0012, 0.006, { around: 8 }), [0, -0.038, 0]), hose([[0.0058, -0.034, 0], [0.0058, -0.0425, 0], [0, -0.0435, 0]], 0.0011, { around: 6, steps: 3 })])]
					]
				}
			];
		})
	];
}

function inside() {
	const x = -0.37;
	const row = 'By eye: where it sits under the dashboard is from the drawings';
	return [
		{
			name: 'glove-box',
			at: [x, 0.58, 0.615],
			hinge: [1, 0, 0],
			openAngle: -70 * degrees,
			approximate: row,
			looks: [['dark', concat([put(box([0.37, 0.19, 0.02], 0.008), [0, 0.095, 0]), put(box([0.33, 0.008, 0.17], 0.003), [0, 0.01, 0.09]), ...[-0.165, 0.165].map((e) => put(box([0.006, 0.15, 0.16], 0.002), [e, 0.08, 0.085])), put(box([0.33, 0.15, 0.006], 0.002), [0, 0.08, 0.17])])], ['steel', put(box([0.07, 0.018, 0.01], 0.004), [0, 0.165, -0.012])]]
		},
		{ name: 'cabin-filter-cover', at: [x, 0.7, 0.83], out: [0, 0, -0.15], approximate: row, looks: [['line', concat([box([0.24, 0.04, 0.012], 0.003), ...[-0.108, 0.108].map((e) => put(box([0.014, 0.024, 0.01], 0.003), [e, 0, -0.008]))])]] },
		{
			name: 'cabin-air-filter',
			at: [x, 0.7, 0.935],
			out: [0, 0, -0.3],
			approximate: row,
			looks: [
				['white', put(pleats([0.2, 0.026, 0.186], 20), [0, 0, 0])],
				['gray', concat([...[-1, 1].map((e) => put(box([0.211, 0.03, 0.005], 0.001), [0, 0, e * 0.094])), ...[-1, 1].map((e) => put(box([0.005, 0.03, 0.193], 0.001), [e * 0.103, 0, 0]))])],
				// The arrow at its near edge.
				['line', put(prism([[-0.004, 0.009], [0.004, 0.009], [0.004, -0.001], [0.009, -0.001], [0, -0.01], [-0.009, -0.001], [-0.004, -0.001]].map(([a, b]) => [a, b]), 0.001), [0.06, 0, -0.0972], [90, 0, 0])]
			],
			marks: [{ text: 'UP', at: [0.08, 0, -0.098] }]
		},
		{
			name: 'battery-vent',
			at: [-0.135, 0.36, 0.02],
			approximate: "Which side of the console it's on is from the manual, its height is by eye",
			looks: [['line', concat([...[-1, 1].map((e) => put(box([0.008, 0.006, 0.16], 0.002), [0, e * 0.026, 0])), ...[-1, 1].map((e) => put(box([0.008, 0.056, 0.006], 0.002), [0, 0, e * 0.078]))])], ['gray', many(9, (k) => put(box([0.005, 0.045, 0.005], 0.001), [0, 0, -0.064 + k * 0.016], [0, 30, 0]))]]
		},
		{ name: 'hybrid-battery', at: [0, 0.39, 0.05], looks: [['dark', concat([box([0.2, 0.15, 0.7], 0.012), many(11, (k) => put(box([0.204, 0.14, 0.006], 0.002), [0, 0, -0.3 + k * 0.06]))])], ['orange', put(box([0.08, 0.05, 0.03], 0.008), [0, -0.02, 0.36])]] },
		{ name: 'air-vents', at: [0, 0.93, 0.62], approximate: 'By eye, on a dashboard that is simpler than the real one', looks: [['line', concat([-0.55, -0.09, 0.09, 0.55].map((e) => concat([put(box([0.13, 0.06, 0.012], 0.006), [e, 0, 0])])))], ['gray', concat([-0.55, -0.09, 0.09, 0.55].flatMap((e) => [-0.016, 0, 0.016].map((y) => put(box([0.112, 0.004, 0.012], 0.001), [e, y, -0.004], [25, 0, 0]))))]] },
		{ name: 'brake-pedal', at: [0.36, 0.47, 0.9], looks: [['rubber', concat([put(box([0.1, 0.055, 0.014], 0.005), [0, 0, 0], [-35, 0, 0]), ...[-0.03, 0, 0.03].map((e) => put(box([0.012, 0.05, 0.006], 0.002), [e, 0.005, -0.009], [-35, 0, 0]))])], ['steel', hose([[0, 0.01, 0.01], [0, 0.14, 0.08], [0, 0.3, 0.09]], 0.009, { around: 8 })]] },
		{ name: 'parking-brake-pedal', at: [0.56, 0.49, 0.9], looks: [['rubber', put(box([0.055, 0.06, 0.014], 0.005), [0, 0, 0], [-35, 0, 0])], ['steel', hose([[0, 0.01, 0.01], [0, 0.13, 0.07], [0, 0.28, 0.07]], 0.008, { around: 8 })]] },
		{
			name: 'battery-12v',
			at: [-0.58, 0.55, -1.86],
			out: [0, 0.3, 0],
			looks: [
				['gray', concat([put(box([0.13, 0.17, 0.24], 0.008), [0, -0.01, 0]), put(box([0.135, 0.02, 0.245], 0.006), [0, 0.078, 0])])],
				['steel', concat([-0.085, 0.085].map((e) => put(can(0.009, 0.02), [0.035, 0.098, e])))],
				['red', concat([put(box([0.034, 0.018, 0.034], 0.006), [0.035, 0.1, 0.085]), hose([[0.035, 0.1, 0.1], [0.05, 0.1, 0.14], [0.08, 0.03, 0.16]], 0.007, { around: 8 })])]
			],
			marks: [{ text: '+', at: [0, 0.09, 0.085] }, { text: '−', at: [0, 0.09, -0.085] }],
			parts: [
				{
					name: 'battery-12v-minus',
					at: [0.035, 0.1, -0.085],
					out: [0.05, 0.08, -0.04],
					looks: [
						['steel', concat([pipe(0.016, 0.0095, 0.016), put(box([0.03, 0.013, 0.02], 0.003), [0.022, 0, 0]), put(hex(0.01, 0.01), [0.028, 0.0, 0.015], [90, 0, 0])])],
						['line', hose([[0.034, 0, 0], [0.06, 0.004, -0.02], [0.085, -0.03, -0.05], [0.09, -0.1, -0.06]], 0.0075, { around: 8 })]
					]
				}
			]
		},
		{ name: 'boot-side-box-right', at: [-0.62, 0.672, -1.86], out: [0, 0.25, 0], looks: [['dark', concat([box([0.2, 0.05, 0.27], 0.012), put(box([0.05, 0.004, 0.02], 0.001), [0.05, 0.026, 0])])]] }
	];
}

/** Parts of bigger ones that are always there: the flap in the engine's lower cover, and the valve on the left front wheel. */
export const flap = {
	name: 'under-cover-flap',
	at: [-0.25, 0.184, 1.585],
	hinge: [1, 0, 0],
	openAngle: 80 * degrees,
	looks: [
		['dark', concat([put(box([0.3, 0.006, 0.25], 0.002), [0, 0, 0.125]), many(5, (k) => put(box([0.012, 0.005, 0.2], 0.002), [-0.11 + k * 0.055, -0.004, 0.125]))])],
		['bright', concat([-0.11, 0, 0.11].map((x) => concat([put(can(0.011, 0.005), [x, -0.0055, 0.238]), put(can(0.005, 0.01), [x, -0.006, 0.238])])))]
	]
};
/** The opening it leaves in the cover: `[from x, to x, from z, to z]`. */
export const flapHole = [-0.4, -0.1, 1.585, 1.835];
export const valve = { name: 'tire-valve', at: [0.838, 0.172, 1.31], looks: [['line', put(concat([can(0.0042, 0.022, { around: 12 }), put(can(0.0052, 0.012, { around: 12 }), [0, 0.008, 0])]), [0, 0, 0], [0, 0, -75])]], out: [0.04, 0, 0] };

/** Every group is one node that the app can leave out as a whole, and does until something in it shows. */
export const workshop = () => [
	{ name: 'workshop-bay', parts: bay() },
	{ name: 'workshop-cowl', parts: cowl() },
	// The source's rough brakes give way to these.
	{ name: 'workshop-wheels', replaces: ['brake-fl', 'brake-fr', 'brake-rl', 'brake-rr'], parts: wheels() },
	// The closed car's flat underside hides them.
	{ name: 'workshop-under', replaces: ['trim-floor'], parts: under() },
	{ name: 'workshop-tools', parts: tools() },
	{ name: 'workshop-inside', parts: inside() }
];
