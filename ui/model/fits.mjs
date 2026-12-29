/**
 * Does it fit in the car?
 *
 *   node fits.mjs [--seats two] 180x80x40 [more boxes, or an .stl/.glb]
 *   node fits.mjs --seats two --space space.stl      the empty room as a closed mesh, in meters
 *   node fits.mjs --measures                         every size, its source and error, and the volumes
 *
 * Exits with 0 for yes, 1 for no, 2 for too close to call, and 3 when the question is wrong. More in CLAUDE.md.
 */
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { measures, table } from './measures.mjs';
import { boxPoints, clearance, dice, matrix, pack, placed, places, settle, toBox, wayOut } from './packing.mjs';
import { frontRange, seatNames, setups, sillZ, slideRange, solids, spaceFor, volumes } from './space.mjs';

const usage = `Usage: node fits.mjs [options] <length>x<width>x<height> [...]    in centimeters, or an .stl or .glb file

  --seats any|two|five|seven   how many people sit; "any" (the usual) tries seven, five, and two in turn
  --fold 2r,3l,3r              exactly these seats folded instead (${seatNames.join(', ')}: l is the car's left)
  --slide <cm>                 the upright second row slid forward, up to ${slideRange * 100}
  --front <cm>                 both front seats moved forward from their usual place, up to ${frontRange * 100}
  --passenger reclined         the front passenger seat leaned back, for long things (parked trial only: see CLAUDE.md)
  --tailgate open              it may stick out at the back
  --upright                    this side up: the third number stays the height
  --unit m|cm|mm               of the file; .glb is in meters, .stl in millimeters unless you say so
  --picture <file.webp>        where the picture goes, --no-picture for none
  --space <file.stl|file.glb>  also write the empty room of that seat setup
  --json                       the answer as JSON
  --measures                   the sizes behind all this`;

/** One search in one room. Exported for the tests. */
export function searchOne(seats, thing, { m = measures, upright = false, cell = 0.02 } = {}) {
	const inside = spaceFor(seats, m, cell);
	const open = seats.tailgate === 'open' ? inside : spaceFor({ ...seats, tailgate: 'open' }, m, cell);
	const tried = {};
	for (const level of ['tight', 'nominal', 'loose']) {
		const random = dice();
		const found = places(inside[level], thing, { upright, random });
		const best = { ...found[0], clearance: clearance(inside[level], thing.fine, found[0]) };
		let way = null;
		let narrowest = -Infinity;
		const good = found.filter((pose) => clearance(inside[level], thing.fine, pose, 0) >= 0);
		for (const pose of good.slice(0, 6)) {
			// Lying on something first; from the middle of the air there may be a way in where that has none.
			for (const p of [settle(inside[level], thing.coarse, pose, random, { upright }), pose]) {
				const out = wayOut(open[level], thing.coarse, p, random, { upright });
				if (out.narrowest > narrowest) narrowest = out.narrowest;
				if (!out.way) continue;
				way = out.way;
				best.q = p.q;
				best.t = p.t;
				break;
			}
			if (way) break;
		}
		tried[level] = { fits: good.length > 0, gets: !!way, way, pose: { q: best.q, t: best.t }, clearance: best.clearance, narrowest };
		// Something that fits the tightest room fits, whatever the errors.
		if (way) break;
	}
	return { tried, inside, open, answer: tried.tight.gets ? 'yes' : tried.nominal.gets || tried.loose.gets ? 'close' : 'no' };
}

/** What a pose nearly touches, with the measures behind it, the least certain first. */
export function touching(list, points, pose, reach = 0) {
	const near = new Map();
	for (const { name, by, error, at } of list) {
		const d = clearance(at, points, pose);
		if (d < error + 0.012 + reach && (!near.has(name) || near.get(name).distance > d)) near.set(name, { name, by, error, distance: d });
	}
	return [...near.values()].sort((a, b) => b.error - a.error || a.distance - b.distance);
}

