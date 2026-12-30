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
    fun log(line: String)

    /** Whether the car's air flow, which it's known to answer, may be asked for now. First thing in a session, and with each change. */
    fun airFlow(isAsked: Boolean) {}
}

/**
 * Asks the car for everything in the catalog over one adapter session. Speed goes first whenever it's due: its answers
 * say that the adapter is fine. The other fast ones come next, and the rest go by how many of their intervals they've waited, so a
 * slow adapter slows them alike and starves none.
 *
 * Candidates stay out of that, so however many there are, they can't crowd out what works. Those that never answered get a
 * careful slot about every two seconds, right after a good speed answer, and one that was never even asked gets one after every speed while rpm and
 * current keep up and the adapter loses nothing. Those that did answer share it, and also fill the time in which nothing else is due, as long as they'll be done before the next fast request. Parked or driving makes no difference,
 * except for [Request.onlyStandingStill].
 *
 * While the car stands, what's on the screens matters more than rpm: [whileStanding]. Questions to one ECU behind 750 share a setup
 * then: [batch].
 *
 * David's adapter goes deaf now and then: it says `NO DATA` to everything, and prints the answers later, all at once. So a late answer still counts,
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
    private val listenMs: Long = 300,
    private val splits: Splits = Splits(catalog),
    /** By default, one that's known to be fine. */
    private val voltage: AdapterVoltage = AdapterVoltage("fine"),
) {
    enum class End { ADAPTER_GONE, CAR_ASLEEP, NO_DATA, STOPPED }

    /** [costMs] is what asking takes, setup included. It rises at once and falls slowly, so one quick answer doesn't make it look short. */
    private class Schedule(var costMs: Long) {
        var lastRun: Long? = null
        var failures = 0
        val isLong get() = costMs > LONG_MS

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

    private val everyday = (catalog.requests + FaultCodes.requests).filter { !it.isSpeed && !it.isCandidate }
    private val untried = catalog.requests.filter { it.isCandidate }
    private val fast = everyday.filter { it.tier == Tier.fast } + catalog.speed

    /**
     * What [FuelMeter] counts with. While the engine runs, it takes its turns with the everyday medium ones. The engine load, which says nearly
     * the same, makes room for it: it's asked a quarter as often then.
     */
    private val airFlow = untried.find { request -> request.signals.any { it.key == "maf_g_s" } }
    private val engineLoad = everyday.find { request -> request.signals.any { it.key == "engine_load_pct" } }
    private var rpm = 0.0
    private var toldAirFlow: Boolean? = null

    /** Worth another look when the car stops, since it may be off soon. Candidates are too many for that. */
    private val lastLook = everyday.filter { it.tier == Tier.once && it !in FaultCodes.requests && !it.onlyStandingStill }
    private val schedules = (catalog.requests + FaultCodes.requests)
        .associateWith { Schedule(if ((it.ask as? Ask.Query)?.subAddress != null) FIRST_COST_BEHIND_750_MS else FIRST_COST_MS) }

    /** Whether the car answers. Until it does, only the speed gets asked, and rarely: the adapter outlives the ignition. */
    private var live = false

    /** Or since when it's off, if it was on and silent before. */
    private var silentSince = clock.mono()

    /** What the adapter's voltage says while the car is silent. Null while that isn't sure. */
    private var isCarOn: Boolean? = null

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

    private var lastCandidate = Long.MIN_VALUE / 2

    /** The same for one that takes long. They take turns, or the proven ones would keep the others from ever being tried. */
    private var lastLong = Long.MIN_VALUE / 2
    private var longTurnIsProven = false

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

    /** What one more question in a batch usually takes. */
    private var followUpMs = FIRST_FOLLOW_UP_MS

    /** Counts the speeds asked while standing, to give every fifth round to the usual order. */
    private var standingRounds = 0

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
                if (capture != null && mayListen(capture)) {
                    listenUnproven = true
                    try { capture.listen(session) } finally { listenedAt = clock.mono() }
                    continue
                }
                val next = next()
                if (next == null) idle() else {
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

    /** Null for no voltage, and for one that no 12 V system has: with its first character lost, 12.8 is a tidy 2.8. */
    private fun measure(isFirst: Boolean): Double? {
        if (!voltage.mayAsk) return null
        voltage.asking()
        val reply = try {
            session.send("ATRV")
        } catch (e: IOException) {
            voltage.lost()
            throw e
        }
        if (reply.timedOut) voltage.lost() else voltage.returned(clock.mono())
        val volts = reply.lines.singleOrNull()?.let(VOLTAGE::matchEntire)?.groupValues?.get(1)?.toDouble()?.takeIf { it in POSSIBLE_V }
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
            clock.mono() - lastSpeed <= FRESH_SPEED_MS && capture.isDue()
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

    /** Those that go right behind the fast ones. Also one that tells two things apart, while that's open: [Splits]. */
    private fun quick() = everyday.filter { tierOf(it) == Tier.quick }

    private fun tierOf(request: Request) = splits.tierOf(request) ?: request.tier

    private fun everyday() = if (countsAir()) everyday + airFlow!! else everyday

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
        if (standsFirst(now)) return whileStanding(now)
        return carefully(now) ?: longestWaiting(fast, now) ?: longestWaiting(quick(), now) ?: longestWaiting(everyday(), now) ?: filler(now)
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

    /** Every fifth round keeps the usual order, so nothing dries up at a long stop. */
    private fun standsFirst(now: Long) =
        speedMisses == 0 && stillSince.let { it != null && now - it >= STANDING_AFTER_MS } && standingRounds % 5 != 0

    /**
     * The quick ones, like the gear, and then the proven medium ones go ahead of everything but the speed: someone getting in looks at doors and belts. When none is due, the
     * careful slot comes next, or a parked car would never get asked anything new. The rest goes only as far as it's done before the speed is due.
     */
    private fun whileStanding(now: Long): Request? {
        fun next(requests: List<Request>) = longestWaiting(requests.filter { fits(it, now) }, now)
        val due = untried.filter { it.tier == Tier.medium && isProven(it) && mayAsk(it) && waited(it, now) >= 1 }
        return next(quick()) ?: next(due) ?: (if (due.isEmpty()) carefully(now) else null) ?: next(fast) ?: next(everyday()) ?: filler(now)
    }

    /** Whether it'll be done before the speed is due. */
    private fun fits(request: Request, now: Long, more: Int = 0): Boolean {
        val lastSpeed = schedules.getValue(catalog.speed).lastRun ?: return false
        return schedules.getValue(request).costMs + more * followUpMs + SPARE_MS <= lastSpeed + catalog.speed.tier.intervalMs - now
    }

    /**
     * With [first], what else is due behind the same sub-address and fits. Only proven ones: an untried one goes alone. And only while
     * the car stands: on the road it would make rpm and current later than `PaceTest` allows.
     */
    private fun batch(first: Request): List<Request> {
        val subAddress = (first.ask as? Ask.Query)?.subAddress
        if (subAddress == null || oneByOne || !standsFirst(clock.mono()) || !first.isCandidate || !isProven(first)) return listOf(first)
        val now = clock.mono()
        val more = untried.filter { it != first && (it.ask as Ask.Query).subAddress == subAddress && isProven(it) && mayAsk(it) && waited(it, now) >= 1 }
            .sortedByDescending { waited(it, now) }
        val room = (ElmSession.MAX_BATCH - 1 downTo 0).firstOrNull { fits(first, now, more = it) } ?: 0
        return listOf(first) + more.take(room)
    }

    private fun longestWaiting(requests: List<Request>, now: Long): Request? = requests
        .map { it to waited(it, now) }
        .filter { (_, waited) -> waited >= 1 }
        .maxByOrNull { (_, waited) -> waited }?.first

    /**
     * For those that never answered: the least tried ahead, and among those the medium ones, then those whose ECU isn't [muteEcus], then the catalog's order. When there's
     * none, for the proven one that has waited the most intervals. One that this drive didn't ask yet counts from the drive's start, or
     * hundreds of rare ones would keep the frequent ones from a second turn.
     *
     * One that takes too long to fit between the fast requests can only go here, and makes rpm and current late. So they get
     * the slot only every [LONG_EVERY_MS], by turns: a proven one that's well overdue, then one that never answered.
     */
    private fun carefully(now: Long): Request? {
        val lastSpeed = schedules.getValue(catalog.speed).lastRun ?: return null
        if (now - lastCandidate < CANDIDATE_QUICKLY_MS || speedMisses > 0 || now - lastSpeed > FRESH_SPEED_MS) return null
        val isFull = now - lastCandidate >= CANDIDATE_EVERY_MS
        // As long as rpm and current keep up and the adapter loses nothing, one that nobody ever asked goes out after every speed.
        val keepsUp = now - lostAt >= RELIABLE_AFTER_MS && fast.all { it.isSpeed || waited(it, now) <= KEEPS_UP }
        if (!isFull && !keepsUp) return null
        val due = untried.filter { mayAsk(it) && waited(it, now) >= 1 }
        val (long, short) = due.partition { schedules.getValue(it).isLong }
        val next = due.firstOrNull { it.onlyStandingStill } // Its chances are rare.
            ?: (if (now - lastLong >= LONG_EVERY_MS) nextLong(long, now) else null)
            ?: if (isFull) leastTried(short) ?: short.maxByOrNull { waited(it, now) } else leastTried(short.filter { candidates.of(it).tries == 0 })
        if (next != null) lastCandidate = now
        return next
    }

    private fun nextLong(due: List<Request>, now: Long): Request? {
        val proven = due.filter { isProven(it) && waited(it, now) >= OVERDUE }.maxByOrNull { waited(it, now) }
        val open = leastTried(due)
        val next = (if (longTurnIsProven) proven ?: open else open ?: proven) ?: return null
        longTurnIsProven = next == open
        lastLong = now
        return next
    }

    private fun leastTried(requests: List<Request>): Request? {
        val mute = muteEcus()
        return requests.filterNot(::isProven)
            .minWithOrNull(compareBy({ candidates.of(it).tries }, { it != airFlow }, { it.tier != Tier.medium && ecu(it) in mute }, { it.tier }))
    }

    private fun ecu(request: Request) = "$request".substringBeforeLast(' ')

    /** Those that said nothing at all to a few different questions. Most likely this car doesn't have them, so the rest of their questions can wait. */
    private fun muteEcus(): Set<String> = untried.groupBy(::ecu).filterValues { requests ->
        val trials = requests.map(candidates::of)
        trials.none { it.hasSpoken } && trials.count { it.silent > 0 } >= MUTE_AFTER
    }.keys

    /** A proven candidate that fits in before the next fast request. The medium ones first: those are on the screens. */
    private fun filler(now: Long): Request? {
        if (speedMisses > 0) return null
        val free = fast.minOf { (schedules.getValue(it).lastRun ?: return null) + it.tier.intervalMs } - now
        val fitting = untried.filter { schedules.getValue(it).costMs + SPARE_MS <= free && isProven(it) && mayAsk(it) }
        return longestWaiting(fitting.filter { it.tier == Tier.medium }, now) ?: longestWaiting(fitting, now)
    }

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
        val schedule = schedules.getValue(request)
        val base = when {
            request in FaultCodes.requests -> if (schedule.failures > 0) FAULT_CODES_RETRY_MS else FAULT_CODES_EVERY_MS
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

    /** More than one only behind 750, from [batch]. */
    private fun ask(requests: List<Request>) {
        val start = clock.mono()
        val wall = clock.wall()
        val before = requests.map { schedules.getValue(it).lastRun }
        for (request in requests) schedules.getValue(request).lastRun = start
        if (requests.first().isSpeed && stillSince != null) standingRounds++
        var asked = 0
        try {
            when (val ask = requests.first().ask) {
                is Ask.Query -> if (requests.size == 1) query(requests.first(), ask) else {
                    unproven += requests
                    val replies = mutableListOf<ElmReply>()
                    try {
                        session.requestBehind750(ask.subAddress!!, requests.map { (it.ask as Ask.Query).command }) { replies += it }
                    } finally {
                        asked = replies.size
                        requests.zip(replies) { request, reply -> remember(request, request.ask as Ask.Query, reply, wall) }
                        takeLate()
                        val ts = clock.wall()
                        requests.zip(replies) { request, reply -> answered(request, request.ask as Ask.Query, reply, ts) }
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
            if (requests.size == 1) first.costMs = learned(first.costMs, took)
            else {
                if (asked > 1) followUpMs += ((took - first.costMs) / (asked - 1) - followUpMs) / 4
                // The batch ended early, so the rest is still due.
                for (i in asked.coerceAtLeast(1)..requests.lastIndex) schedules.getValue(requests[i]).lastRun = before[i]
            }
        }
    }

    /** Rises at once and falls slowly. */
    private fun learned(known: Long, took: Long) = maxOf(took, known - (known - took) / 4)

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
            val isInTime = Decoder.answer(ask, reply.lines).let { it is Answer.Data || it is Answer.Refused }
            deaf = if (isInTime) 0 else deaf + 1
            if (!isInTime) {
                missedKnown = true
                lostAt = clock.mono()
            }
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
            schedule.hasAnswered = true
            if (request in FaultCodes.requests) faults(now, request, data)
            // Never back in time, and nothing that's no news any more.
            else if (question.ts > schedule.readAt && now - question.ts <= MAX_LATE_MS) {
                took(request, data, question.ts)
                show(splits.release(), question.ts, request)
            }
        }
    }

    private fun isKnown(request: Request) = !request.isCandidate && schedules.getValue(request).hasAnswered

    private fun took(request: Request, data: Answer.Data, ts: Long) {
        schedules.getValue(request).readAt = ts
        val readings = decode(request, data.bytes)
        if (request.isSpeed) speed(readings.singleOrNull()?.num)
        readings.find { it.key == "rpm" }?.num?.let { rpm = it }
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
                schedule.hasAnswered = true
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
        if (codes != null) events.readings(ts, Tier.once, listOf(Reading(FAULT_CODES, text = codes)))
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
            for ((request, schedule) in schedules) {
                schedule.failures = 0
                if (!request.isSpeed) schedule.lastRun = null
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
        const val FAULT_CODES = "fault_codes"
        const val FAULT_CODES_EVERY_MS = 600_000L
        const val FAULT_CODES_RETRY_MS = 60_000L
        /** After every second speed, so about every two seconds. At exactly 2,000, half of them would slip to the third. */
        const val CANDIDATE_EVERY_MS = 1_500L
        const val CANDIDATE_QUICKLY_MS = 800L

        /** In intervals: how late rpm and current may be for that. */
        const val KEEPS_UP = 1.2

        const val RELIABLE_AFTER_MS = 60_000L

        /** Different questions to one ECU. */
        const val MUTE_AFTER = 3
        const val CANDIDATE_RETRY_MS = 120_000L

        /** A guess for a request that wasn't asked in this session yet. */
        const val FIRST_COST_MS = 250L
        const val FIRST_COST_BEHIND_750_MS = 550L

        /** Room for an answer that takes longer than the last ones. */
        const val SPARE_MS = 40L

        /** The fast requests leave a gap of about this much in every second. */
        const val LONG_MS = 350L

        /** Keeps rpm and current fresh: `PaceTest`. */
        const val LONG_EVERY_MS = 5_000L

        const val FIRST_FOLLOW_UP_MS = 170L

        /** Short enough for a stop at the curb, too long for a crawl in a queue. */
        const val STANDING_AFTER_MS = 5_000L

        /** In intervals. */
        const val OVERDUE = 1.5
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
