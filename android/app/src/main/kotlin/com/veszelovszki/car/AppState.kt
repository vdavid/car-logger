package com.veszelovszki.car

import com.veszelovszki.car.core.Candidates
import com.veszelovszki.car.core.Capture
import com.veszelovszki.car.core.CaptureLog
import com.veszelovszki.car.core.Catalog
import com.veszelovszki.car.core.CrmCopy
import com.veszelovszki.car.core.Discovery
import com.veszelovszki.car.core.JsonLog
import com.veszelovszki.car.core.MapTiles
import com.veszelovszki.car.core.Parking
import com.veszelovszki.car.core.Reading
import com.veszelovszki.car.core.Store
import com.veszelovszki.car.core.Tier
import com.veszelovszki.car.core.Tuner
import com.veszelovszki.car.core.Uploader
import com.veszelovszki.car.elm.ElmSession
import org.json.JSONException
import org.json.JSONObject
import java.time.LocalTime
import java.time.temporal.ChronoUnit

/** The UI's words, with underscores for dashes. */
enum class Phase {
    NO_PERMISSION, BLUETOOTH_OFF, NOT_PAIRED, CONNECTING,

    /** The car is off. */
    ADAPTER_ONLY,

    /** The car is on, and nothing from it gets through. */
    CAR_SILENT, LIVE, STOPPED;


    val word = name.lowercase().replace('_', '-')
}

/** [OFF] means that it's allowed, and Android still doesn't do it. */
enum class AutoStart(val word: String) { ON("on"), OFF("off"), NO_PERMISSION("no-permission") }

/** What the app is up to, readable from the activity, the service, and the debug server. */
object AppState {
    private const val MAX_LOG_LINES = 500
    private const val LEAST_AGE_MS = 2_000L
    private const val MOST_AGE_MS = 60_000L
    private val lines = ArrayDeque<String>()

    data class Link(val phase: Phase, val detail: String?, val since: Long)

    /** [changedAt] is null until the value changed in this run. */
    private class Live(val reading: Reading, val ts: Long, val tier: Tier, val changedAt: Long? = null)

    private val signals = LinkedHashMap<String, Live>()

    @Volatile var link = Link(Phase.STOPPED, null, System.currentTimeMillis())
        private set
    @Volatile var adapter: String? = null
    @Volatile var session: ElmSession? = null

    /** Set once the service or a job opened them. */
    @Volatile var store: Store? = null
    @Volatile var uploader: Uploader? = null
    @Volatile var captures: CaptureLog? = null
    @Volatile var catalog: Catalog? = null
    @Volatile var candidates: Candidates? = null
    @Volatile var tuner: Tuner? = null
    @Volatile var parking: Parking? = null
    @Volatile var discovery: Discovery? = null
    @Volatile var discoveries: JsonLog? = null
    @Volatile var tiles: MapTiles? = null

    /** Private: only the page gets what's in it, through its own message. Never put it in [toJson] or [log]. */
    @Volatile var crm: CrmCopy? = null

    /** Private too, and the page gets it the same way. */
    @Volatile var maintenance: MaintenanceWatch? = null

    /** Whether Android would show a dot on the app's icon. Null until somebody looked. */
    @Volatile var canShowDot: Boolean? = null

    /** The running service's. */
    @Volatile var capture: Capture? = null

    /** Someone tapped Reconnect, and nothing came of it yet. */
    @Volatile var reconnecting = false
        private set

    /** Whether the app starts by itself. Null until Android answered. */
    @Volatile var autoStart: AutoStart? = null

    /** Null until somebody looked. */
    @Volatile var location: LocationAccess? = null

    /** The names of what's paired with the phone, while the settings are open. Private, so only the page gets them. */
    @Volatile var pairedDevices: List<String>? = null

    /**
     * What the page shows right now, by signal, and how old each may get, in ms. The page says so with every change, and the poller asks for those first. Another object
     * with each change.
     */
    @Volatile var showing: Map<String, Long> = emptyMap()
        private set

    /** The page's JSON, `{ "speed_kmh": 3 }`, in seconds. What it can't read shows nothing, so everything goes at its usual pace. */
    fun show(json: String) {
        val wishes = try {
            JSONObject(json).let { wishes -> wishes.keys().asSequence().associateWith { (wishes.getDouble(it) * 1_000).toLong().coerceIn(LEAST_AGE_MS, MOST_AGE_MS) } }
        } catch (e: JSONException) {
            log("Can't read what the page shows: ${e.message}")
            emptyMap()
        }
        if (wishes != showing) showing = wishes
    }

    /** Rises with every change the UI would show. */
    @Volatile var version = 0L
        private set

    val status get() = link.phase.word + (link.detail?.let { ": $it" } ?: "")

    /** The adapter can drop out on the road. A car that's off says so by being silent while the adapter answers. */
    fun mayBeDriving() = when (link.phase) {
        Phase.LIVE, Phase.CAR_SILENT -> true
        Phase.ADAPTER_ONLY -> false
        else -> System.currentTimeMillis() - (store?.lastAnswerAt ?: 0) in 0..Store.TRIP_GAP_MS
    }

    /** [detail] is for David, in plain words. Technical ones go to [log]. */
    @Synchronized
    fun setLink(phase: Phase, detail: String? = null) {
        val old = link
        if (old.phase == phase && old.detail == detail) return
        if (phase != Phase.CONNECTING) reconnecting = false
        link = Link(phase, detail, if (old.phase == phase) old.since else System.currentTimeMillis())
        version++
        log(status)
    }