export function boxThing(size, name) {
	const half = size.map((v) => v / 2);
	return { name, size, half, corners: boxPoints(half, 10), coarse: boxPoints(half, Math.max(0.06, Math.max(...size) / 24)), fine: boxPoints(half, 0.025) };
}

/** Several things, along the car's axes. */
export function searchMany(seats, things, { m = measures, cell = 0.02 } = {}) {
	const inside = spaceFor(seats, m, cell);
	const open = seats.tailgate === 'open' ? inside : spaceFor({ ...seats, tailgate: 'open' }, m, cell);
	// More than all the air there is needs no search. A tenth more, for a car that's bigger than the model.
	const liters = things.reduce((sum, { size }) => sum + size[0] * size[1] * size[2] * 1000, 0);
	if (seats.tailgate !== 'open' && seats.passenger !== 'reclined' && liters > volumes(seats, m).air * 1.1) return { inside, answer: 'no', done: [], liters };
	for (const level of ['tight', 'nominal', 'loose']) {
		const random = dice();
		const done = pack(inside[level], things, random);
		if (done.length < things.length) {
			if (level === 'loose') return { inside, answer: 'no', done };
			continue;
		}
		// Each goes in before the next, past those that are already there.
		let room = open[level];
		const stuck = done.filter((one) => {
			const out = wayOut(room, things[one.k].coarse, one, random, { upright: things[one.k].upright });
			const [before, there] = [room, toBox(one, things[one.k].half)];
			room = (x, y, z) => Math.min(before(x, y, z), there(x, y, z) + 0.002);
			return !out.way;
		});
		if (!stuck.length) return { inside, answer: level === 'tight' ? 'yes' : 'close', done };
		if (level === 'loose') return { inside, answer: 'no', done, stuck };
	}
}

const cm = (v) => `${(v * 100).toFixed(1).replace(/\.0$/, '')} cm`;
const words = (seats) => {
	const folded = seats.folded;
	const known = Object.entries(setups).find(([, list]) => list.length === folded.length && list.every((one) => folded.includes(one)));
	return [
		known ? { seven: 'all seven seats up', five: 'third row folded', two: 'second and third row folded' }[known[0]] : `folded: ${folded.join(', ')}`,
		seats.slide ? `second row ${cm(seats.slide)} forward` : null,
		seats.front ? `front seats ${cm(seats.front)} forward` : null,
		seats.passenger === 'reclined' ? 'passenger seat reclined' : null,
		seats.tailgate === 'open' ? 'tailgate open' : null
	].filter(Boolean).join(', ');
};

/** How a thing lies, in words. */
function lies({ q, t }, half) {
	const m = matrix(q);
	const axes = [0, 1, 2].map((k) => [m[k], m[3 + k], m[6 + k]]);
	const long = half.indexOf(Math.max(...half));
	const [x, y, z] = axes[long];
	const flat = Math.hypot(x, z);
	const tilt = Math.round((Math.atan2(Math.abs(y), flat) * 180) / Math.PI);
	const turn = Math.round((Math.atan2(Math.abs(x), Math.abs(z)) * 180) / Math.PI);
	const up = axes.map((a) => Math.abs(a[1])).reduce((top, v, k, all) => (v > all[top] ? k : top), 0);
	const parts = [];
	if (tilt > 80) parts.push('standing on end');
	else parts.push(turn < 45 ? (turn > 3 ? `lengthwise, turned by ${turn}°` : 'lengthwise') : turn < 87 ? `across the car, turned by ${90 - turn}°` : 'across the car', tilt > 2 ? `its ${y * Math.sign(z || 1) > 0 ? 'front' : 'rear'} end up by ${tilt}°` : 'level');
	parts.push(`${cm(half[up] * 2)} side up`);
	return `${parts.join(', ')}; its middle ${cm(t[2] - sillZ)} ahead of the sill, ${cm(t[1] - measures.floorHeight.value)} over the boot floor, ${Math.abs(t[0]) < 0.01 ? 'in the middle' : `${cm(Math.abs(t[0]))} to the ${t[0] > 0 ? 'left' : 'right'}`}`;
}

