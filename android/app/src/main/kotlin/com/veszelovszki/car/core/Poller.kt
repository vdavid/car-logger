package com.veszelovszki.car.core

import com.veszelovszki.car.elm.CommandRefused
import com.veszelovszki.car.elm.ElmReply
import com.veszelovszki.car.elm.ElmSession
import java.io.IOException

/** What the poller hears, on its own thread. `ts` is wall clock. */
interface PollerEvents {
    fun live(isLive: Boolean)

    /**
     * The car isn't answering, and what the adapter's voltage says about it: on, off, or null for not sure yet. Comes after each unanswered
     * question while the car isn't live, so soon after every `live(false)`.
     */
    fun silent(isCarOn: Boolean?) {}
    fun answered(ts: Long)

    /** The adapter's own voltmeter. It may be off by more than a volt. [isFirst] is the one before the first question of a session. */
    fun adapterVolts(ts: Long, volts: Double, isFirst: Boolean) {}
    fun readings(ts: Long, tier: Tier, readings: List<Reading>)

    /** The same from the adapter itself, while the car is on. It's no sign of life from the car. */
    fun measured(ts: Long, tier: Tier, readings: List<Reading>) {}
    fun log(line: String)

    /** Whether the car's air flow, which it's known to answer, may be asked for now. First thing in a session, and with each change. */
    fun airFlow(isAsked: Boolean) {}
}

/**
 * Asks the car for everything in the catalog over one adapter session. The adapter answers about three questions a second, so somebody has to wait, and
 * the order says who:
 *
 * 1. Speed goes first whenever it's due: its answers say that the adapter is fine.
 * 2. [steady]: what the open screen shows ([showing]), each as fresh as the page wants it, and the fast and quick ones, which the trips live on.
 * 3. The rest of what's known to work. It may go ahead of 2 for a share of the time ([background]), so a busy screen never dries it up.
 * 4. Candidates, however many there are, get a small share of the time ([spare]), and only right after a good speed answer. The car's [selfTests] go out in it too.
 *
 * Whatever isn't in 2 goes out only if everything in there can still be asked in time after it: [room]. Questions to ECUs that take more setup than a header
 * go out together: [batch].
 *
 * David's first adapter went deaf now and then: it said `NO DATA` to everything, and printed the answers later, all at once. So a late answer still counts,
 * for the time of its question. After two misses in a row [Tuner] says what may wake it up, and also how to talk to it.
 */
