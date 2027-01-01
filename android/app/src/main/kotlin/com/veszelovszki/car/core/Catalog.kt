package com.veszelovszki.car.core

import com.veszelovszki.car.elm.CommandGate
import com.veszelovszki.car.elm.ElmSession
import com.veszelovszki.car.elm.GateResult
import org.json.JSONObject

/** The names are the catalog's and the UI's words. */
@Suppress("EnumEntryName")
enum class Tier(val intervalMs: Long) { fast(1_000), quick(2_000), medium(10_000), slow(60_000), once(300_000) }

@Suppress("EnumEntryName")
enum class Status { standard, verified, tried, candidate }

data class Signal(
    val key: String,
    val bitOffset: Int,
    val bitLength: Int,
    val signed: Boolean,
    val mul: Double,
    val div: Double,
    val add: Double,
    val min: Double? = null,
    val max: Double? = null,
    val map: Map<Long, String> = emptyMap(),
    val nullRaw: Long? = null,
    /** The whole answer as hex text, for one we can't surely read. The numbers above don't count then. */
    val raw: Boolean = false,
    /**
     * Service 06 answers with records of nine bytes in no promised order. This picks one by its test ID and its unit's ID, `0B24`,
     * and the bits count from its value: two bytes each for the value, the minimum, and the maximum.
     */
    val record: String? = null,
    /** For a code that stands for two things. */
    val split: Split? = null,
    /** False for a value that's only shown: the raw answer next to it has it already, and that one is kept. */
    val isStored: Boolean = true,
    /** For one value whose bits don't stand next to each other: which ones, the highest first. [bitOffset] and [bitLength] say nothing then. */
    val bits: List<Int>? = null,
    /** For people, on the page's All readings. */
    val name: String = key,
    val unit: String? = null,
)

sealed interface Ask {
    /** [subAddress] picks one of the ECUs that share header 750. */
    data class Query(val header: String, val command: String, val subAddress: String? = null) : Ask
    data class Listen(val canId: String) : Ask
}

/**
 * The answer to one that [isPersonal] could identify the car or its keys. It's stored, and stays out of every log. One that [isOnlyWatched] gets asked only while the open
 * screen shows it: it takes long, and nobody needs it later.
 */
data class Request(
    val ask: Ask, val tier: Tier, val status: Status, val signals: List<Signal>, val isPersonal: Boolean = false, val isOnlyWatched: Boolean = false,
) {
    val isSpeed get() = ask == SPEED

    /** Not known to work on this car, so [Candidates] keeps the books on it. */
    val isCandidate = status == Status.candidate && ask is Ask.Query

    /** The airbag computer is left alone on the road, however harmless the question. [Poller] waits until the car stands. */
    val onlyStandingStill = ask is Ask.Query && ask.header == AIRBAGS

    /** Reads the result of one of the car's own tests. [Poller] waits for a warm engine, since most of them run only then. */
    val isSelfTest = ask is Ask.Query && ask.command.startsWith("06")

    /** Also its name in the database, so it has to stay the same. */
    override fun toString() = when (ask) {
        is Ask.Query -> ask.header + (ask.subAddress?.let { "/$it" } ?: "") + " " + ask.command
        is Ask.Listen -> "listen ${ask.canId}"
    }

    companion object {
        /** The one request everything else waits for: it says that the adapter and the car are fine. */
        val SPEED = Ask.Query("7E0", "010D")
        const val AIRBAGS = "780"
    }
}

data class Catalog(val requests: List<Request>) {
    val speed = requests.single { it.isSpeed }

    /** Requests by name, `7E0 2128`, whose answers may be logged. */
    val plain = requests.filterNot { it.isPersonal }.mapTo(HashSet()) { "$it" }

    /** Who the app may ask behind header 750. */
    val subAddresses = requests.mapNotNullTo(HashSet()) { (it.ask as? Ask.Query)?.subAddress }