/** How far it can move each way before it touches something. */
function slack(room, points, pose) {
	const far = (axis, sign) => {
		let d = 0;
		while (d < 0.6 && clearance(room, points, { q: pose.q, t: pose.t.map((v, k) => (k === axis ? v + sign * (d + 0.005) : v)) }, 0) >= 0) d += 0.005;
		return d;
	};
	return { up: far(1, 1), sideways: far(0, 1) + far(0, -1), lengthwise: far(2, 1) + far(2, -1) };
}

async function main() {
	let parsed;
	try {
		parsed = parseArgs({
			allowPositionals: true,
			options: { seats: { type: 'string', default: 'any' }, fold: { type: 'string' }, slide: { type: 'string', default: '0' }, front: { type: 'string', default: '0' }, passenger: { type: 'string', default: 'normal' }, tailgate: { type: 'string', default: 'closed' }, upright: { type: 'boolean', default: false }, unit: { type: 'string' }, picture: { type: 'string' }, 'no-picture': { type: 'boolean' }, space: { type: 'string' }, json: { type: 'boolean' }, measures: { type: 'boolean' }, help: { type: 'boolean' } }
		});
	} catch (error) {
		return fail(error.message);
	}
	const { values, positionals } = parsed;
	if (values.help) return void console.log(usage);
	if (values.measures) return showMeasures();
	const slide = Number(values.slide) / 100;
	if (!(slide >= 0 && slide <= slideRange)) return fail(`--slide goes from 0 to ${slideRange * 100}`);
	const front = Number(values.front) / 100;
	if (!(front >= 0 && front <= frontRange)) return fail(`--front goes from 0 to ${frontRange * 100}`);
	if (!['normal', 'reclined'].includes(values.passenger)) return fail('--passenger is normal or reclined');
	if (!['closed', 'open'].includes(values.tailgate)) return fail('--tailgate is closed or open');
	const rest = { slide, front, passenger: values.passenger, tailgate: values.tailgate };
	let options;
	if (values.fold !== undefined) {
		const folded = values.fold.split(',').filter(Boolean);
		if (folded.some((one) => !seatNames.includes(one))) return fail(`--fold takes ${seatNames.join(', ')}`);
		// An upright third row needs the second one upright too, or its people sit in the cargo; that's fine for the search.
		options = [{ folded, ...rest }];
	} else if (values.seats === 'any') options = ['seven', 'five', 'two'].map((name) => ({ folded: setups[name], ...rest }));
	else if (setups[values.seats]) options = [{ folded: setups[values.seats], ...rest }];
	else return fail('--seats is any, two, five, or seven');

	if (values.space) {
		const { writeRoom } = await import('./room-mesh.mjs');
		const seats = options.at(-1);
		const { liters } = await writeRoom(values.space, seats);
		if (!values.json) console.log(`${values.space}: the room with ${words(seats)}, ${Math.round(liters)} liters of air up to the front, in meters`);
	}
	if (!positionals.length) return values.space ? undefined : fail('What should fit?');
	const things = [];
	for (const what of positionals) {
		const size = what.match(/^(\d+(?:\.\d+)?)[x×*](\d+(?:\.\d+)?)[x×*](\d+(?:\.\d+)?)$/i);
		if (size) {
			// Along the car's length first, like someone would say it: length, width, height.
			const [length, width, height] = size.slice(1).map((v) => Number(v) / 100);
			if (!(Math.min(length, width, height) > 0) || Math.max(length, width, height) > 6) return fail(`${what}: sizes are in centimeters`);
			things.push({ ...boxThing([width, height, length], what), upright: values.upright });
		} else if (/\.(stl|glb)$/i.test(what)) {
			const { readThing } = await import('./room-mesh.mjs');
			try {
				things.push({ ...(await readThing(what, values.unit)), upright: values.upright });
			} catch (error) {
				return fail(`${what}: ${error.message}`);
			}
		} else return fail(`${what}: neither a size like 180x80x40 nor an .stl or .glb file`);
	}

	const started = Date.now();
	const results = [];
	for (const seats of options) {
		const result = things.length === 1 ? searchOne(seats, things[0], { upright: values.upright }) : searchMany(seats, things);
		results.push({ seats, ...result });
		if (result.answer === 'yes') break;
	}
	const rank = { yes: 0, close: 1, no: 2 };
	const result = results.reduce((best, one) => (rank[one.answer] < rank[best.answer] || (one.answer === 'no' && best.answer === 'no') ? one : best));
	const last = result.seats;
	const more = result.answer === 'yes' ? [] : [last.folded.length < 5 && '--seats two', last.folded.length === 5 && !last.front && last.passenger === 'normal' && '--front 15', last.folded.includes('2r') && last.passenger === 'normal' && '--passenger reclined', last.tailgate === 'closed' && '--tailgate open'].filter(Boolean);
	const report = things.length === 1 ? reportOne(result, things[0]) : reportMany(result, things);
	report.seconds = (Date.now() - started) / 1000;
	if (results.length > 1) report.others = results.filter((one) => one !== result).map((one) => `${words(one.seats)}: ${{ yes: 'yes', close: 'too close to call', no: 'no' }[one.answer]}`);
	if (more.length) report.lines.push(`More room to try: ${more.join(', ')}`);
	if (report.poses.length && !values['no-picture']) {
		const { drawCargo } = await import('./room-mesh.mjs');
		report.picture = resolve(values.picture ?? join(tmpdir(), 'fits.webp'));
		await drawCargo(report.picture, result.seats, report.poses.map(({ k, ...pose }) => ({ thing: things[k], pose })));
	}
	if (values.json) console.log(JSON.stringify(report, null, '\t'));
	else {
		console.log(report.lines.join('\n'));
		if (report.others?.length) console.log(`Also tried: ${report.others.join('; ')}`);
		if (report.picture) console.log(`Picture: ${report.picture}${result.seats.passenger === 'reclined' || result.seats.front ? ' (it shows the front seats in their usual place)' : ''}`);
	}
	process.exitCode = { yes: 0, no: 1, close: 2 }[result.answer];
}