class Poller(
    private val session: ElmSession,
    private val catalog: Catalog,
    private val clock: Clock,
    private val events: PollerEvents,
    private val capture: Capture? = null,
    private val candidates: Candidates = Candidates(),
    private val tuner: Tuner = Tuner(),
    /** While it's on, only what it says gets asked: [discovers]. */
    private val discovery: Discovery? = null,
    private val listenMs: Long = 300,
    private val splits: Splits = Splits(catalog),
    /** By default, one that's known to be fine. */
    private val voltage: AdapterVoltage = AdapterVoltage("fine"),
    /** What the open screen shows, by signal, and how old each may get, in ms. Empty while nobody looks. A change is a new map. From any thread. */
    private val showing: () -> Map<String, Long> = { emptyMap() },
) {
    enum class End { ADAPTER_GONE, CAR_ASLEEP, NO_DATA, STOPPED }

    /** [costMs] is what asking takes, setup included. It rises at once and falls slowly, so one quick answer doesn't make it look short. */
    private class Schedule(var costMs: Long) {
        var lastRun: Long? = null
        var failures = 0

        /** What it takes on average. */
        var usualMs = costMs.toDouble()

        /**
         * When the last answer came, also one that may be an earlier question's. If those left no [room], only rpm and speed would go out by turns, and each answer could be the last
         * question's just as well, for good: it takes another question to settle that.
         */
        var heardAt: Long? = null

        /** Questions in a row that brought no value, whatever the reason: refused, silent, or nonsense. */
        var fruitless = 0

        /** The adapter loses one or two now and then. This many are no luck, so nothing waits for this request any more. */
        val isFailing get() = seemsUnsupported || fruitless >= FRUITLESS

        /** The car knows this request, so a `NO DATA` is the adapter's fault. */
        var hasAnswered = false

        /** When the question to the last reading went out, by the wall clock. */
        var readAt = 0L

        /** One failure can be a hiccup. Two in a row mean the car doesn't know the request. */
        val seemsUnsupported get() = failures >= 2
    }

    /** A missed question. With [silence], a candidate's: how the adapter put it. */
    private class Suspect(val request: Request, val silence: String?)

    /** A question whose answer may still come. */
    private class Waiting(val request: Request, val ask: Ask.Query, val ts: Long)

    /** A share of the time. It fills up with the clock, up to [most] ms, and asking empties it, also below zero. */
    private class Share(private val most: Long) {
        private var left = most.toDouble()
        private var at: Long? = null
        val isOpen get() = left > 0

        /** Nobody took any of it for long. */
        val isFull get() = left >= most

        fun fill(now: Long, share: Double) {
            left = (left + (now - (at ?: now)) * share).coerceAtMost(most.toDouble())
            at = now
        }

        fun spend(ms: Long) {
            left -= ms
        }
    }

    /**
     * The car's own tests that it's known to have. A result changes about once a drive, so they aren't [everyday] ones: they go out in the candidates' time, once the engine is
     * warm, and never make anything on the screen wait.
     */
    private val selfTests = catalog.requests.filterTo(HashSet()) { it.isSelfTest && !it.isCandidate }

    /** Those whose last answer said that the test hasn't run since the car was switched on. */
    private val unrun = HashSet<Request>()
    private var coolant: Double? = null

    private val everyday = (catalog.requests + FaultCodes.requests).filter { !it.isSpeed && !it.isCandidate && it !in selfTests }
    private val untried = catalog.requests.filter { it.isCandidate }

    private val fast = everyday.filter { it.tier == Tier.fast }

    /** [showing], as requests. */
    private var shownKeys = emptyMap<String, Long>()
    private var shown = emptyMap<Request, Long>()
    private val background = Share(BACKGROUND_MOST_MS)
    private val spare = Share(SPARE_MOST_MS)

    /** The candidates' turns, which go by threes. */
    private var spareTurns = 0

    /** Whose header the adapter may still have. */
    private var lastEcu = ""

    /** What a listen takes. */
    private var listenCostMs = FIRST_LISTEN_MS

    /**
     * What [FuelMeter] counts with. While the engine runs, it takes its turns with the everyday medium ones. The engine load, which says nearly
     * the same, makes room for it: it's asked a quarter as often then.
     */
    private val airFlow = untried.find { request -> request.signals.any { it.key == "maf_g_s" } }
    private val engineLoad = everyday.find { request -> request.signals.any { it.key == "engine_load_pct" } }
    private var rpm = 0.0
    private var toldAirFlow: Boolean? = null

    /** Worth another look when the car stops, since it may be off soon. Candidates are too many for that. */
    private val lastLook = everyday.filter { it.tier == Tier.once && it !in FaultCodes.requests && !it.onlyStandingStill && !it.isOnlyWatched }
    private val schedules = (catalog.requests + FaultCodes.requests)
        .associateWith { Schedule(if ((it.ask as? Ask.Query)?.subAddress != null) FIRST_COST_BEHIND_750_MS else FIRST_COST_MS) }

    /** Whether the car answers. Until it does, only the speed gets asked, and rarely: the adapter outlives the ignition. */
    private var live = false

    /** Or since when it's off, if it was on and silent before. */
    private var silentSince = clock.mono()

    /** What the adapter's voltage says while the car is silent. Null while that isn't sure. */
    private var isCarOn: Boolean? = null

    /** When the voltmeter was read last while the car answered. */
    private var voltsAt: Long? = null
    private var hasToldSource = false
    private var isVoltsTurn = false

    /** The next question has to show that the adapter still hears the car. */
    private var voltsUnproven = false

    /** How often in a row it didn't. */
    private var deafAfterVolts = 0

    /** The last voltage was one that only a running car has. */
    private var wasCharging = false
    private var voltageAt = 0L
    private var liveSince = 0L
    private var lastHeard = 0L
    private var misses = 0

    /** Their misses count as failures if the car speaks up soon. In a longer silence they say nothing about the request. */
    private val suspects = mutableListOf<Suspect>()
    private var refusedSetups = 0
    private var moved = false

    /** Since when every speed was 0. Null while driving, and while nobody knows. */
    @Volatile private var stillSince: Long? = null

    /** The last speed, if it was a 0 that came in time and can't be the answer to an earlier question. [askedAt] is when it was asked for. */
    private class Zero(val askedAt: Long, val movingReplies: Int)
    @Volatile private var zero: Zero? = null
    private var faultCodes = FaultCodes()

    /** For [discovery], by the wall clock: when the question of a batch went out whose answer is being read. */
    private var wentOutAt: Long? = null

    /** By key, so a signal that never makes sense doesn't flood the log. */
    private val lastDrops = mutableMapOf<String, String>()

    private var seenManualSetups = 0
    private var handsOffAt = 0L

    @Volatile private var speedMisses = 0

    /** When the last speed arrived, late ones too, or when the first one was asked for. */
    private var lastSpeedAt = clock.mono()

    /** By [ElmReply.question]. */
    private val waiting = object : LinkedHashMap<Long, Waiting>() {
        override fun removeEldestEntry(eldest: Map.Entry<Long, Waiting>) = size > MAX_WAITING
    }

    /** Known questions in a row without an answer in time. */
    private var deaf = 0
    private var lastSearch = clock.mono()

    /** In this silence. */
    private var searches = 0

    /** When the last known question stayed without an answer in time, or when nobody knew yet. */
    private var lostAt = clock.mono()

    /** Since the last speed. */
    private var neededCure = false

    /** Since the last answer in time to anything. */
    private var missedKnown = false

    /** The speed hasn't answered since the last listen, so the adapter may still be filtering. */
    private var listenUnproven = false
    private var deafAfterListen = 0

    /** When the last listen of this session was over. */
    private var listenedAt: Long? = null

    /** The candidates asked since then. */
    private var unproven = emptyList<Request>()
    private var resetDue = false

    /** Nothing answered after the adapter measured the voltage, and only a reset shows whether that's why: [AdapterVoltage]. */
    private var voltageResetDue = false

    /** Reset because of a listen or a candidate. If the speed is back now, that was the reason. */
    private var blamesListen = false
    private var blamed = emptyList<Request>()

    /** Those that were to blame once. */
    private val suspected = HashSet<Request>()

    /** On once the speed went missing after several candidates: with one between two speeds, it'll show which did it. */
    private var oneByOne = false

    /** How much longer a batch takes than [guess] says. Rises at once and falls slowly. */
    private var batchPace = LEAST_PACE

    init {
        // The debug server asks from its own thread, and by the same rule.
        session.isParked = { isParked(clock.mono()) }
    }

    /** Returns once the adapter is gone, [stop] says so, or the car was silent for long and nobody's [watching]. A car that's on gets longer. */
    fun run(stop: () -> Boolean, watching: () -> Boolean): End {
        events.live(false)
        try {
            session.use(tuner.talk)
            // Nobody asked the car yet, so this can't make a known answer late. If the car sleeps, it's the battery at rest, and if not, its own
            // reading follows, which says how far off the adapter is. Talking like version 0.2 is for an adapter that takes nothing extra.
            if (!session.talk.isBare) measure(isFirst = true)
            while (true) {
                if (session.isClosed) return gone()
                tellAirFlow()
                if (stop()) {
                    finish()
                    return End.STOPPED
                }
                val silentFor = clock.mono() - silentSince
                if (!live && !watching()) {
                    if (isCarOn != true && silentFor >= ASLEEP_AFTER_MS) return End.CAR_ASLEEP
                    if (silentFor >= GIVE_UP_AFTER_MS) return End.NO_DATA
                }
                if (voltageResetDue) {
                    voltageResetDue = false
                    reset()
                    // The very next question decides.
                    schedules.getValue(catalog.speed).lastRun = null
                }
                if (resetDue) {
                    resetDue = false
                    events.log("No speed since the last listen or candidate, resetting the adapter")
                    reset()
                }
                if (discovery != null && discovers(discovery)) continue
                if (capture != null && mayListen(capture)) {
                    listenUnproven = true
                    val start = clock.mono()
                    try { capture.listen(session) } finally {
                        listenedAt = clock.mono()
                        listenCostMs = learned(listenCostMs, clock.mono() - start)
                    }
                    continue
                }
                val next = next()
                if (next == null) if (isVoltsTurn) measureLive() else idle() else {
                    ask(batch(next))
                    if (!live && !voltageResetDue) askVoltage()
                }
            }
        } catch (e: IOException) {
            events.log("Lost the adapter: ${e.message}")
            session.close()
            return gone()
        }
    }

    /** One turn of [Discovery]. False if it's off, or if the car may be moving, and then everything goes on as usual. */
    private fun discovers(discovery: Discovery): Boolean {
        if (!discovery.isOn) return false
        if (!live) discovery.lost()
        if (!live || !isUntouched) return false
        val now = clock.mono()
        val stands = stillSince.let { it != null && now - it >= Discovery.STANDS_MS } && now - lastSpeedAt <= Discovery.SURE_MS
        discovery.stands(stands)
        if (!stands) return false
        val requests = if (now - (schedules.getValue(catalog.speed).lastRun ?: 0) >= Discovery.SPEED_MS) listOf(catalog.speed) else discovery.next(isParked(now)).filter(::mayGoOut)
        if (requests.isEmpty()) clock.sleep(IDLE_MS) else ask(requests)
        return true
    }

    private fun reset() {
        session.initialize()
        voltage.wasReset()
    }

    private fun gone(): End {
        val at = listenedAt
        if (at != null) capture?.disconnected(isNear = listenUnproven || clock.mono() - at <= NEAR_LISTEN_MS)
        return End.ADAPTER_GONE
    }

    /**
     * A car that's off and one whose data doesn't come through both look silent. The voltage tells them apart: only a running car charges
     * its 12 V battery. Once that's clear, it asks rarely: David's adapter mostly went deaf after `ATI`, and this may be no better.
     */
    private fun askVoltage() {
        // Someone works on the adapter by hand, so it gets only the speed, and a filter of theirs may be all that's silent.
        if (session.manualSetups > 0 || !voltage.mayAsk) return events.silent(null)
        if (isCarOn != null && clock.mono() - voltageAt < VOLTAGE_EVERY_MS) return
        val volts = measure(isFirst = false)
        val isCharging = volts != null && volts >= CHARGING_V
        // The battery keeps some of its charging voltage for a moment after the car is switched off, so once isn't enough.
        val isOn = if (!isCharging) false else if (wasCharging) true else null
        wasCharging = isCharging
        voltageAt = clock.mono()
        if (isCarOn == true && isOn == false) silentSince = voltageAt
        if (isOn != isCarOn) events.log("The car is silent, and the adapter measures ${volts ?: "no voltage"}")
        isCarOn = isOn
        events.silent(isOn)
    }

    /**
     * The adapter's voltmeter asks the car nothing and takes no longer than a setting. It gets only time that nobody else needs, and only once the adapter showed that it
     * still hears the car after it: [AdapterVoltage]. One that lost an answer in the last minute is left alone.
     */
    private fun mayMeasure(now: Long) = voltage.isProven && deafAfterVolts < MAX_DEAF_AFTER_VOLTS && !session.talk.isBare && speedMisses == 0 && now - lostAt >= RELIABLE_AFTER_MS &&
        now - (voltsAt ?: liveSince) >= (shownKeys["battery_12v"] ?: VOLTS_EVERY_MS) && room(now) >= VOLTS_ROOM_MS

    private fun measureLive() {
        isVoltsTurn = false
        voltsAt = clock.mono()
        voltsUnproven = true
        val volts = volts(askVolts()) ?: return
        // Until 0.13.0 this was the car's own number, which is higher or lower by as much as the adapter is off.
        val source = if (hasToldSource) emptyList() else listOf(Reading("battery_12v_source", text = "obd port"))
        hasToldSource = true
        events.measured(clock.wall(), Tier.slow, listOf(Reading("battery_12v", num = volts)) + source)
    }

    /** [voltage] hears how it went, or an adapter that hangs on it would do so every minute. */
    private fun askVolts(): ElmReply {
        voltage.asking()
        val reply = try {
            session.send("ATRV")
        } catch (e: IOException) {
            voltage.lost()
            throw e
        }
        if (reply.timedOut) voltage.lost() else voltage.returned(clock.mono())
        return reply
    }

    private fun volts(reply: ElmReply) = reply.lines.singleOrNull()?.let(VOLTAGE::matchEntire)?.groupValues?.get(1)?.toDouble()?.takeIf { it in POSSIBLE_V }

    /** Null for no voltage, and for one that no 12 V system has: with its first character lost, 12.8 is a tidy 2.8. */
    private fun measure(isFirst: Boolean): Double? {
        if (!voltage.mayAsk) return null
        val volts = volts(askVolts())
        if (volts != null) events.adapterVolts(clock.wall(), volts, isFirst)
        return volts
    }

    /** Not past the moment when the speed is due. */
    private fun idle() {
        val dueIn = (schedules.getValue(catalog.speed).lastRun ?: 0) + catalog.speed.tier.intervalMs - clock.mono()
        clock.sleep(if (live) dueIn.coerceIn(1, IDLE_MS) else SILENT_IDLE_MS)
    }

    /** Right after a good speed answer, so the next one isn't late. */
    private fun mayListen(capture: Capture): Boolean {
        val lastSpeed = schedules.getValue(catalog.speed).lastRun ?: return false
        return live && speedMisses == 0 && session.manualSetups == 0 && !session.talk.isBare &&
            clock.mono() - lastSpeed <= FRESH_SPEED_MS && capture.isDue() && listenCostMs <= room(clock.mono())
    }

    private fun speedAnswered(isData: Boolean) {
        if (isData) {
            // Once is what the adapter does anyway.
            if (listenUnproven) deafAfterListen = if (speedMisses > 0 || neededCure) deafAfterListen + 1 else 0
            neededCure = false
            if (deafAfterListen >= MAX_DEAF_AFTER_LISTEN) {
                deafAfterListen = 0
                capture?.giveUp("the car went silent after it $MAX_DEAF_AFTER_LISTEN times in a row")
            }
            speedMisses = 0
            lastSpeedAt = clock.mono()
            listenUnproven = false
            unproven = emptyList()
            if (blamesListen) capture?.giveUp("the car went silent until the adapter was reset")
            blamesListen = false
            if (blamed.size > 1) {
                oneByOne = true
                events.log("No speed after one of these, so from here on one at a time: ${blamed.joinToString()}")
            } else for (request in blamed) {
                // The adapter goes deaf without any help too, so once may be chance.
                if (!suspected.add(request)) record(request, Outcome.DISTURBED, "no speed until the adapter was reset, twice")
            }
            blamed = emptyList()
        } else if (++speedMisses >= MISSES_UNTIL_RESET && clock.mono() - lastSpeedAt >= RESET_AFTER_MS && (listenUnproven || unproven.isNotEmpty())) {
            blamesListen = listenUnproven
            blamed = unproven
            listenUnproven = false
            unproven = emptyList()
            resetDue = true
        }
    }

    /** The last look before a clean stop. */
    private fun finish() {
        if (!live) return
        ask(catalog.speed)
        for (request in lastLook) if (!schedules.getValue(request).seemsUnsupported && mayGoOut(request)) ask(request)
    }

    /** Without the engine there's no fuel to count, and until the car answered it once, it's a candidate like the others. */
    private fun countsAir() = airFlow != null && rpm > 0 && isProven(airFlow) && mayAsk(airFlow)

    private fun tellAirFlow() {
        val isAsked = airFlow != null && isProven(airFlow) && candidates.mayAsk(airFlow, clock.wall(), isNeeded = true)
        if (isAsked != toldAirFlow) events.airFlow(isAsked)
        toldAirFlow = isAsked
    }

    private fun tierOf(request: Request) = splits.tierOf(request) ?: request.tier

    /** With [airFlow] while it counts, and without what no screen shows now. */
    private fun everyday(): List<Request> {
        val wanted = everyday.filter { !it.isOnlyWatched || it in shown }
        return if (countsAir()) wanted + airFlow!! else wanted
    }

    private fun next(): Request? {
        val now = clock.mono()
        val byHand = handsOn(now)
        val speedEvery = when {
            live -> catalog.speed.tier.intervalMs
            now - silentSince < EAGER_FOR_MS -> EAGER_PROBE_MS
            isCarOn != false -> STUCK_PROBE_MS
            else -> LAZY_PROBE_MS
        }
        if (schedules.getValue(catalog.speed).lastRun.let { it == null || now - it >= speedEvery }) {
            if (!live && !byHand) searchIfHopeless(now)
            return catalog.speed
        }
        if (!live || byHand) return null

        if (moved && stillSince.let { it != null && now - it >= STOPPED_AFTER_MS }) {
            // The best moment for the odometer: the car may be off soon.
            moved = false
            for (request in lastLook) schedules.getValue(request).let { if (!it.seemsUnsupported) it.lastRun = null }
        }
        look(now)
        val steady = steady()
        val rest = longestWaiting(everyday() - steady.toSet(), now)
        // A candidate never makes what works wait for long.
        if ((steady + listOfNotNull(rest)).all { waited(it, now) < OVERDUE }) carefully(now)?.let { return it }
        val due = steady.map { it to waited(it, now) }.filter { it.second >= 1 }
        if (due.isEmpty() && mayMeasure(now)) {
            isVoltsTurn = true
            return null
        }
        // When it gets tight, what's nearest to too old goes first. Otherwise, another question to the same ECU saves setting its header, so that goes ahead of one that waited a little longer.
        val next = (if (room(now) < TIGHT_MS) due.map { it.first }.filter { !schedules.getValue(it).isFailing }.minByOrNull { deadline(it, now) } else null)
            ?: due.maxByOrNull { (request, waited) -> waited + if (ecu(request) == lastEcu) SAME_ECU else 0.0 }?.first
        if (rest == null) return next ?: fast.filter { now - (schedules.getValue(it).lastRun ?: 0) >= it.tier.intervalMs }.minByOrNull { schedules.getValue(it).lastRun ?: 0 }
        val mayGo = (next == null || background.isOpen) && schedules.getValue(rest).usualMs <= room(now)
        // It has waited too long, whatever is on the screen.
        val mustGo = background.isFull && waited(rest, now) >= FAR_OVERDUE
        // A deaf adapter mostly wakes up after some more questions, so there's no point in keeping time free then.
        return if (mayGo || mustGo || next == null && deaf > 0) rest else next
    }

    /** Keeps up with what's on the screen, and with the clock. */
    private fun look(now: Long) {
        val keys = showing()
        if (keys !== shownKeys) {
            shownKeys = keys
            shown = catalog.requests.filter { it.ask is Ask.Query && !it.onlyStandingStill }
                .mapNotNull { request -> request.signals.mapNotNull { keys[it.key] }.minOrNull()?.let { request to it } }.toMap()
        }
        background.fill(now, if (keys.isEmpty()) BACKGROUND_UNSEEN else BACKGROUND_SHARE)
        spare.fill(now, if (stands(now)) SPARE_STANDING else if (keys.isEmpty()) SPARE_UNSEEN else SPARE_DRIVING)
    }

    /** On the open screen, and it works. What doesn't answer goes on at its usual, slower pace. */
    private fun isShown(request: Request) =
        request in shown && !schedules.getValue(request).isFailing && (!request.isCandidate || isProven(request) && mayAsk(request))

    private fun steady(): List<Request> =
        everyday().filter { (tierOf(it) <= Tier.quick || isShown(it) || it == airFlow) && mayGoOut(it) } +
            shown.keys.filter { it.isCandidate && isShown(it) && !(it == airFlow && countsAir()) }

    /** Long enough for a stop at the curb. */
    private fun stands(now: Long) = stillSince.let { it != null && now - it >= STANDING_AFTER_MS }

    /** How old one of [steady] may get. What the screen shows goes by its wish, and for that, what it doesn't show waits a little longer. */
    private fun limit(request: Request, now: Long): Long = when {
        request.isSpeed -> SPEED_LIMIT_MS
        isShown(request) -> shown.getValue(request) * 9 / 10
        else -> pace(request, now) * 5 / 2
    }

    /** How often one of [steady] gets asked, a little before it's too old. */
    private fun pace(request: Request, now: Long): Long = when {
        // The power of a car that stands hardly changes, and its gear may take two questions: [settle].
        isShown(request) -> (shown.getValue(request) * 3 / 4).let { if (stands(now)) it else minOf(it, tierOf(request).intervalMs) }
        request == airFlow -> Tier.medium.intervalMs
        tierOf(request) == Tier.fast -> if (stands(now)) 3_000 else if (shown.isEmpty()) 1_000 else 2_000
        else -> if (shown.isEmpty()) 2_000 else 5_000
    }

    private fun deadline(request: Request, now: Long) = (schedules.getValue(request).heardAt ?: liveSince) + limit(request, now)

    /** How long the adapter may be busy with something else now, so that everything in [steady] can still be asked in time after it. */
    private fun room(now: Long): Long {
        var asking = 0.0
        return (steady() + catalog.speed)
            .filter { !schedules.getValue(it).isFailing }
            .map { deadline(it, now) to schedules.getValue(it).usualMs }
            .sortedBy { it.first }
            .minOfOrNull { (deadline, usualMs) ->
                asking += usualMs
                (deadline - asking).toLong() - now - SPARE_MS
            } ?: MOST_COST_MS
    }

    /**
     * After the cures, which come with the first two minutes of questions. Maybe the car isn't on the protocol it always had. Nearly always it's switched
     * off, so this comes rarely. If it's on, every third time is a reset. That costs seven seconds, which is nothing after nine minutes of silence.
     */
    private fun searchIfHopeless(now: Long) {
        if (now - maxOf(silentSince, lastSearch) < SEARCH_AFTER_MS) return
        lastSearch = now
        if (++searches % RESET_EVERY_SEARCHES == 0 && isCarOn == true) {
            events.log("The car is on and silent for long, resetting the adapter")
            reset()
            return
        }
        val reply = session.search()
        if (Decoder.carSpoke(reply.lines)) events.log("The car answered a search for its protocol")
    }

    /**
     * With [first], what else is due and shares its setup: behind 750, whatever the sub-address, or behind the same filter. What's known to answer goes ahead, since
     * silence ends a batch, and untried ones join only while the adapter loses nothing. Of what isn't in [steady], as many as there's [room] for.
     */
    private fun batch(first: Request): List<Request> {
        val header = (first.ask as? Ask.Query)?.header ?: return listOf(first)
        if (header.startsWith("7E") || oneByOne || !live || !isUntouched || session.talk.isBare) return listOf(first)
        val now = clock.mono()
        val isReliable = now - lostAt >= RELIABLE_AFTER_MS
        if (isOpen(first) && !isReliable) return listOf(first)
        val steady = steady()
        val more = (everyday() + untried).distinct().filter { request ->
            val ask = request.ask as? Ask.Query
            request != first && ask?.header == header && mayAsk(request) && (!isOpen(request) || isReliable) &&
                (!request.isCandidate || request in steady || spare.isOpen) && waited(request, now) >= if (request in steady) EARLY else 1.0
        }.sortedWith(compareBy({ isOpen(it) }, { it !in steady }, { -waited(it, now) }))
        val room = room(now)
        val all = mutableListOf(first)
        for (request in more) {
            if (all.size == ElmSession.MAX_BATCH) break
            val takes = guess(all + request) * batchPace
            // What's due soon anyway saves time here, however little of it there is. But another sub-address takes long, and the speed waits for all of it.
            val isTooLong = if (request in steady) takes > MOST_BATCH_MS && all.none { subAddress(it) == subAddress(request) } else takes > room
            if (isTooLong) break
            all += request
        }
        return all.sortedWith(compareBy({ isOpen(it) }, { subAddress(it) }))
    }

    /** What a batch takes, in ms: its settings and its questions. */
    private fun guess(requests: List<Request>): Double {
        val ecus = requests.map(::subAddress).toSet()
        val settings = if ("" in ecus) 3 else 12 + 4 * (ecus.size - 1)
        return settings * SETTING_MS + requests.size * QUESTION_MS
    }

    private fun subAddress(request: Request) = (request.ask as Ask.Query).subAddress.orEmpty()

    /** Nobody knows yet whether the car answers it. */
    private fun isOpen(request: Request) = request.isCandidate && !isProven(request)

    private fun longestWaiting(requests: List<Request>, now: Long): Request? = requests
        .map { it to waited(it, now) }
        .filter { (_, waited) -> waited >= 1 }
        .maxByOrNull { (_, waited) -> waited }?.first

    /**
     * A candidate, if there's time left in its share and [room] for it. Two turns out of three go to those that never answered: the least tried ahead, and among those what
     * the open screen could show, then the medium ones, then those whose ECU isn't [muteEcus], then the catalog's order. The third goes to the proven one that has waited the most
     * intervals. One that this drive didn't ask yet counts from the drive's start, or hundreds of rare ones would keep the frequent ones from a second turn.
     */
    private fun carefully(now: Long): Request? {
        val lastSpeed = schedules.getValue(catalog.speed).lastRun ?: return null
        // After a silent one, the next answer shows whether it was the adapter. Several in a row would leave that open, and count for nothing.
        if (!spare.isOpen || speedMisses > 0 || suspects.isNotEmpty() || now - lastSpeed > FRESH_SPEED_MS) return null
        val room = room(now)
        selfTests.filter { schedules.getValue(it).costMs <= room && waited(it, now) >= 1 }.maxByOrNull { waited(it, now) }?.let { return it }
        val due = untried.filter { schedules.getValue(it).costMs <= room && !isShown(it) && !(it == airFlow && countsAir()) && mayAsk(it) && waited(it, now) >= 1 }
        due.firstOrNull { it.onlyStandingStill }?.let { return it } // Its chances are rare.
        val (proven, open) = due.partition(::isProven)
        val longest = proven.maxByOrNull { waited(it, now) }
        return if (spareTurns++ % 3 == 2) longest ?: leastTried(open) else leastTried(open) ?: longest
    }

    private fun leastTried(requests: List<Request>): Request? {
        val mute = muteEcus()
        return requests
            .minWithOrNull(compareBy({ candidates.of(it).tries }, { it != airFlow }, { it !in shown }, { it.tier != Tier.medium && ecu(it) in mute }, { it.tier }))
    }

    private fun ecu(request: Request) = "$request".substringBeforeLast(' ')

    /** Those that said nothing at all to a few different questions. Most likely this car doesn't have them, so the rest of their questions can wait. */
    private fun muteEcus(): Set<String> = untried.groupBy(::ecu).filterValues { requests ->
        val trials = requests.map(candidates::of)
        trials.none { it.hasSpoken } && trials.count { it.silent > 0 } >= MUTE_AFTER
    }.keys

    private fun isProven(request: Request) = candidates.of(request).verdict == Verdict.answers

    private fun mayAsk(request: Request) =
        mayGoOut(request) && (!request.isCandidate || !(oneByOne && unproven.isNotEmpty()) && candidates.mayAsk(request, clock.wall(), isNeeded = request == airFlow))

    /** Not if it could do harm to an adapter that gets no spaces ahead: [ElmSession.mayAsk]. */
    private fun mayGoOut(request: Request) = session.takesSpaces || (request.ask as? Ask.Query)?.let { session.mayAsk(it.header, it.command) } == true

    private fun record(request: Request, outcome: Outcome, raw: String) {
        if (request.isCandidate) candidates.record(request, outcome, moving = stillSince == null, raw, clock.wall())
    }

    /**
     * Nobody tells the app the gear, so parked means that every speed was 0 for longer than most red lights. And that it's 0 now: while someone else
     * has the adapter, or while it's deaf, the car may set off.
     */
    private fun isParked(now: Long) = speedMisses == 0 && stillSince.let { it != null && now - it >= PARKED_AFTER_MS } &&
        zero.let { it != null && now - it.askedAt <= SURE_FOR_MS && it.movingReplies == session.movingReplies }

    /** In intervals. */
    private fun waited(request: Request, now: Long): Double {
        if (request.onlyStandingStill && !isParked(now) || !mayGoOut(request)) return 0.0
        if (request in selfTests && coolant.let { it == null || it < WARM_C }) return 0.0
        val schedule = schedules.getValue(request)
        val base = when {
            !request.isSpeed && (isShown(request) || request in everyday && tierOf(request) <= Tier.quick) -> pace(request, now)
            request in FaultCodes.requests -> if (schedule.failures > 0) FAULT_CODES_RETRY_MS else FAULT_CODES_EVERY_MS
            request in selfTests -> if (request in unrun) SELF_TEST_RETRY_MS else SELF_TEST_EVERY_MS
            request == airFlow && countsAir() -> Tier.medium.intervalMs
            request == engineLoad && countsAir() -> 4 * Tier.medium.intervalMs
            // Those that wait for the car to stand have too few chances for that.
            request.isCandidate && !isProven(request) && !request.onlyStandingStill -> CANDIDATE_RETRY_MS
            else -> tierOf(request).intervalMs
        }
        // Misses of a proven one are mostly the adapter's.
        val maxDoublings = if (request.isCandidate && isProven(request)) 1 else 20
        val interval = (base shl (schedule.failures - 1).coerceIn(0, maxDoublings)).coerceAtMost(MAX_BACKOFF_MS)
        // A candidate nobody asked yet is due, but it doesn't push the frequent ones aside: there may be a hundred of them.
        val lastRun = schedule.lastRun ?: return if (request.isCandidate) 1 + (now - liveSince).toDouble() / interval else Double.MAX_VALUE
        return (now - lastRun).toDouble() / interval
    }

    /**
     * Someone sets up the adapter by hand over the debug server. Leave it alone, apart from the speed, until a minute
     * after their last change, then bring it back to the known state.
     */
    private fun handsOn(now: Long): Boolean {
        val setups = session.manualSetups
        if (setups != seenManualSetups) {
            seenManualSetups = setups
            handsOffAt = now + HANDS_ON_MS
        }
        if (setups == 0) return false
        if (now < handsOffAt) return true
        events.log("Resetting the adapter after manual setup")
        reset()
        return false
    }

    private fun ask(request: Request) = ask(listOf(request))

    /** More than one only from [batch]. */
    private fun ask(requests: List<Request>) {
        wentOutAt = null
        val start = clock.mono()
        val wall = clock.wall()
        val before = requests.map { schedules.getValue(it).lastRun }
        for (request in requests) schedules.getValue(request).lastRun = start
        var asked = 0
        try {
            when (val ask = requests.first().ask) {
                is Ask.Query -> if (requests.size == 1) query(requests.first(), ask) else {
                    unproven += requests.filter { it.isCandidate }
                    val replies = mutableListOf<ElmReply>()
                    val times = mutableListOf<Long>() // When each came.
                    val take = { reply: ElmReply ->
                        replies += reply
                        times += clock.wall()
                    }
                    try {
                        val questions = requests.map { it.ask as Ask.Query }
                        if (ask.subAddress != null) session.requestBehind750(questions.map { it.subAddress!! to it.command }, take)
                        else session.requestFiltered(ask.header, questions.map { it.command }, take)
                    } finally {
                        asked = replies.size
                        for ((i, reply) in replies.withIndex()) {
                            val request = requests[i]
                            // It went out when the one before it was done.
                            remember(request, request.ask as Ask.Query, reply, times.getOrElse(i - 1) { wall })
                            if (isKnown(request)) known(request.ask, reply)
                        }
                        takeLate()
                        for ((i, reply) in replies.withIndex()) {
                            wentOutAt = times.getOrElse(i - 1) { wall }
                            answered(requests[i], requests[i].ask as Ask.Query, reply, times[i])
                        }
                        wentOutAt = null
                    }
                }
                is Ask.Listen -> listen(requests.first(), ask, schedules.getValue(requests.first()))
            }
            refusedSetups = 0
        } catch (_: CommandRefused) {
            // The adapter was reset by hand. The next round sorts it out.
            if (requests.first().isSpeed) missed(requests.first())
        } catch (e: IOException) {
            // Not a word about the request yet, but on its account the adapter is in trouble. In a batch, that's the one without an answer.
            val culprit = requests[asked.coerceAtMost(requests.lastIndex)]
            asked++
            record(culprit, Outcome.DISTURBED, e.message ?: "$e")
            // The adapter answered a setup command with nonsense. A few in a row call for a fresh connection.
            if (session.isClosed || ++refusedSetups >= MAX_REFUSED_SETUPS) throw e
            events.log("$culprit: ${e.message}")
            if (culprit.isSpeed) missed(culprit)
        } finally {
            val took = clock.mono() - start
            val first = schedules.getValue(requests.first())
            lastEcu = ecu(requests.last())
            val steady = steady()
            // What [Discovery] asks is nobody's share, or minutes of it would keep the candidates waiting for an hour.
            if (discovery?.isOn != true) for (request in requests) if (request !in steady && !request.isSpeed) (if (request.isCandidate || request in selfTests) spare else background).spend(took / requests.size)
            if (requests.size == 1) {
                first.costMs = learned(first.costMs, took)
                first.usualMs += (took - first.usualMs) / 4
            } else {
                if (asked > 0) (took / guess(requests.take(asked))).let { batchPace = maxOf(it, batchPace - (batchPace - it) / 4, LEAST_PACE) }
                // The batch ended early, so the rest is still due.
                for (i in asked.coerceAtLeast(1)..requests.lastIndex) schedules.getValue(requests[i]).lastRun = before[i]
            }
        }
    }

    /** Rises at once and falls slowly. Never past what [room] has at its best, or one slow answer would keep a request from ever going out again. */
    private fun learned(known: Long, took: Long) = maxOf(took, known - (known - took) / 4).coerceAtMost(MOST_COST_MS)

    private fun send(ask: Ask.Query): ElmReply = when {
        ask.subAddress != null -> session.requestBehind750(ask.subAddress, ask.command)
        // The adapter listens to 7E8 to 7EF by itself.
        ask.header.startsWith("7E") -> session.request(ask.header, ask.command)
        else -> session.requestFiltered(ask.header, ask.command)
    }

    private fun query(request: Request, ask: Ask.Query) {
        if (request.isCandidate) unproven += request
        // A candidate waits for its next turn, since two in a row could make the speed late.
        val isKnown = request.isSpeed || isKnown(request)
        var reply = send(request, ask, isKnown)
        if (!isKnown && live && request in FaultCodes.requests && isMissed(ask, reply)) reply = send(request, ask, isKnown = false)
        else while (isKnown && isMissed(ask, reply)) {
            // Most likely the car is off.
            if (!live && clock.mono() - silentSince >= EAGER_FOR_MS) break
            // One miss alone is mostly gone by the next question. In a longer silence, asking the same again only makes it harder to tell whose answer comes.
            val cure = if (deaf >= 2 && (deaf - 2) % CURE_EVERY == 0 && isUntouched && !session.talk.isBare && tuner.knowsCure()) tuner.cure() else null
            if (deaf != 1 && cure == null) break
            if (cure != null) {
                session.cure(cure)
                neededCure = true
            }
            reply = send(request, ask, isKnown)
            if (cure != null) tuner.cured(cure, !isMissed(ask, reply))
        }
        answered(request, ask, reply, clock.wall())
    }

    /** Whoever sets something up by hand wants to see what it does. */
    private val isUntouched get() = session.manualSetups == 0

    private fun isMissed(ask: Ask.Query, reply: ElmReply) = !reply.timedOut && Decoder.answer(ask, reply.lines) == Answer.Silence

    private fun send(request: Request, ask: Ask.Query, isKnown: Boolean): ElmReply {
        val ts = clock.wall()
        val start = clock.mono()
        if (request.isSpeed) zero = null
        val reply = send(ask)
        if (request.isSpeed && reply.maybeOf == null) {
            val isZero = (Decoder.answer(ask, reply.lines) as? Answer.Data)?.bytes?.all { it.toInt() == 0 } == true
            if (isZero) zero = Zero(start, session.movingReplies)
        }
        remember(request, ask, reply, ts)
        takeLate()
        if (isKnown) {
            val isInTime = known(ask, reply)
            // While the car is off, nothing would work.
            if (live && isUntouched && tuner.asked(clock.mono() - start, isInTime)) {
                session.use(tuner.talk)
                // The silence was the old way's, so the new one gets its own chance before the car counts as off.
                misses = 0
                suspects.clear()
                lastHeard = clock.mono()
            }
        }
        return reply
    }

    /** Whether a question that the car knows was answered in time. */
    private fun known(ask: Ask.Query, reply: ElmReply): Boolean {
        val isInTime = Decoder.answer(ask, reply.lines).let { it is Answer.Data || it is Answer.Refused }
        deaf = if (isInTime) 0 else deaf + 1
        if (voltsUnproven) {
            voltsUnproven = false
            deafAfterVolts = if (isInTime) 0 else deafAfterVolts + 1
            if (deafAfterVolts == MAX_DEAF_AFTER_VOLTS) events.log("The adapter missed the answer after measuring the voltage $deafAfterVolts times in a row, so that's off until the next connection")
        }
        if (!isInTime) {
            missedKnown = true
            lostAt = clock.mono()
        }
        return isInTime
    }

    private fun remember(request: Request, ask: Ask.Query, reply: ElmReply, ts: Long) {
        if (isMissed(ask, reply) || reply.maybeOf != null) waiting[reply.question] = Waiting(request, ask, ts)
    }

    /** Answers to earlier questions, which the adapter kept to itself until now. */
    private fun takeLate() {
        val now = clock.wall()
        for (late in session.takeLate()) {
            // Someone else's, over the debug server.
            val question = waiting.remove(late.question) ?: continue
            val request = question.request
            val data = Decoder.answer(question.ask, late.lines) as? Answer.Data ?: continue
            heard(now, isInTime = false)
            if (isKnown(request)) tuner.late()
            if (request.isSpeed) speedAnswered(true)
            if (request.isPersonal) record(request, Outcome.ANSWERED, ElmReply.HIDDEN) else record(request, Outcome.ANSWERED, late.lines.joinToString(" "))
            val schedule = schedules.getValue(request)
            schedule.failures = 0
            schedule.fruitless = 0
            schedule.hasAnswered = true
            schedule.heardAt = clock.mono()
            if (request in FaultCodes.requests) faults(now, request, data)
            // Never back in time, and nothing that's no news any more.
            else if (question.ts > schedule.readAt && now - question.ts <= MAX_LATE_MS) {
                took(request, data, question.ts)
                show(splits.release(), question.ts, request)
            }
        }
    }

    /** One that keeps failing while the speed answers says nothing about the adapter any more. Otherwise [Tuner] would look for another way to talk to it. */
    private fun isKnown(request: Request) = !request.isCandidate && request !in selfTests && schedules.getValue(request).let { it.hasAnswered && !it.isFailing }

    private fun took(request: Request, data: Answer.Data, ts: Long) {
        schedules.getValue(request).readAt = ts
        // For a late answer, [ts] is when it was asked. One in a batch was asked when the one before it was done.
        val askedAt = minOf(ts, wentOutAt ?: (clock.wall() - (clock.mono() - (schedules.getValue(request).lastRun ?: 0))))
        discovery?.heard(request, data.bytes, askedAt, heardAt = if (wentOutAt == null) clock.wall() else ts)
        val readings = decode(request, data.bytes)
        if (request.isSpeed) speed(readings.singleOrNull()?.num)
        readings.find { it.key == "rpm" }?.num?.let { rpm = it }
        readings.find { it.key == "coolant_c" }?.num?.let { coolant = it }
        if (request in selfTests) {
            val results = SelfTests.read((request.ask as Ask.Query).command.drop(2).toInt(16), data.bytes)
            if (results.any { it.passed == null }) unrun += request else unrun -= request
        }
        show(splits.took(ts, readings), ts, request)
    }

    private fun show(told: List<Splits.Told>, ts: Long, request: Request) {
        for ((tier, readings) in told.groupBy({ it.tier ?: request.tier }, { it.reading })) events.readings(ts, tier, readings)
    }

    /** What stands for two things waits for the second signal, which gets asked right away. Without an answer, it stays open. */
    private fun settle(request: Request) {
        val second = splits.wanted ?: return
        if (live && speedMisses == 0 && isUntouched && mayGoOut(second)) ask(second)
        show(splits.release(), clock.wall(), request)
    }

    private fun answered(request: Request, ask: Ask.Query, reply: ElmReply, ts: Long) {
        val schedule = schedules.getValue(request)
        discovery?.replied(request)
        // While the speed is missing too, it's the adapter.
        if (speedMisses == 0) schedule.fruitless++
        val raw = reply.shownLines.joinToString(" ") // For the books and the log, not for the readings.
        if (reply.timedOut) {
            events.log("$request timed out")
            if (request.isSpeed) speedAnswered(false)
            record(request, Outcome.DISTURBED, "timed out $raw")
            if (request in FaultCodes.requests) faults(ts, request, Answer.Silence)
            return missed(request)
        }
        val answer = Decoder.answer(ask, reply.lines)
        val spoke = Decoder.carSpoke(reply.lines)
        if (reply.maybeOf == null) {
            if (spoke) voltage.carAnswered() else if (voltage.carWasSilent(clock.mono())) voltageResetDue = true
        }
        if (spoke) heard(ts) else missed(request, silence = raw.takeIf { answer == Answer.Silence })

        if (request.isSpeed) speedAnswered(answer is Answer.Data)
        if (request in FaultCodes.requests) faults(ts, request, answer)
        when (answer) {
            is Answer.Data -> {
                schedule.failures = 0
                schedule.fruitless = 0
                schedule.hasAnswered = true
                schedule.heardAt = clock.mono()
                record(request, Outcome.ANSWERED, raw)
                if (request in FaultCodes.requests) return
                // It may be the answer to an earlier try. With that one's time it's right enough, unless that's long ago.
                val askedAt = if (reply.maybeOf == null) ts else waiting.remove(reply.maybeOf)?.ts?.takeIf { ts - it <= TWIN_MS && it > schedule.readAt }
                if (askedAt != null) {
                    took(request, answer, askedAt)
                    settle(request)
                }
            }
            is Answer.Broken -> {
                record(request, Outcome.ODD, raw)
                events.log("$request: ${if (reply.isPersonal || reply.shownLines != reply.lines) "an answer that makes no sense" else answer.why}")
            }
            is Answer.Refused -> if (reply.maybeOf == null) { // Otherwise nobody knows what was refused.
                record(request, if (answer.isFinal) Outcome.REFUSED else Outcome.ODD, raw)
                schedule.failures++
                if (schedule.failures == 2) events.log("$request is refused ($answer), asking less often")
            }
            Answer.Silence -> if (spoke) { // Only others did. Otherwise missed() took care of it.
                record(request, Outcome.SILENT, raw)
                schedule.failures++
            }
        }
    }

    private fun faults(ts: Long, request: Request, answer: Answer) {
        val codes = faultCodes.heard(request, answer)
        if (codes != null) events.readings(ts, Tier.once, listOfNotNull(Reading(FAULT_CODES, text = codes), faultCodes.pendingText?.let { Reading("fault_codes_pending", text = it) }))
        val missing = faultCodes.missing
        if (lastDrops.put(FAULT_CODES, missing.orEmpty()).orEmpty() != missing.orEmpty() && missing != null) {
            events.log("Fault codes stay unknown: $missing")
        }
    }

    private fun listen(request: Request, ask: Ask.Listen, schedule: Schedule) {
        val reply = session.listen(ask.canId, listenMs)
        val ts = clock.wall()
        if (reply.bufferFull) events.log("$request: the adapter's buffer was full")
        val data = Decoder.broadcast(ask.canId, reply.lines)
        if (data == null) {
            schedule.failures++
            return
        }
        schedule.failures = 0
        events.readings(ts, request.tier, decode(request, data))
    }

    private fun decode(request: Request, data: ByteArray): List<Reading> = request.signals.mapNotNull { signal ->
        when (val decoded = Decoder.value(signal, data)) {
            is Decoded.Value -> decoded.reading
            is Decoded.Dropped -> {
                if (lastDrops.put(signal.key, decoded.why) != decoded.why) events.log("Dropped ${signal.key}: ${decoded.why}")
                null
            }
        }
    }

    private fun speed(kmh: Double?) {
        if (kmh == null) return
        if (kmh > 0) moved = true
        stillSince = if (kmh > 0) null else stillSince ?: clock.mono()
    }

    /** With an answer that came late, or while the adapter was deaf to known questions, earlier misses say nothing about their requests. */
    private fun heard(ts: Long, isInTime: Boolean = true) {
        if (isInTime && misses < MISSES_UNTIL_SILENT && !missedKnown) for (suspect in suspects) {
            schedules.getValue(suspect.request).failures++
            suspect.silence?.let { record(suspect.request, Outcome.SILENT, it) }
        }
        suspects.clear()
        missedKnown = false
        misses = 0
        lastHeard = clock.mono()
        if (!live) {
            live = true
            liveSince = lastHeard
            faultCodes = FaultCodes()
            coolant = null
            unrun.clear()
            for ((request, schedule) in schedules) {
                schedule.failures = 0
                schedule.fruitless = 0
                if (!request.isSpeed) schedule.lastRun = null
                schedule.heardAt = null
            }
            events.live(true)
        }
        events.answered(ts)
    }

    private fun missed(request: Request, silence: String? = null) {
        if (!live) return
        misses++
        suspects += Suspect(request, silence)
        if (misses < MISSES_UNTIL_SILENT || clock.mono() - lastHeard < if (session.talk.isBare) SILENT_AFTER_SEARCHES_MS else SILENT_AFTER_MS) return
        live = false
        blamesListen = false // The car is off.
        blamed = emptyList()
        stillSince = null
        suspects.clear()
        silentSince = clock.mono()
        searches = 0
        isCarOn = null
        wasCharging = false
        events.live(false)
    }

    private companion object {
        const val FRUITLESS = 4
        const val FAULT_CODES = "fault_codes"
        const val FAULT_CODES_EVERY_MS = 600_000L
        const val FAULT_CODES_RETRY_MS = 60_000L
        const val RELIABLE_AFTER_MS = 60_000L

        /** A few of a drive's minutes in winter. The car runs most of its tests on a warm engine. */
        const val WARM_C = 60.0
        const val SELF_TEST_EVERY_MS = 600_000L
        const val SELF_TEST_RETRY_MS = 180_000L

        /** Different questions to one ECU. */
        const val MUTE_AFTER = 3
        const val CANDIDATE_RETRY_MS = 120_000L

        /** A guess for a request that wasn't asked in this session yet. */
        const val FIRST_COST_MS = 250L
        const val FIRST_COST_BEHIND_750_MS = 550L

        /** Some answers take longer than usual. */
        const val SPARE_MS = 400L

        const val MOST_COST_MS = 900L
        const val FIRST_LISTEN_MS = 600L

        const val SETTING_MS = 25.0
        const val QUESTION_MS = 220.0
        const val LEAST_PACE = 1.2

        /** A batch takes in no further sub-address for the open screen that would make it longer than this. */
        const val MOST_BATCH_MS = 1_100

        const val SPEED_LIMIT_MS = 1_700L

        /** In intervals: how early one may go out if it saves a setup. */
        const val EARLY = 0.6
        const val OVERDUE = 1.5
        const val FAR_OVERDUE = 2.0
        const val SAME_ECU = 0.25
        const val TIGHT_MS = 500L

        /** Of the time, ahead of what's on the screen. */
        const val BACKGROUND_SHARE = 0.25
        const val BACKGROUND_UNSEEN = 0.17
        const val BACKGROUND_MOST_MS = 500L

        /** Of the time, for the candidates: a little on the road, and more while the car stands or nobody looks. */
        const val SPARE_DRIVING = 0.1
        const val SPARE_STANDING = 0.25
        const val SPARE_UNSEEN = 0.16
        const val SPARE_MOST_MS = 1_000L

        /** Short enough for a stop at the curb, too long for a crawl in a queue. */
        const val STANDING_AFTER_MS = 5_000L

        const val STOPPED_AFTER_MS = 10_000L
        const val PARKED_AFTER_MS = 60_000L
        const val SURE_FOR_MS = 3_000L
        const val TWIN_MS = 1_000L
        const val IDLE_MS = 50L
        const val SILENT_IDLE_MS = 500L

        /** Counts from the question. A listen and its setup take under a second, and the next speed is due after one. */
        const val FRESH_SPEED_MS = 600L

        /** Each one is two questions, and David's adapter never drops this many in a row by itself. */
        const val MISSES_UNTIL_RESET = 3

        /** Longer than the adapter stays deaf, and a reset doesn't help with that. Still before the car counts as off. */
        const val RESET_AFTER_MS = 7_000L

        const val MAX_DEAF_AFTER_LISTEN = 3

        /** Less than the time between two listens, or every loss would be close to one. */
        const val NEAR_LISTEN_MS = 1_500L

        /** In misses. */
        const val CURE_EVERY = 3
        const val MAX_WAITING = 64
        const val MAX_LATE_MS = 30_000L
        const val SEARCH_AFTER_MS = 180_000L
        const val EAGER_PROBE_MS = 5_000L
        const val EAGER_FOR_MS = 120_000L
        const val LAZY_PROBE_MS = 20_000L
        /** The car counts as off after this many misses in a row, over at least this long. */
        const val MISSES_UNTIL_SILENT = 3
        const val SILENT_AFTER_MS = 8_000L

        /** Talking like version 0.2 may start with a few searches for the protocol, at six seconds each. */
        const val SILENT_AFTER_SEARCHES_MS = 20_000L
        /** Then the adapter gets let go, for the sake of both batteries. */
        const val ASLEEP_AFTER_MS = 600_000L
        /** Then a car that's on, by the voltage, gets let go too. */
        const val GIVE_UP_AFTER_MS = 3_600_000L
        const val STUCK_PROBE_MS = 10_000L
        const val VOLTAGE_EVERY_MS = 30_000L
        const val VOLTS_EVERY_MS = 60_000L
        const val VOLTS_ROOM_MS = 300L
        const val MAX_DEAF_AFTER_VOLTS = 3
        const val RESET_EVERY_SEARCHES = 3

        /**
         * David's adapter reads 1.1 to 1.5 V too much. So a resting battery, 12.8 V at most, shows up to 14.3 V, and a running car, 13.6 V at
         * least, shows 14.7 V or more, mostly over 15. An exact adapter would make a running car look off, which is what the app always said.
         */
        const val CHARGING_V = 14.8
        /** A battery that still runs the car's electronics, up to a charging one on an adapter that reads 1.5 V too much. */
        val POSSIBLE_V = 8.0..17.5
        val VOLTAGE = Regex("([0-9]{1,2}\\.[0-9])V")
        const val MAX_BACKOFF_MS = 600_000L
        const val HANDS_ON_MS = 60_000L
        const val MAX_REFUSED_SETUPS = 3
    }
}