    @Synchronized
    fun reconnect() {
        setLink(Phase.CONNECTING, "Looking for the adapter.")
        reconnecting = true
        version++
    }

    /** The attempt is over, whatever came of it. */
    @Synchronized
    fun reconnected() {
        if (reconnecting) version++
        reconnecting = false
    }

    /** [ts] moves with every answer, also when the value stays. */
    @Synchronized
    fun show(ts: Long, tier: Tier, readings: List<Reading>) {
        for (reading in readings) {
            val old = signals[reading.key]
            signals[reading.key] = Live(reading, ts, tier, if (old == null || old.reading == reading) old?.changedAt else ts)
        }
        version++
    }

    /** By the last speed the car told. */
    @Synchronized
    fun isMoving() = (signals["speed_kmh"]?.reading?.num ?: 0.0) > 0

    /** A value from an earlier run, with its own [ts]. Never replaces one from this run. */
    @Synchronized
    fun recall(ts: Long, tier: Tier, reading: Reading) {
        if (signals.putIfAbsent(reading.key, Live(reading, ts, tier)) == null) version++
    }

    /** Something outside of here changed that the UI shows. */
    @Synchronized
    fun touch() {
        version++
    }

    /**
     * The bridge's `CarState`. The parking spot is for the page only, so it takes asking for: nothing else may leave with it. The same goes for the fuel, which holds something of the CRM's.
     * [withRaw] is for All readings: a hundred undecoded answers, and when each value last changed.
     */
    fun toJson(now: Long, withSpot: Boolean = false, withRaw: Boolean = false): String {
        // Ahead of this object's lock: the poller holds that one of the mode while it calls [touch].
        val discovered = discovery?.takeIf { withSpot && it.isShown }?.state()
        return toJson(now, withSpot, withRaw, discovered)
    }

    @Synchronized
    private fun toJson(now: Long, withSpot: Boolean, withRaw: Boolean, discovered: Map<String, Any>?): String {
        val store = store
        val uploader = uploader
        val refused = store?.refused ?: 0
        val error = uploader?.error ?: if (refused > 0) "The NAS refused $refused readings. They're kept on the phone." else null
        val trip = store?.trip?.takeIf { link.phase == Phase.LIVE }
        // The tank and the check come from the CRM's fuelings, so they go where the spot goes.
        val fuel = store?.takeIf { withSpot }?.fuel(refuels(), isLive = link.phase == Phase.LIVE)
        return Json.obj(
            "now" to now,
            "link" to present("phase" to link.phase.word, "detail" to link.detail, "since" to link.since, "reconnecting" to reconnecting.takeIf { it }),
            "signals" to signals.filterValues { withRaw || !it.reading.isRaw }.mapValues { (_, live) ->
                present(
                    "num" to live.reading.num, "text" to live.reading.text, "ts" to live.ts, "tier" to live.tier.name,
                    "changed" to live.changedAt?.takeIf { withRaw },
                )
            },
            "upload" to present(
                "pending" to (store?.pending ?: 0), "lastSuccess" to store?.lastUpload, "error" to error,
                "sending" to uploader?.isSending?.takeIf { it },
            ),
            "app" to mapOf("version" to BuildConfig.VERSION_NAME, "built" to BuildConfig.BUILT),
            "settings" to mapOf("keepScreenOn" to Settings.keepScreenOn, "learnDoors" to Settings.learnDoors, "iconDot" to Settings.iconDot, "adapterName" to Settings.adapterName),
            *listOfNotNull(
                autoStart?.let { "autoStart" to it.word },
                canShowDot?.let { "canShowDot" to it },
                location?.let { "location" to it.word },
                discovered?.let { "discovery" to it },
                parking?.parked?.let { parked ->
                    val spot = parked.spot?.takeIf { withSpot }
                    "parked" to present("at" to parked.at, "spot" to spot?.let { mapOf("lat" to it.lat, "lon" to it.lon, "radiusM" to it.radiusM) })
                },
                if (capture?.isOff == true) "learningPaused" to true else null,
                pairedDevices?.takeIf { withSpot }?.let { "pairedDevices" to it },
            ).toTypedArray(),
            *listOfNotNull(trip?.let {
                "trip" to present("id" to it.id, "startedAt" to it.startedAt, "startKm" to it.startKm)
            }, fuel?.let { "fuel" to it }).toTypedArray(),
        )
    }

    /** The bridge's trips. Null until the store is open. */
    fun tripsJson(now: Long): String? = store?.let { store ->
        val factor = store.fuelFactor(refuels())
        Json.array(store.trips().map { it.fields(isRunning = store.isRunning(it, now), factor) })
    }

    private fun refuels() = crm?.refuels.orEmpty()

    /** The contract's optional fields are missing, never null. */
    private fun present(vararg fields: Pair<String, Any?>) = fields.filter { it.second != null }.toMap()

    @Synchronized
    fun log(line: String) {
        if (lines.size == MAX_LOG_LINES) lines.removeFirst()
        lines.addLast("${LocalTime.now().truncatedTo(ChronoUnit.MILLIS)} $line")
    }

    @Synchronized
    fun lastLines(count: Int): List<String> = lines.takeLast(count)
}
