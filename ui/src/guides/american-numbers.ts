/**
 * Numbers that only American documents give, and why they hold for this European car all the same: mostly the same part
 * number in both markets. Whatever isn't here has to say in its text that it's American. The tests check both ways.
 *
 * The key is the guide and the step, or the name of the part or tool. This car's part numbers come from a catalog for the
 * European ZVW40, the American ones from Toyota dealers' shops there.
 */
const transaxle =
	'The whole transaxle, 30900-47130, is the same part. Its oil and coolant plugs belong to it.';
const engine =
	'The same engine, and Denso’s SC20HR11 and SC16HR11 differ only in how hot they run.';
const cowl =
	'The cowl’s metal, 55701-47011, the wiper motor, 85110-47220, its rods, 85150-47170, and the right arm, 85211-47151, are on the American car from 2014 too.';

export const holdsHere: Record<string, string> = {
	'oil-change > plug-in': 'The drain plug, 90341-12012, is the same part.',
	'spark-plugs > Spark plug socket, thin and long, with a magnet or rubber inside': engine,
	'spark-plugs > plug-look': engine,
	'spark-plugs > plug-tight': engine,
	'spark-plugs > coil-on': 'The ignition coil, 90919-02258, is the same part.',
	'spark-plugs > tray-on': cowl,
	'spark-plugs > brace-on': cowl,
	'spark-plugs > motor-on': cowl,
	'spark-plugs > arms-on': cowl,
	'transaxle-level > Hex socket': transaxle,
	'transaxle-level > feel-level': transaxle,
	'transaxle-level > fill-plug-in': transaxle,
	'transaxle-change > Hex socket': transaxle,
	'transaxle-change > drain-plug-in': transaxle,
	'transaxle-change > settle': transaxle,
	'transaxle-change > fill-plug-in': transaxle,
	'inverter-coolant > Hex socket': transaxle,
	'inverter-coolant > plug-in': transaxle,
	'rear-brakes > off-and-wait': 'Not about a part’s size, and waiting longer does no harm.',
	'rear-brakes > pump-out': 'The step ends when the pedal stops going down, whatever the count.'
};
