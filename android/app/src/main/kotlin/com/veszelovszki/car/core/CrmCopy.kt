package com.veszelovszki.car.core

import com.veszelovszki.car.Json
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URI
import java.util.concurrent.locks.ReentrantLock
import java.util.zip.GZIPInputStream

/**
 * The phone's read-only copy of what the owner's CRM knows about the car: maintenance, the service log, fuelings, and costs.
 * It's private, so its content goes to the page, and an overdue task's name into a notification. Nowhere else: no log line, not even an exception's text, may quote it.
 */
class CrmCopy(
    private val file: File,
    private val baseUrl: String,
    private val token: String,
    private val clock: Clock,
    private val log: (String) -> Unit,
) {
    /** Without both settings, nobody sees that this exists. */
    val isOn = token.isNotEmpty() && baseUrl.isNotEmpty()

    /** The bridge's `Crm`, ready to go into the page. A new object only when something in it changed. Null when it's off. */
    @Volatile var page: String? = null
        private set

    /** The maintenance in the copy, for the dots. Null without a copy. */
    @Volatile var tasks: List<Task>? = null
        private set

    /** The owner's own notes on the maintenance tasks, for the links in them. */
    @Volatile var notes: List<String> = emptyList()
        private set

    /** For the tank, see [refuelsOf]. The same object until the copy changes. As private as the rest: only the page may get what comes of it. */
    @Volatile var refuels: List<Refuel> = emptyList()
        private set

    private class Copy(val fetchedAt: Long, val car: String)

    /** [plain] is for David, [technical] for the log. */
    private class Problem(val plain: String, val technical: String) : IOException(technical)

    /** The car set off while it was fetching. */
    private class Interrupted : IOException()

    private val oneAtATime = ReentrantLock()
    @Volatile private var copy: Copy? = null
    private var failedAt: Long? = null

    init {
        if (isOn) {
            copy = load()
            show(null)
        }
    }

    /**
     * Blocks, so call it on a thread that nothing waits for. One try, and none when the copy is younger than [olderThanMs], the
     * last try failed a moment ago, or somebody may be driving. A failure keeps the copy as it was.
     */
    fun refresh(olderThanMs: Long, mayBeDriving: () -> Boolean) {
        if (!isOn || !oneAtATime.tryLock()) return
        try {
            val age = copy?.let { clock.wall() - it.fetchedAt }
            if (age != null && age in 0 until olderThanMs) return // A copy from the future has the wrong time, so it doesn't count.
            if (failedAt?.let { clock.mono() - it < QUIET_MS } == true || mayBeDriving()) return
            val problem = try {
                val fresh = Copy(clock.wall(), readable(fetch(mayBeDriving)))
                failedAt = null
                copy = fresh
                store(fresh)
            } catch (_: Interrupted) {
                return
            } catch (e: Problem) {
                failedAt = clock.mono()
                e
            } catch (e: IOException) {
                failedAt = clock.mono()
                Problem("Can't reach the CRM right now.", e.javaClass.simpleName) // Its message may hold the address.
            }
            if (problem != null) log("CRM: ${problem.technical}")
            show(problem?.plain)
        } finally {
            oneAtATime.unlock()
        }
    }

    private fun show(problem: String?) {
        val car = copy?.let { JSONObject(it.car) }
        tasks = car?.let(Maintenance::tasks)
        notes = car?.getJSONArray("maintenance")?.objects().orEmpty().mapNotNull { it.opt("how_to") as? String }
        refuels = car?.let { refuelsOf(fuelings(it)) }.orEmpty()
        val about = listOfNotNull(copy?.let { "fetchedAt" to it.fetchedAt }, problem?.let { "problem" to it })
        val fields = Json.obj(*about.toTypedArray())
        page = copy?.let { "${fields.dropLast(1)},\"car\":${it.car}}" } ?: fields
    }

    private fun fuelings(car: JSONObject) = car.getJSONArray("fuelings").objects().map {
        val km = it.optDouble("km").takeIf { km -> km.isFinite() && !it.optBoolean("km_estimated") }
        Fueling(it.getString("on").take(10), km?.toInt(), it.getDouble("liters"))
    }

    private fun fetch(mayBeDriving: () -> Boolean): String {
        val connection = URI("$baseUrl/api/v1/car/phone").toURL().openConnection() as HttpURLConnection
        try {
            connection.connectTimeout = 10_000
            connection.readTimeout = 15_000
            connection.instanceFollowRedirects = false // The token is for this server only.
            connection.useCaches = false
            connection.setRequestProperty("Authorization", "Bearer $token")
            connection.setRequestProperty("Accept", "application/json")
            connection.setRequestProperty("Accept-Encoding", "gzip")
            when (val status = connection.responseCode) {
                200 -> {}
                401, 403 -> throw Problem("The CRM doesn't accept this app's key.", "$status")
                404 -> throw Problem("The CRM has no car to show.", "$status")
                else -> throw Problem("The CRM has a problem.", "$status")
            }
            val isZipped = connection.contentEncoding.equals("gzip", ignoreCase = true)
            return connection.inputStream.use { raw -> readAll(if (isZipped) GZIPInputStream(raw) else raw, mayBeDriving) }
        } finally {
            connection.disconnect()
        }
    }

    /** Counts the unpacked bytes, since a small zipped answer can hide a huge one. */
    private fun readAll(input: InputStream, mayBeDriving: () -> Boolean): String {
        val until = clock.mono() + MAX_MS
        val out = ByteArrayOutputStream()
        val buffer = ByteArray(16_384)
        while (true) {
            if (mayBeDriving()) throw Interrupted()
            if (clock.mono() > until) throw IOException()
            val count = input.read(buffer)
            if (count < 0) return out.toByteArray().decodeToString()
            out.write(buffer, 0, count)
            if (out.size() > MAX_BYTES) throw Problem("The CRM's answer was too big.", "over $MAX_BYTES bytes")
        }
    }

    /**
     * Written again from what was understood: the page takes this as a script, and Android's parser lets anything follow the
     * object. Whatever breaks the contract's promises counts as unreadable. The page checks the optional fields itself.
     */
    private fun readable(answer: String): String = try {
        val car = JSONObject(answer)
        car.getString("generated_at")
        for ((list, fields) in LISTS) car.getJSONArray(list).objects().forEach { item -> fields.forEach(item::getString) }
        car.getJSONArray("fuelings").objects().forEach { it.getDouble("liters") }
        for (list in SUMS) car.getJSONObject("summary").getJSONArray(list).objects()
        car.toString()
    } catch (_: JSONException) {
        throw unreadable()
    } catch (_: StackOverflowError) { // Thousands of brackets inside each other.
        throw unreadable()
    }

    private fun unreadable() = Problem("The app couldn't read the CRM's answer.", "unreadable answer")

    private fun JSONArray.objects() = List(length(), ::getJSONObject)

    /** A crash leaves the old file or the new one, never half of one. Returns what went wrong, if anything. */
    private fun store(copy: Copy): Problem? {
        val new = File(file.path + ".new")
        return try {
            FileOutputStream(new).use {
                it.write("${copy.fetchedAt}\n${copy.car}".toByteArray())
                it.fd.sync()
            }
            if (!new.renameTo(file)) throw IOException()
            null
        } catch (e: IOException) { // A full disk. The page still gets this copy until the app restarts.
            Problem("The phone couldn't keep the latest copy.", "couldn't store the copy (${e.javaClass.simpleName})")
        }
    }

    /** Nothing in here may keep the app from starting. */
    private fun load(): Copy? = try {
        if (!file.exists() || file.length() > 2L * MAX_BYTES) null else {
            val (time, car) = file.readText().split('\n', limit = 2).also { if (it.size < 2) throw unreadable() }
            Copy(time.toLongOrNull() ?: throw unreadable(), readable(car))
        }
    } catch (e: IOException) {
        log("CRM: the copy on the phone is unreadable (${e.javaClass.simpleName})")
        null
    }

    companion object {
        /** When the app gets opened, a younger copy is good enough. */
        const val FRESH_MS = 15 * 60_000L

        /** About 25 times what the server sends today. */
        const val MAX_BYTES = 1_000_000
        private const val MAX_MS = 60_000L
        private const val QUIET_MS = 60_000L

        private val LISTS = mapOf("maintenance" to listOf("name", "state", "tone"), "service" to listOf("on", "category"), "fuelings" to listOf("on"))
        private val SUMS = listOf("per_km", "categories", "years")
    }
}