    companion object {
        private val header = Regex("7[0-9A-F]{2}")
        private val canId = Regex("[0-9A-F]{3}")
        private val key = Regex("[a-z0-9_]{1,64}")
        private val record = Regex("[0-9A-F]{4}")

        /**
         * Throws on anything it doesn't understand: a catalog problem should fail a test, never a reading. [private] is the
         * optional second catalog (catalog/CLAUDE.md), whose candidates are raw. A request that both have is taken from [json].
         */
        fun parse(json: String, private: String? = null): Catalog {
            val public = requests(json)
            val more = private?.let(::requests).orEmpty()
            for (request in more) {
                require(request.ask is Ask.Query && request.tier != Tier.fast) { "$request: the private catalog holds only questions, and none of them fast" }
                require(!request.isCandidate || request.signals.all { it.raw }) { "$request: a candidate in the private catalog is raw" }
            }
            val known = public.mapTo(HashSet()) { it.ask }
            val catalog = Catalog(public + more.filter { known.add(it.ask) })
            val keys = catalog.requests.flatMap { it.signals }.map { it.key }
            require(keys.size == keys.toSet().size) { "a signal key appears twice" }
            require(catalog.speed.status == Status.standard && catalog.speed.signals.single().key == "speed_kmh") {
                "the speed request must hold speed_kmh and nothing else"
            }
            for (signal in catalog.requests.flatMap { it.signals }) signal.split?.let { split ->
                val by = catalog.requests.flatMap { it.signals }.find { it.key == split.by }
                require(split.text in signal.map.values && by != null && by.key != signal.key && split.says in by.map.values) { "${signal.key}: a split that can't work" }
            }
            return catalog
        }

        private fun requests(json: String): List<Request> {
            val root = JSONObject(json)
            require(root.getInt("version") == 1) { "unknown catalog version" }
            val requests = root.getJSONArray("requests")
            return List(requests.length()) { request(requests.getJSONObject(it)) }
        }

        private fun request(json: JSONObject): Request {
            val ask = if (json.has("listen")) {
                require(!json.has("header") && !json.has("command")) { "a request either asks or listens" }
                Ask.Listen(json.getString("listen").also { require(canId.matches(it)) { "bad CAN ID $it" } })
            } else {
                val subAddress = if (json.has("sub_address")) json.getString("sub_address") else null
                Ask.Query(json.getString("header"), json.getString("command"), subAddress).also {
                    require(header.matches(it.header)) { "bad header ${it.header}" }
                    require((it.header == "750") == (subAddress != null)) { "750, and only that, needs a sub-address" }
                    require(subAddress == null || ElmSession.fitsBehind750(subAddress, it.command)) { "$subAddress ${it.command} can't go behind 750" }
                    require(it.header != Request.AIRBAGS || it.command.startsWith("21")) { "the airbag computer takes only service 21, not ${it.command}" }
                    require(!it.command.startsWith("AT") && CommandGate.check(it.command) == GateResult.Allowed(it.command)) {
                        "the gate refuses ${it.command}"
                    }
                }
            }
            val status = Status.valueOf(json.getString("status"))
            val isStandard = ask is Ask.Query && ask.command.startsWith("01")
            require(if (isStandard) status == Status.standard || status == Status.candidate else status != Status.standard) {
                "$ask can't be $status"
            }
            val array = json.getJSONArray("signals")
            val signals = List(array.length()) { signal(array.getJSONObject(it)) }
            require(signals.all { it.isStored } || signals.any { it.raw }) { "$ask: a value that isn't stored needs the raw answer next to it" }
            val isSelfTest = ask is Ask.Query && ask.command.startsWith("06")
            require(signals.all { it.raw || (it.record != null) == isSelfTest }) { "$ask: service 06, and only that, needs a record" }
            val isOnlyWatched = json.optBoolean("only_watched")
            require(!isOnlyWatched || status != Status.candidate && signals.any { !it.raw }) { "$ask: only what a screen can show waits for one" }
            return Request(ask, Tier.valueOf(json.getString("tier")), status, signals, isPersonal = json.optBoolean("personal"), isOnlyWatched)
        }

        private fun signal(json: JSONObject): Signal {
            if (json.optBoolean("raw")) {
                val name = json.getString("key").also { require(key.matches(it)) { "bad key $it" } }
                return Signal(name, 0, 1, signed = false, mul = 1.0, div = 1.0, add = 0.0, raw = true, name = json.optString("name", name))
            }
            val map = json.optJSONObject("map")
            val bits = json.optJSONArray("bits")?.let { bits -> List(bits.length()) { bits.getInt(it) } }
            require(bits == null || bits.size in 2..32 && bits.toSet().size == bits.size && bits.all { it >= 0 }) { "bad bits $bits" }
            require(bits == null || !json.has("bit_offset") && !json.has("bit_length")) { "bits stand in for bit_offset and bit_length" }
            return Signal(
                key = json.getString("key").also { require(key.matches(it)) { "bad key $it" } },
                bitOffset = bits?.min() ?: json.getInt("bit_offset").also { require(it >= 0) },
                bitLength = bits?.size ?: json.getInt("bit_length").also { require(it in 1..32) },
                bits = bits,
                signed = json.getBoolean("signed"),
                mul = json.getDouble("mul"),
                div = json.getDouble("div").also { require(it != 0.0) },
                add = json.getDouble("add"),
                min = if (json.has("min")) json.getDouble("min") else null,
                max = if (json.has("max")) json.getDouble("max") else null,
                map = map?.keys()?.asSequence()?.associate { it.toLong() to map.getString(it) } ?: emptyMap(),
                nullRaw = if (json.has("null_raw")) json.getLong("null_raw") else null,
                record = if (json.has("record")) json.getString("record").also { require(record.matches(it)) { "bad record $it" } } else null,
                split = json.optJSONObject("split")?.let {
                    Split(it.getString("text"), it.getString("standing"), it.getString("otherwise"), it.getString("by"), it.getString("says"))
                },
                isStored = json.optBoolean("stored", true),
                name = json.optString("name", json.getString("key")),
                unit = json.optString("unit").ifEmpty { null },
            )
        }
    }
}
