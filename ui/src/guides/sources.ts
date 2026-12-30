/**
 * Where the numbers come from. Only facts are taken from these, never their sentences.
 *
 * The American Prius v has the same engine, transaxle, and body, but five seats, a nickel battery under the rear seat, and
 * other parts elsewhere: its front discs are smaller and thinner, and all pads and the rear calipers differ. So where the
 * European manual says something, that counts, and a number from there needs a reason in `american-numbers.ts`, or has to
 * say that it's American.
 *
 * Links go only to whoever made the document. The repair manuals have none: Toyota sells access to them, and the copies
 * around the web aren't Toyota's. Their title says the car, the year, and the section, which is enough to look them up.
 */
const repair = (section: string) => ({
	title: `Toyota repair manual, Prius v 2012: ${section}`,
	url: undefined
});

export const sources = {
	/** Of the facelift, from 2017: the seven-seater with the lithium battery. */
	'om-eu': {
		title: 'Toyota owner’s manual, Prius+ for Europe 2017 (OM47B79E)',
		url: 'https://s3.amazonaws.com/cd-content.cd-1.prod.tweddle.com/d8e4d251-5171-43d1-82de-2b81fb332fcb/pdf/en_gb/3868db0f_53f7_4af2_946d_4615f6c2ff84.pdf'
	},
	/** This car, a year younger. It has the sizes of the discs, and no limits. */
	'toyota-uk-2020': {
		title: 'Toyota UK: technical specifications of the Prius+, 2020',
		url: 'https://media.toyota.co.uk/wp-content/uploads/sites/5/2021/03/1599224534200312MPriustechspecWLTP.pdf'
	},
	/** It lists front discs of two sizes. This car has the 296 × 28 mm ones, the American one has 275 × 25. */
	brembo: {
		title: 'Brembo, a brake maker: parts for the Prius Plus',
		url: 'https://www.bremboparts.com/europe/en/catalogue/toyota-prius-plus-w4-1-8-hybrid-zvw40w-zvw41w/000010538-1'
	},
	/** Febi, Meyle, and four others give the same 25 mm for this Toyota number. */
	'valeo-front-disc': {
		title: 'Valeo, a parts maker: disc 197152, for Toyota’s front disc 43512-42050',
		url: undefined
	},
	'schedule-us': {
		title: 'Toyota warranty and maintenance guide, Prius v 2017 for the US',
		url: 'https://assets.sia.toyota.com/publications/en/omms-s/T-MMS-17PriusV/pdf/T-MMS-17PriusV.pdf'
	},
	'rm-lifting': repair('lifting'),
	'rm-oil': repair('oil and oil filter'),
	'rm-under-cover': repair('under cover'),
	/** The same engine a few years later, and the only one of these with both kinds of filter. */
	'rm-oil-2019': {
		title: 'Toyota repair manual, Prius 2019 (2ZR-FXE): oil and oil filter',
		url: undefined
	},
	'rm-plugs-out': repair('spark plug removal'),
	'rm-plugs-in': repair('spark plug installation'),
	'rm-plugs-spec': repair('spark plug gap'),
	'rm-wipers-out': repair('wiper motor removal'),
	'rm-wipers-in': repair('wiper motor installation'),
	'rm-blades': repair('front wiper blades'),
	'rm-cowl-out': repair('cowl and brake control, removal'),
	'rm-cowl-in': repair('cowl, installation'),
	'rm-transaxle-change': repair('transaxle fluid replacement'),
	'rm-transaxle-level': repair('transaxle fluid level'),
	'rm-engine-coolant': repair('engine coolant'),
	'rm-inverter-coolant': repair('inverter coolant'),
	'rm-maintenance-mode': repair('inspection modes'),
	'rm-air-filter': repair('engine removal, which has the air filter box'),
	'rm-battery': repair('12 V battery'),
	/** Of a Prius v that has the European one's display. It explains the hidden menu, and has no voltages. */
	'rm-display': {
		title: 'Toyota repair manual, Prius v 2015: navigation system, operation check',
		url: undefined
	},
	/** Not Toyota's, and about an older Prius. Whatever cites it says so in its text: a test checks. */
	'owners-12v': {
		title:
			'Prius owners’ sites: the 12 V check on the display, with numbers for the 2004–2009 Prius',
		url: undefined
	},
	/** How much the cold matters. Another make than the car's battery, of a similar kind. */
	'agm-manual': {
		title: 'EnerSys, a battery maker: technical manual for Odyssey AGM batteries, 2021',
		url: undefined
	},
	'rm-front-brake-check': repair('front brake inspection'),
	'rm-rear-brake-check': repair('rear brake inspection'),
	'rm-rear-brake-out': repair('rear brake removal'),
	'rm-rear-brake-in': repair('rear brake installation'),
	'rm-parking-brake': repair('parking brake'),
	'rm-brake-bleeding': repair('brake bleeding'),
	'se-tires': {
		title: 'Transportstyrelsen: tires',
		url: 'https://www.transportstyrelsen.se/sv/vagtrafik/fordon/fordonsregler/dack/'
	},
	'se-winter-tires': {
		title: 'Transportstyrelsen: winter tires',
		url: 'https://www.transportstyrelsen.se/sv/vagtrafik/fordon/fordonsregler/dack/vinterdack/'
	},
	/** Both read in photos of this very car. */
	'label-tires': { title: 'This car’s tire label, in the driver’s door frame', url: undefined },
	'label-ac': { title: 'This car’s A/C label, under the hood', url: undefined },
	/** By its chassis number, so it's about this car and not about the model. */
	'parts-catalog': { title: 'Toyota’s parts catalog, for this very car', url: undefined },
	/** What fits, found out on the car itself. Good enough for a socket's size, never for a torque, an amount, or a limit. */
	'this-car': { title: 'Tried on this car', url: undefined }
} as const satisfies Record<string, { title: string; url: string | undefined }>;

export type SourceId = keyof typeof sources;