const measureLines = (near) => {
	const names = [...new Set(near.flatMap(({ by }) => [...by].sort((a, b) => measures[b].error - measures[a].error)))].filter((name) => measures[name].kind !== 'measured' || measures[name].error > 0.005);
	return names.slice(0, 4).map((name) => `  ${name}: ${table[name].how}. Now ${cm(measures[name].value)} ± ${cm(measures[name].error)}, ${measures[name].kind}`);
};

function reportOne({ seats, answer, tried, inside }, thing) {
	const { tight, nominal, loose } = tried;
	const title = `${thing.name}, with ${words(seats)}`;
	if (answer === 'yes') {
		const pose = tight.pose;
		const room = slack(inside.nominal, thing.fine, pose);
		const near = touching(inside.list, thing.fine, pose, 0.02);
		const air = clearance(inside.nominal, thing.fine, pose);
		return {
			answer, seats, poses: [{ k: 0, ...pose }], slack: room,
			lines: [
				`YES: ${title}. It also goes in through the tailgate.`,
				`How: ${lies(pose, thing.half)}`,
				`Room left there: ${cm(room.up)} up, ${cm(room.sideways)} sideways, ${cm(room.lengthwise)} lengthwise`,
				`Safety: it still fits if every size of the model is off by its likely error, with half a centimeter of air. Best place: ${cm(Math.max(0, tight.clearance + 0.005))} beyond that.`,
				...(near.length ? [`Nearest: ${near.slice(0, 3).map(({ name }) => name).join(', ')}`] : []),
				...(air < 0 ? ['It lies on soft trim there.'] : []),
				...(seats.passenger === 'reclined' ? ['The manual forbids driving with a leaned-back seat as a load floor.'] : [])
			]
		};
	}
	const one = nominal.gets ? nominal : (loose ?? nominal);
	const near = touching(inside.list, thing.fine, one.pose);
	// It's short on both sides of the best place, so the thing is about twice that too big.
	const missing = Math.max(0, -2 * (nominal.clearance ?? 0));
	if (answer === 'close')
		return {
			answer, seats, poses: [{ k: 0, ...one.pose }], measure: near.map(({ name, by }) => ({ name, by })),
			lines: [
				`TOO CLOSE TO CALL: ${title}.`,
				nominal.gets ? `By the model it fits, but only with up to ${cm(Math.max(0, nominal.clearance))} of air around it, less than the model may be off.` : nominal.fits ? "By the model it fits inside, but there's no way in through the tailgate unless the real car is a little bigger." : `By the model it's about ${cm(missing)} too big, but the model may be off by more.`,
				`How it would lie: ${lies(one.pose, thing.half)}`,
				`It touches: ${near.slice(0, 5).map(({ name }) => name).join(', ')}`,
				'Measure, and put it into tape.json:',
				...measureLines(near)
			]
		};
	return {
		answer, seats, poses: [],
		lines: [
			`NO: ${title}.`,
			nominal.fits ? 'It would fit inside, but no way in through the tailgate was found, even if the real car is a little bigger.' : loose.fits ? "It would only fit inside a bigger car than the model says, and there's no way in through the tailgate." : `At its best place it's still about ${cm(missing)} too big, more than the model may be off.`,
			`In the way: ${near.slice(0, 5).map(({ name }) => name).join(', ') || 'everything around it'}`
		]
	};
}

