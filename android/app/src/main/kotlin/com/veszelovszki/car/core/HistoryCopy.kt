package com.veszelovszki.car.core

import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URI
import java.util.concurrent.locks.ReentrantLock
import java.util.zip.GZIPInputStream

/**
 * The history behind Service's battery and fault code pages: the server's record of every drive (docs/architecture.md, "History"), kept for offline, plus
 * what this phone hasn't uploaded yet. An older server doesn't have it, and then it's only what's still on the phone.
 */
class HistoryCopy(
    private val file: File,
    private val baseUrl: String,
    private val token: String,
    private val store: Store,
    private val clock: Clock,
    private val log: (String) -> Unit,
) {
    private val isOn = token.isNotEmpty() && baseUrl.isNotEmpty()

    /** [answer] is the server's. */
    private class Copy(val fetchedAt: Long, val answer: JSONObject)

    /** [plain] is for David, [technical] for the log. */
    private class Problem(val plain: String, val technical: String) : IOException(technical)

    private val oneAtATime = ReentrantLock()
    private val copyOnDisk by lazy { if (isOn) load() else null }
    @Volatile private var fetched: Copy? = null
    private val copy get() = fetched ?: copyOnDisk
    @Volatile private var problem: String? = null

    /** The bridge's `BatteryHistory`. Reads the samples that the server doesn't have, so never on the main thread. */
    fun page(): String {
        val copy = copy
        val drives = LinkedHashMap<String, JSONObject>()
        copy?.answer?.getJSONArray("drives")?.let { for (i in 0 until it.length()) it.getJSONObject(i).let { drive -> drives[drive.getString("id")] = drive } }
        for (drive in store.drivesAbove(copy?.answer?.getLong("through") ?: 0)) {
            val own = DriveHistory.reduce(drive)
            drives[drive.id] = drives[drive.id]?.let { DriveHistory.merge(it, own) } ?: own
        }
        val adapter = sortedMapOf<Long, JSONArray>()
        copy?.answer?.getJSONArray("adapter")?.let { for (i in 0 until it.length()) it.getJSONArray(i).let { row -> adapter[row.getLong(0)] = row } }
        for (reading in store.adapterReadings()) adapter[reading.ts] = reading.json()
        return JSONObject()
            .putOpt("fetchedAt", copy?.fetchedAt)
            .putOpt("problem", problem)
            .put("drives", JSONArray(drives.values.sortedBy { it.getLong("from") }))
            .put("adapter", JSONArray(adapter.values))
            .toString()
    }

    /**
     * Blocks, so call it on a thread that nothing waits for. One try, and none if nothing was uploaded since the last good one. A failure keeps the copy.
     * Returns whether [page] may be another one now.
     */
    fun refresh(): Boolean {
        if (!isOn || !oneAtATime.tryLock()) return false
        try {
            val last = copy?.fetchedAt
            val uploaded = store.lastUpload
            if (problem == null && last != null && last <= clock.wall() && uploaded != null && uploaded < last) return false
            val at = clock.wall()
            problem = try {
                val fresh = Copy(at, readable(fetch()))
                fetched = fresh
                keep(fresh)
                null
            } catch (e: Problem) {
                log("History: ${e.technical}")
                e.plain
            } catch (e: IOException) {
                log("History: ${e.javaClass.simpleName}")
                "Can’t reach the NAS right now."
            }
            return true
        } finally {
            oneAtATime.unlock()
        }
    }

    private fun fetch(): String {
        val connection = URI("$baseUrl/v1/history?device=${store.device}").toURL().openConnection() as HttpURLConnection
        try {
            connection.connectTimeout = 10_000
            connection.readTimeout = 60_000 // The first time after a start, the server counts everything.
            connection.instanceFollowRedirects = false // The token is for this server only.
            connection.useCaches = false
            connection.setRequestProperty("Authorization", "Bearer $token")
            connection.setRequestProperty("Accept-Encoding", "gzip")
            when (val status = connection.responseCode) {
                200 -> {}
                403, 404 -> throw Problem("The NAS doesn’t offer the history yet. It needs an update.", "$status, an older server")
                401 -> throw Problem("The NAS doesn’t accept this app’s key.", "$status")
                else -> throw Problem("The NAS has a problem.", "$status")
            }
            val isZipped = connection.contentEncoding.equals("gzip", ignoreCase = true)
            return connection.inputStream.use { raw ->
                val input = if (isZipped) GZIPInputStream(raw) else raw
                val out = ByteArrayOutputStream()
                val buffer = ByteArray(65_536)
                while (true) {
                    val count = input.read(buffer)
                    if (count < 0) break
                    out.write(buffer, 0, count)
                    // Counts the unpacked bytes, since a small zipped answer can hide a huge one.
                    if (out.size() > MAX_BYTES) throw Problem("The NAS’s answer was too big.", "over $MAX_BYTES bytes")
                }
                out.toByteArray().decodeToString()
            }
        } finally {
            connection.disconnect()
        }
    }

    /** Only what [page] relies on. The page checks the rest itself. */
    private fun readable(answer: String): JSONObject = try {
        JSONObject(answer).also { json ->
            json.getLong("through")
            val drives = json.getJSONArray("drives")
            for (i in 0 until drives.length()) drives.getJSONObject(i).let {
                it.getString("id")
                // Adding it to itself reads every field that a later part of the drive would.
                if (i >= drives.length() - CHECKED) DriveHistory.merge(it, it)
                it.getLong("from")
                it.getLong("to")
            }
            val adapter = json.getJSONArray("adapter")
            for (i in 0 until adapter.length()) adapter.getJSONArray(i).getLong(0)
        }
    } catch (_: JSONException) {
        throw Problem("The app couldn’t read the NAS’s answer.", "unreadable answer")
    } catch (_: StackOverflowError) {
        throw Problem("The app couldn’t read the NAS’s answer.", "unreadable answer")
    }

    /** A crash leaves the old file or the new one, never half of one. */
    private fun keep(copy: Copy) {
        val new = File(file.path + ".new")
        try {
            FileOutputStream(new).use {
                it.write("${copy.fetchedAt}\n${copy.answer}".toByteArray())
                it.fd.sync()
            }
            if (!new.renameTo(file)) throw IOException()
        } catch (e: IOException) { // A full disk. The page still gets it until the app restarts.
            log("History: couldn't store the copy (${e.javaClass.simpleName})")
        }
    }

    private fun load(): Copy? = try {
        if (!file.exists() || file.length() > 2L * MAX_BYTES) null else {
            val (time, answer) = file.readText().split('\n', limit = 2).also { if (it.size < 2) throw IOException() }
            Copy(time.toLongOrNull() ?: throw IOException(), readable(answer))
        }
    } catch (e: IOException) {
        log("History: the copy on the phone is unreadable (${e.javaClass.simpleName})")
        null
    }

    private companion object {
        /** Ten years or so. */
        const val MAX_BYTES = 12_000_000

        /** Only the newest drives can still get longer. */
        const val CHECKED = 40
    }
}
