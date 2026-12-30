import { describe, expect, it } from 'vitest';
import spec from '../../../docs/specs/guides-3d-parts.md?raw';
import { holdsHere } from './american-numbers';
import { guideById, guideFor, guides } from './index';
import { partNames } from './parts';
import { sources } from './sources';
import { isRound, type Cite, type Guide, type Step, type View } from './types';

/** All steps, with those in a round once. */
const stepsOf = (guide: Guide): Step[] =>
	guide.sections.flatMap(({ steps }) => steps.flatMap((it) => (isRound(it) ? it.steps : [it])));
const viewsOf = (guide: Guide): View[] => stepsOf(guide).flatMap(({ view }) => view ?? []);
const partsOf = ({ near, highlight, show, ghost, off, move }: View) => [
	...(near ? [near] : []),
	...(highlight ?? []),
	...(show ?? []),
	...(ghost ?? []),
	...(off ?? []),
	...(move ? [move.part] : [])
];

/** Every text with what it cites. A warning on a step cites for itself. */
interface Claim {
	where: string;
	text: string;
	source: readonly Cite[];
}
function claimsOf(guide: Guide): Claim[] {
	const claim = (where: string, source: readonly Cite[] | undefined, ...texts: unknown[]) => ({
		where: `${guide.id} > ${where}`,
		text: texts.filter((text) => typeof text === 'string').join(' '),
		source: source ?? []
	});
	const things = [...guide.parts, ...guide.tools, ...Object.values(guide.lists ?? {}).flat()];
	return [
		claim('what', undefined, guide.what),
		...(guide.lookUp ?? []).map((text) => claim('look up', undefined, text)),
		...(guide.every ? [claim('every', guide.every.source, guide.every.text)] : []),
		...guide.warnings.map(({ text, source }) => claim(`warning: ${text}`, source, text)),
		...things.map(({ name, spec, source }) => claim(name, source, name, spec)),
		...stepsOf(guide).flatMap((step) => [
			claim(
				step.id,
				step.source,
				step.do,
				step.detail,
				step.expect?.good,
				step.expect?.otherwise,
				step.torque && `${step.torque.nm} Nm ${step.torque.what}`
			),
			...(step.warn ? [claim(`${step.id}, warning`, step.warn.source, step.warn.text)] : [])
		])
	];
}
const idOf = (cite: Cite) => cite.split('#')[0] as keyof typeof sources;

/** A number with a unit, or with something else that makes it a claim. */
const measured =
	/\d\s?(?:Nm|l|mm|cm|bar|V|W|A|°C|km|miles|seconds|s|minutes|hours|months?|years?|clicks|times)\b/;
/** A tool for a job, not a fact about the car. */
const toolRange = /^(Torque wrench|Tray)/;
/** The American Prius v and its schedule, and the American Prius of 2019: like this car, but not in every part. */
const american = /^(?:rm-|schedule-us$)/;
/** Numbers that nothing but American documents back up, and that don't say so. */
const silentlyAmerican = (guide: Guide) =>
	claimsOf(guide).filter(
		({ where, text, source }) =>
			(measured.test(text) || /\d notches/.test(text)) &&
			source.length > 0 &&
			source.every((cite) => american.test(idOf(cite))) &&
			!toolRange.test(where.split(' > ')[1]) &&
			!/\bAmerican?\b/.test(text)
	);