function reportMany({ seats, answer, done, stuck, liters, inside }, things) {
	const title = `${things.map(({ name }) => name).join(' + ')}, with ${words(seats)}`;
	const lines = done.map((one, n) => `  ${n + 1}. ${things[one.k].name}: ${lies(one, things[one.k].half)}`);
	if (answer === 'yes') return { answer, seats, poses: done, lines: [`YES: ${title}.`, 'In this order, through the tailgate:', ...lines, 'Safety: it still fits if every size of the model is off by its likely error.'] };
	if (answer === 'close') {
		const near = done.flatMap((one) => touching(inside.list, things[one.k].fine, one)).sort((a, b) => b.error - a.error);
		return { answer, seats, poses: done, lines: [`TOO CLOSE TO CALL: ${title}.`, 'It only fits if the real car is at least as big as the model says:', ...lines, 'Measure, and put it into tape.json:', ...measureLines(near)] };
	}
	return { answer, seats, poses: [], lines: [`NO: ${title}.`, liters ? `That's ${Math.round(liters)} liters, more than there's room for.` : stuck?.length ? `There's room for all, but no way in was found for ${stuck.map(({ k }) => things[k].name).join(', ')}.` : `Only ${done.length} of ${things.length} found a place, with everything laid along the car's axes. By hand, tilting some may still help.`] };
}

function showMeasures() {
	for (const [name, one] of Object.entries(measures)) console.log(`${name.padEnd(14)} ${(one.value * 100).toFixed(1).padStart(6)} ± ${(one.error * 100).toFixed(1)}  ${one.kind.padEnd(9)}  ${one.source}\n${' '.repeat(33)}${one.how}`);
	console.log('\nVolumes in liters, up to the roof, with the 60 under the floor');
	for (const [name, published] of [['seven', 232], ['five', 784], ['two', 1750]]) {
		const { air, bricks } = volumes({ folded: setups[name] });
		console.log(`${name.padEnd(6)} published ${String(published).padStart(5)}, test bricks ${String(Math.round(bricks)).padStart(5)} (${((bricks / published - 1) * 100).toFixed(1)}%), all the air ${Math.round(air)}`);
	}
}

function fail(message) {
	console.error(`${message}\n\n${usage}`);
	process.exitCode = 3;
}

if (import.meta.filename === process.argv[1]) await main();
