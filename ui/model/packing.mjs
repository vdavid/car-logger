/**
 * Finds where things fit in the room of `space.mjs`, and how they get in through the tailgate. A thing is a cloud of
 * points on its surface around its middle, and a pose `{ q, t }` a quaternion and a place. All lengths in meters.
 * Random, but with a fixed seed, so the same question always gets the same answer.
 */
import { curves, sillZ } from './space.mjs';

/** A small repeatable generator (mulberry32). */
export function dice(seed = 7) {
	return () => {
		seed = (seed + 0x6d2b79f5) | 0;
		let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

export const times = ([a, b, c, d], [e, f, g, h]) => [d * e + a * h + b * g - c * f, d * f - a * g + b * h + c * e, d * g + a * f - b * e + c * h, d * h - a * e - b * f - c * g];
export const spin = ([x, y, z], angle) => [x * Math.sin(angle / 2), y * Math.sin(angle / 2), z * Math.sin(angle / 2), Math.cos(angle / 2)];
/** A quaternion as the rows of its matrix. */
export function matrix([x, y, z, w]) {
	const n = Math.hypot(x, y, z, w);
	[x, y, z, w] = [x / n, y / n, z / n, w / n];
	return [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)];
}
export const placed = ({ q, t }, [x, y, z]) => {
	const m = matrix(q);
	return [m[0] * x + m[1] * y + m[2] * z + t[0], m[3] * x + m[4] * y + m[5] * z + t[1], m[6] * x + m[7] * y + m[8] * z + t[2]];
};

/** Points over a box, corners first, since those hit first. `half` is half its size. */
export function boxPoints(half, step) {
	const ticks = half.map((h) => {
		const n = Math.max(1, Math.ceil((2 * h) / step));
		return Array.from({ length: n + 1 }, (_, k) => -h + (2 * h * k) / n);
	});
	const points = [];
	for (const x of ticks[0])
		for (const y of ticks[1])
			for (const z of ticks[2]) {
				const ends = [x, y, z].filter((v, k) => Math.abs(Math.abs(v) - half[k]) < 1e-9).length;
				if (ends) points.push([ends, x, y, z]);
			}
	return Float64Array.from(points.sort((a, b) => b[0] - a[0]).flatMap(([, ...p]) => p));
}

/** The least distance of any point to what's around, but no exact one below `enough`. */
export function clearance(room, points, { q, t }, enough = -Infinity) {
	const m = matrix(q);
	let least = Infinity;
	for (let n = 0; n < points.length; n += 3) {
		const [x, y, z] = [points[n], points[n + 1], points[n + 2]];
		const d = room(m[0] * x + m[1] * y + m[2] * z + t[0], m[3] * x + m[4] * y + m[5] * z + t[1], m[6] * x + m[7] * y + m[8] * z + t[2]);
		if (d < least && (least = d) < enough) return least;
	}
	return least;
}

const degrees = Math.PI / 180;
/** The six ways to lay a box along the car's axes. */
const lays = [[0, 0, 0, 1], spin([0, 1, 0], Math.PI / 2), spin([1, 0, 0], Math.PI / 2), spin([0, 0, 1], Math.PI / 2), times(spin([0, 1, 0], Math.PI / 2), spin([1, 0, 0], Math.PI / 2)), times(spin([1, 0, 0], Math.PI / 2), spin([0, 1, 0], Math.PI / 2))];
const tilts = [0, 4, -4, 8, -8, 14, -14, 22, -22, 32, -32, 45, -45].map((a) => a * degrees);

/** Climbs from a pose to a better one. `better(pose, enough)` is what to raise. */
function climb(better, start, random, { rounds = 400, move = 0.08, turn = 0.12, upright = false } = {}) {
	let best = start;
	let score = better(start, -Infinity);
	let size = 1;
	for (let round = 0; round < rounds; round++) {
		const wild = () => (random() + random() + random() - 1.5) * size;
		const t = best.t.map((v) => v + wild() * move);
		const axis = upright ? [0, 1, 0] : [random() - 0.5, random() - 0.5, random() - 0.5];
		const n = Math.hypot(...axis) || 1;
		const q = random() < 0.3 ? best.q : times(spin(axis.map((v) => v / n), wild() * turn), best.q);
		const next = better({ q, t }, score);
		if (next > score) [best, score] = [{ q, t }, next];
		else size = Math.max(0.02, size * 0.988);
	}
	return { ...best, score };
}

/** The best places for one thing, best first: `[{ q, t, score }]`, `score` its clearance. `corners` are its box's. */
export function places(room, { coarse, corners }, { upright = false, random = dice(), keep = 48, rounds = 400 } = {}) {
	const starts = [];
	for (const lay of upright ? [lays[0], lays[1]] : lays)
		for (const yaw of tilts)
			for (const pitch of upright ? [0] : tilts) {
				const q = times(spin([0, 1, 0], yaw), times(spin([1, 0, 0], pitch), lay));
				let best;
				let score = -0.35;
				for (let z = sillZ + 0.1; z < 0.5; z += 0.12)
					for (let y = 0.7; y < 1.5; y += 0.1)
						for (let x = -0.45; x < 0.5; x += 0.15) {
							const next = clearance(room, corners, { q, t: [x, y, z] }, score);
							if (next > score) [best, score] = [{ q, t: [x, y, z] }, next];
						}
				if (best) starts.push({ ...best, score });
			}
	starts.sort((a, b) => b.score - a.score);
	const found = starts.slice(0, keep).map((start) => climb((pose, enough) => clearance(room, coarse, pose, enough), start, random, { rounds, upright }));
	found.sort((a, b) => b.score - a.score);
	return found.slice(0, 8).map((pose) => climb((next, enough) => clearance(room, coarse, next, enough), pose, random, { rounds: 500, move: 0.01, turn: 0.015, upright })).sort((a, b) => b.score - a.score);
}

/** Lets a thing down until it lies on something, without coming nearer to anything than `least`. */
export function settle(room, points, pose, random, { least = 0, upright = false } = {}) {
	const lower = (next, enough) => {
		const low = -next.t[1];
		return low > enough && clearance(room, points, next, least) >= least ? low : -Infinity;
	};
	// Each round starts with big moves again, or a tilted one gets stuck on its first corner.
	let at = { q: pose.q, t: pose.t };
	for (let round = 0; round < 4; round++) {
		const { q, t } = climb(lower, at, random, { rounds: 500, move: 0.05, turn: 0.05, upright });
		at = { q, t };
	}
	return at;
}

/** Whether a thing can be drawn out through the open tailgate from this pose: `{ way, narrowest }`, the poses on the way out. */
export function wayOut(room, points, pose, random, { least = 0, upright = false } = {}) {
	const gate = curves().gate;
	const outside = (p) => {
		const m = matrix(p.q);
		for (let n = 0; n < points.length; n += 3) {
			const y = m[3] * points[n] + m[4] * points[n + 1] + m[5] * points[n + 2] + p.t[1];
			const z = m[6] * points[n] + m[7] * points[n + 1] + m[8] * points[n + 2] + p.t[2];
			if (z > gate(y) - 0.08) return false;
		}
		return true;
	};
	let at = { q: pose.q, t: pose.t };
	const way = [at];
	let narrowest = clearance(room, points, at);
	for (let step = 0; step < 160; step++) {
		if (outside(at)) return { way, narrowest };
		const back = { q: at.q, t: [at.t[0], at.t[1], at.t[2] - 0.03] };
		// Anything with enough air is as good, so it doesn't wander.
		const next = climb((p, enough) => Math.min(0.03, clearance(room, points, { q: p.q, t: [p.t[0], p.t[1], back.t[2]] }, enough)), back, random, { rounds: 90, move: 0.04, turn: 0.07, upright });
		if (next.score < least) return { way: null, narrowest: next.score };
		narrowest = Math.min(narrowest, next.score);
		at = { q: next.q, t: [next.t[0], next.t[1], back.t[2]] };
		way.push(at);
	}
	return { way: null, narrowest };
}

/** The distance from a point to a placed box, negative inside. */
export function toBox({ q, t }, half) {
	const m = matrix(q);
	return (px, py, pz) => {
		const d = [px - t[0], py - t[1], pz - t[2]];
		const [x, y, z] = [0, 1, 2].map((k) => Math.abs(m[k] * d[0] + m[3 + k] * d[1] + m[6 + k] * d[2]) - half[k]);
		return Math.hypot(Math.max(x, 0), Math.max(y, 0), Math.max(z, 0)) + Math.min(Math.max(x, y, z), 0);
	};
}

/**
 * Several boxes at once, along the car's axes: each as far forward and as low as it goes, in many orders. Gives the
 * poses in the order they were placed, or the longest list it managed. `things`: `[{ half, coarse, upright }]`.
 */
export function pack(room, things, random, { least = 0, tries = 8 } = {}) {
	let best = [];
	const bySize = things.map((_, k) => k).sort((a, b) => things[b].half.reduce((p, v) => p * v) - things[a].half.reduce((p, v) => p * v));
	for (let round = 0; round < tries && best.length < things.length; round++) {
		const order = round === 0 ? bySize : bySize.map((k, n) => [k, n + random() * things.length * 0.8]).sort((a, b) => a[1] - b[1]).map(([k]) => k);
		const done = [];
		let full = room;
		for (const k of order) {
			const thing = things[k];
			let found;
			let cost = Infinity;
			for (const q of thing.upright ? lays.slice(0, 2) : lays)
				for (let z = 0.4; z > sillZ; z -= 0.04)
					for (let x = -0.6; x <= 0.6; x += 0.04)
						for (let y = 0.72; y < 1.45; y += 0.04) {
							const price = y * 1.5 - z + Math.abs(x) * 0.1 * (round % 2 ? 1 : -1);
							if (price >= cost) break;
							if (clearance(full, thing.corners, { q, t: [x, y, z] }, least) < least || clearance(full, thing.coarse, { q, t: [x, y, z] }, least) < least) continue;
							[found, cost] = [{ q, t: [x, y, z] }, price];
							break;
						}
			if (!found) break;
			// The grid of tries leaves gaps, so it moves up to its neighbors.
			for (const [axis, by] of [[1, -0.01], [2, 0.01], [1, -0.005]])
				for (let n = 0; n < 8; n++) {
					const t = found.t.map((v, i) => (i === axis ? v + by : v));
					if (clearance(full, thing.coarse, { q: found.q, t }, least) < least) break;
					found = { q: found.q, t };
				}
			done.push({ k, ...found });
			const [before, there] = [full, toBox(found, thing.half)];
			full = (x, y, z) => Math.min(before(x, y, z), there(x, y, z));
		}
		if (done.length > best.length) best = done;
	}
	return best;
}