describe('the guides', () => {
	it('have unique ids and names', () => {
		const ids = guides.map(({ id }) => id);
		const items = guides.flatMap((guide) => guide.items.map((item) => item.toLowerCase()));
		expect(ids).toEqual([...new Set(ids)]);
		expect(items).toEqual([...new Set(items)]);
	});

	it('are found by the CRM’s name, whatever the case, spaces, and dashes', () => {
		expect(guideFor('oil change')?.id).toBe('oil-change');
		expect(guideFor(' Oil  Change ')?.id).toBe('oil-change');
		expect(guideFor('150-300v battery check')?.id).toBe('hybrid-battery');
		expect(guideFor('150–300V battery check')?.id).toBe('hybrid-battery');
		expect(guideFor('switch to winter tires')?.id).toBe('tire-swap');
		expect(guideFor('vehicle tax')).toBeUndefined();
	});

	it('point only at parts that the 3D car’s list describes, each once', () => {
		expect(partNames).toEqual([...new Set(partNames)]);
		const listed = [...spec.matchAll(/^- \*\*`([a-z0-9-]+)`\*\*/gm)].map(([, name]) => name);
		expect([...listed].sort()).toEqual([...partNames].sort());
	});

	it('use every part on that list', () => {
		const used = new Set(guides.flatMap(viewsOf).flatMap(partsOf));
		expect(partNames.filter((name) => !used.has(name))).toEqual([]);
	});

	describe.each(guides.map((guide) => [guide.id, guide] as const))('%s', (_, guide) => {
		it('has unique step ids, and names for every turn of a round', () => {
			const all = guide.sections.flatMap(({ steps }) => steps);
			const top = all.map(({ id }) => id);
			expect(top).toEqual([...new Set(top)]);
			for (const round of all.filter(isRound)) {
				const inside = round.steps.map(({ id }) => id);
				const each = round.each.map(({ id }) => id);
				expect(inside).toEqual([...new Set(inside)]);
				expect(each).toEqual([...new Set(each)]);
			}
		});

		it('has steps, a time, and a level, or a shop’s lists', () => {
			if (guide.kind === 'shop') {
				expect(guide.sections).toEqual([]);
				expect(Object.values(guide.lists ?? {}).flat().length).toBeGreaterThan(0);
			} else {
				expect(stepsOf(guide).length).toBeGreaterThan(2);
				expect(guide.minutes).toBeDefined();
				expect(guide.level).toBeDefined();
			}
		});

		it('has a source for every number', () => {
			const bare = claimsOf(guide).filter(
				({ where, text, source }) =>
					measured.test(text) && !source.length && !toolRange.test(where.split(' > ')[1])
			);
			expect(bare.map(({ where, text }) => `${where}: ${text}`)).toEqual([]);
		});

		it('takes torques, amounts, and limits only from documents', () => {
			const weak = claimsOf(guide).filter(
				({ text, source }) =>
					/\d\s?(?:Nm|l|bar|V|A|°C|km)\b/.test(text) &&
					source.length > 0 &&
					source.every((cite) => idOf(cite) === 'this-car')
			);
			expect(weak.map(({ where }) => where)).toEqual([]);
		});

		it('says so where a number is only known from the American car, unless the part is the same', () => {
			const unsaid = silentlyAmerican(guide).filter(({ where }) => !(where in holdsHere));
			expect(unsaid.map(({ where, text }) => `${where}: ${text}`)).toEqual([]);
		});

		it('says it in the text where a voltage comes from owners’ sites', () => {
			for (const { expect: seen, source } of stepsOf(guide))
				if (source?.includes('owners-12v') && /\d V/.test(seen?.good ?? ''))
					expect(seen!.good).toMatch(/owners’ sites/);
		});

		it('cites only sources that exist', () => {
			for (const { source } of claimsOf(guide))
				for (const cite of source) {
					expect(sources).toHaveProperty([idOf(cite)]);
					// The manual has 568 pages.
					if (cite.includes('#')) expect(Number(cite.split('#')[1])).toBeLessThanOrEqual(568);
				}
		});

		it('leads only to guides that exist', () => {
			for (const { guide: next } of stepsOf(guide)) if (next) expect(guideById(next)).toBeDefined();
		});

		it('doesn’t point at a part it has taken off, unless that one moves', () => {
			for (const { off, highlight, move } of viewsOf(guide))
				expect((highlight ?? []).filter((it) => off?.includes(it) && it !== move?.part)).toEqual(
					[]
				);
		});

		it('says it short, in the app’s voice', () => {
			for (const step of stepsOf(guide)) {
				expect(step.do.length, step.do).toBeLessThanOrEqual(170);
				expect(step.do.split(/[.?!:](?:\s|$)/).filter(Boolean).length, step.do).toBeLessThanOrEqual(
					3
				);
			}
			for (const { text } of claimsOf(guide)) {
				expect(text).not.toMatch(/\bI\b|—|'/);
				expect(text).not.toMatch(/\b(?:just|simply|easy)\b/i);
			}
		});

		it('warns about high voltage and the engine wherever the hood is open', () => {
			const underHood = viewsOf(guide).some(
				({ camera, highlight }) => camera === 'bay' && highlight?.length
			);
			const texts = claimsOf(guide).map(({ text }) => text);
			// The brakes' only look in there is at one plug, with the battery about to come off.
			if (!underHood || guide.id === 'rear-brakes') return;
			expect(texts.some((text) => /orange cables/i.test(text))).toBe(true);
			expect(texts.some((text) => /READY/.test(text))).toBe(true);
		});

		it('warns about the jack wherever the car is lifted', () => {
			if (
				!viewsOf(guide).some(({ highlight }) =>
					highlight?.some((it) => it.startsWith('jack-point'))
				)
			)
				return;
			expect(guide.warnings.some(({ text }) => /only a jack/.test(text))).toBe(true);
		});
	});

	it('say “outdoors” wherever the car runs', () => {
		const runs =
			/engine run|engine has run|to READY|fan on high|while the car is on|turn the car on/i;
		for (const guide of guides)
			for (const { id, do: action, warn } of stepsOf(guide))
				if (runs.test(action))
					expect(
						[warn?.text ?? '', ...guide.warnings.map(({ text }) => text)].join(' '),
						`${guide.id} > ${id}`
					).toMatch(/exhaust gas/);
	});

	it('undo what they did: clamps, stands, chocks, and the hood', () => {
		for (const guide of guides) {
			const all = stepsOf(guide);
			const last = (what: RegExp) => all.findLastIndex(({ do: action }) => what.test(action));
			const back = (done: RegExp, undone: RegExp) => {
				if (last(done) >= 0)
					expect(last(undone), `${guide.id}: ${done}`).toBeGreaterThan(last(done));
			};
			back(
				/clamp (?:off|on) the (?:battery’s )?minus pole, lift|Take the clamp off/,
				/(?:clamp|it) back on/
			);
			back(/Put a stand under/, /stands out/);
			back(/stands out/, /Lower the/);
			back(/Chock both/, /ake the chocks away/);
			back(/prop it up/, /close the hood/);
		}
	});

	it('keep no reason for an American number that’s gone', () => {
		const used = guides.flatMap(silentlyAmerican).map(({ where }) => where);
		expect(Object.keys(holdsHere).filter((where) => !used.includes(where))).toEqual([]);
	});

	// The American car's front disc is 25 mm thick, and worn out at 22. This car's is worn out before it gets that thin.
	it('call this car’s discs worn out in time, and let the stamp on the disc decide', () => {
		const discs = stepsOf(guideById('brake-check')!).filter(({ id }) => id === 'disc');
		expect(discs.map(({ expect: seen }) => seen!.good)).toEqual([
			expect.stringMatching(/at least 25 mm/),
			expect.stringMatching(/at least 10\.5 mm/)
		]);
		expect(discs[0].detail).toMatch(/new one has 28 mm/);
		for (const { detail } of [
			...discs,
			stepsOf(guideById('rear-brakes')!).find(({ id }) => id === 'judge')!
		])
			expect(detail).toMatch(/MIN TH/);
	});

	it('link only to whoever made the document', () => {
		// Tweddle publishes Toyota's manuals for it.
		const makers =
			/^https:\/\/(?:s3\.amazonaws\.com\/cd-content\.cd-1\.prod\.tweddle\.com|assets\.sia\.toyota\.com|media\.toyota\.co\.uk|www\.bremboparts\.com|www\.transportstyrelsen\.se)\//;
		for (const { url } of Object.values(sources)) if (url) expect(url).toMatch(makers);
	});

	it('hold nothing personal: no plate, no shop, no date', () => {
		const all = JSON.stringify(guides) + JSON.stringify(sources);
		expect(all).not.toMatch(/\b[A-Z]{3} ?\d{2}[A-Z0-9]\b(?!["U])/);
		expect(all).not.toMatch(/reko=|\b20\d\d-\d\d-\d\d\b|\bkr\b|SEK/);
	});
});
