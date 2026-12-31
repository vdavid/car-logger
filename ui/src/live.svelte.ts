import type { Attention, CarState, Crm, SignalInfo, TripSummary } from './bridge';
import { beltWarning } from './logic/belts';
import { nextMeter, noMeter, seasonScale, tankOf, type Meter } from './logic/consumption';
import { crmCar } from './logic/crm';
import { findings, readHealth, type Health } from './logic/health';
import type { History } from './logic/history';
import type { Progress } from './logic/progress';
import { modesOf } from './logic/driveMode';
import { nextDrivetrain, noMemory, type Drivetrain, type Memory } from './logic/drivetrain';
import { describe, inputsOf, nextEnergy, noEnergy, type Energy } from './logic/energy';
import { livingCar } from './logic/living';
import { nextMode, parked, type Mode } from './logic/mode';
import { choose, firstScreen, navigate, type Navigation, type ScreenName } from './logic/navigate';
import { packVolts } from './logic/power';
import { clock, lastKnown, liveNum, read, recentNum } from './logic/reading';
import { closeView, nextView, roadOf, type DriveView } from './logic/road';
import { isFlowing, screenFor, statusOf } from './logic/screen';
import { tripsOf } from './logic/trips';
import { nextSigns, noSigns, type Signs } from './logic/signs';
import { momentOf, remember, type Moment } from './logic/trace';
import { telltalesOf } from './logic/telltales';
import { troublesOf } from './logic/troubles';

/** Everything the screens show, from the last state the phone sent. Decisions live in `logic/`. */
export class Live {
	car = $state.raw<CarState | null>(null);
	/** Null until the phone has sent them. */
	summaries = $state.raw<TripSummary[] | null>(null);
	/** Null unless the owner connected a CRM. */
	crm = $state.raw<Crm | null>(null);
	/** What deserves a dot. The phone decides. */
	attention = $state.raw<Attention>({ dots: [], snoozed: {} });
	/** How far the maintenance guides are, by the item's id. This is the truth, and the phone keeps a copy. */
	progress = $state.raw<Record<string, Progress>>({});
	/** What it says about the car. An old copy, never a live value. */
	records = $derived(crmCar(this.crm?.car));
	/** What each signal is. Null until the phone has sent it, and without it there's no All readings. */
	info = $state.raw<Record<string, SignalInfo> | null>(null);
	/** The batteries and the fault codes, drive by drive. Null until one of their pages was open and the phone answered. */
	history = $state.raw<History | null>(null);
	/** What the drives say about the car's health. Null until Service was open and the phone answered. */
	health = $state.raw<Health | null>(null);
	now = $state(0);
	mode = $state.raw<Mode>(parked);
	nav = $state.raw<Navigation>(firstScreen);
	energy = $state.raw<Energy>(noEnergy);
	/** What engine, generator, and motor do, and the last readings that it stands on. */
	drivetrain = $state.raw<Drivetrain>({ state: 'waiting', kw: {}, missing: ['speed', 'engine'] });
	#readings: Memory = noMemory;
	view = $state.raw<DriveView>(closeView);
	signs = $state.raw<Signs>(noSigns);
	/** What the engine burned in the last half minute. */
	meter = $state.raw<Meter>(noMeter);
	/** The last half minute of the battery's power. Kept here, so it's there when Drive opens. */
	trace = $state.raw<Moment[]>([]);
	#receivedAt = 0;

	get = (key: string) => read(this.car, key, this.now);
	/** The same, but an old value stays, however old. */
	last = (key: string) => lastKnown(this.car, key, this.now);
	has = (key: string) => this.get(key).kind !== 'missing';

