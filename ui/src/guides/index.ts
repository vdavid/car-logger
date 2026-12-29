import acCleaning from './ac-cleaning';
import battery12v from './battery-12v';
import brakeCheck from './brake-check';
import brakeCleaning from './brake-cleaning';
import brakeFluidChange from './brake-fluid-change';
import brakeFluidLevel from './brake-fluid-level';
import bulbs from './bulbs';
import cabinFilter from './cabin-filter';
import coolantLevel from './coolant-level';
import dashboard from './dashboard';
import engineAirFilter from './engine-air-filter';
import engineCoolant from './engine-coolant';
import hybridBattery from './hybrid-battery';
import inspection from './inspection';
import inverterCoolant from './inverter-coolant';
import oilChange from './oil-change';
import oilLevel from './oil-level';
import rearBrakes from './rear-brakes';
import sparkPlugs from './spark-plugs';
import tirePressure from './tire-pressure';
import tireSwap from './tire-swap';
import tireWear from './tire-wear';
import transaxleChange from './transaxle-change';
import transaxleLevel from './transaxle-level';
import type { Guide } from './types';
import undercarriageWash from './undercarriage-wash';
import waxing from './waxing';
import wheelAlignment from './wheel-alignment';
import wiperBlades from './wiper-blades';

export const guides: Guide[] = [
	oilLevel,
	oilChange,
	coolantLevel,
	brakeFluidLevel,
	battery12v,
	hybridBattery,
	tirePressure,
	tireWear,
	tireSwap,
	brakeCheck,
	rearBrakes,
	brakeCleaning,
	bulbs,
	wiperBlades,
	cabinFilter,
	engineAirFilter,
	sparkPlugs,
	transaxleLevel,
	transaxleChange,
	engineCoolant,
	inverterCoolant,
	acCleaning,
	dashboard,
	waxing,
	undercarriageWash,
	wheelAlignment,
	brakeFluidChange,
	inspection
];

/** "150–300V  Battery check" and "150-300v battery check" are the same. */
const plain = (name: string) =>
	name
		.toLowerCase()
		.replace(/[‐-―−]/g, '-')
		.replace(/\s+/g, ' ')
		.trim();
const byItem = new Map(guides.flatMap((guide) => guide.items.map((item) => [plain(item), guide])));

/** For a maintenance item of the CRM, by its name. Without one, the page shows only the owner's own notes. */
export const guideFor = (item: string): Guide | undefined => byItem.get(plain(item));
export const guideById = (id: string) => guides.find((guide) => guide.id === id);