	driving = $derived(this.mode.driving);
	phase = $derived(this.car?.link.phase);
	words = $derived.by(() => {
		const screen = screenFor(this.phase, this.driving, this.car?.settings.adapterName);
		return { ...screen, status: statusOf(this.car, this.now, screen) };
	});
	/** Values arrive right now. */
	flowing = $derived(isFlowing(this.car, this.now));
	troubles = $derived(troublesOf(this.car, this.now));
	/** What the 3D car shows of itself. */
	life = $derived(livingCar(this.car, this.now, this.driving));
	road = $derived(roadOf(this.car, this.now));
	/** What Service's Health page says, the worst first. */
	findings = $derived(
		findings(this.health ?? readHealth({}), this.history, {
			codes: this.last('fault_codes'),
			pending: this.last('fault_codes_pending'),
			lamp: this.last('mil'),
			volts: this.last('system_12v'),
			now: this.now
		})
	);
	belts = $derived(beltWarning(this.life.seats));
	/** ECO, PWR, and EV, while they're on. */
	modes = $derived(modesOf(this.car, this.now));
	telltales = $derived(telltalesOf(this.car, this.now));
	/** The current, for as long as it says something about now. */
	amps = $derived(recentNum(this.get('hv_current_a')));
	power = $derived(
		describe(
			this.energy,
			this.amps,
			packVolts(this.get('hv_block_min_v'), this.get('hv_block_max_v'), this.get('hv_block_count')),
			{
				speed: recentNum(this.get('speed_kmh')),
				rpm: recentNum(this.get('rpm')),
				current: this.get('hv_current_a')
			}
		)
	);
	trips = $derived.by(() => {
		const odometer = this.get('odometer_km');
		const km = odometer.kind === 'missing' ? undefined : odometer.num;
		return tripsOf(this.summaries ?? [], this.car?.trip, km);
	});

	/** The one that's running. */
	trip = $derived(this.trips.find(({ running }) => running));
	tank = $derived(tankOf(this.car?.fuel));
	/** Until the pump has checked the count, every number from it says that it's an estimate. */
	estimated = $derived(!this.car?.fuel?.checked);
	/** What a tank usually takes at this time of the year, from the fuel log. */
	season = $derived(this.records && seasonScale(this.records.fuelings, this.now));
	/** At a red light: standing long enough to look, and to not come and go in a queue. */
	resting = $derived(
		this.driving && liveNum(this.get('speed_kmh')) === 0 && this.now - this.mode.at >= 3000
	);
	/** When the battery's current was measured. */
	measuredAt = $derived(this.car?.signals.hv_current_a?.ts);
	/** The phone's clock right now, between two ticks too. */
	clock = () => (this.car ? clock(this.car, this.#receivedAt, Date.now()) : 0);

	receive(car: CarState) {
		this.car = car;
		this.#receivedAt = Date.now();
		this.tick();
	}

	/** Every second too: values age even when the app sends nothing. */
	tick() {
		if (!this.car) return;
		this.now = this.clock();
		const mode = nextMode(this.mode, this.car, this.now);
		this.nav = navigate(this.nav, this.mode, mode, this.now);
		this.mode = mode;
		this.view = nextView(this.view, this.car, this.now, mode.driving);
		this.signs = nextSigns(this.signs, this.car, this.now);
		this.meter = nextMeter(
			this.meter,
			this.car.trip?.id,
			this.car.fuel?.trip,
			liveNum(this.get('rpm'))
		);
		this.energy = nextEnergy(this.energy, inputsOf(this.car, this.now));
		const { memory, drivetrain } = nextDrivetrain(this.#readings, this.car, this.now);
		this.#readings = memory;
		this.drivetrain = drivetrain;
		this.trace = remember(this.trace, momentOf(this.energy, this.power, this.measuredAt), this.now);
	}

	/** Undefined starts over. */
	keep(id: string, progress: Progress | undefined) {
		const { [id]: _, ...rest } = this.progress;
		this.progress = progress ? { ...rest, [id]: progress } : rest;
		window.CarNative?.saveProgress(id, progress ? JSON.stringify(progress) : '');
	}

	choose(screen: ScreenName) {
		this.nav = choose(screen, this.now);
	}
}
