package com.veszelovszki.car.core

import com.veszelovszki.car.Json
import org.json.JSONException
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URI
import java.util.zip.GZIPOutputStream

/**
 * Sends samples to the server: first the ones it never confirmed, then a second time the ones it confirmed at least an
 * hour ago. docs/architecture.md says why twice. Only the answer's status decides, never its `acked_through`.
 */
class Uploader(
    private val store: Store,
    private val baseUrl: String,
    private val token: String,
    private val clock: Clock,
    private val log: (String) -> Unit,
) {
    val isOn = token.isNotEmpty() && baseUrl.isNotEmpty()

    /** Plain words for the UI, null when all is well. */
    @Volatile var error: String? = if (isOn) null else "Uploads are off: this build has no ${if (baseUrl.isEmpty()) "server" else "upload token"}"
        private set

    @Volatile var isSending = false
        private set

    /** [plain] is for David, [technical] for the log. */
    private class Problem(val plain: String, val technical: String)

    private var lastProblem: String? = null

    /** Blocks until everything is sent or something fails. Returns whether it all worked. Safe to repeat at any time. */
    @Synchronized
    fun sendAll(): Boolean {
        if (!isOn) return false
        isSending = true
        val problem = try {
            var problem: Problem? = null
            for (second in listOf(false, true)) {
                while (problem == null) {
                    val batch = fit(if (second) store.confirmedOnce(MAX_SAMPLES, clock.wall()) else store.unconfirmed(MAX_SAMPLES))
                    if (batch.isEmpty()) break
                    problem = send(batch, second)
                }
            }
            problem
        } catch (e: IOException) {
            Problem("Can't reach the NAS. The app keeps trying.", e.toString())
        } catch (e: android.database.SQLException) {
            Problem("The app can't read the stored readings on this phone.", e.toString())
        } finally {
            isSending = false
        }
        if (problem != null && problem.technical != lastProblem) log("Upload: ${problem.technical}")
        lastProblem = problem?.technical
        error = problem?.plain
        return problem == null
    }

    private fun fit(samples: List<Sample>): List<Sample> {
        var bytes = 0
        return samples.takeWhile { sample ->
            bytes += sample.toJson().length + 1 // ASCII only, so characters are bytes.
            bytes <= MAX_BYTES
        }
    }

    /** Returns the problem, if any. */
    private fun send(batch: List<Sample>, second: Boolean): Problem? {
        val (status, answer) = post("""{"device":"${store.device}","samples":[${batch.joinToString(",") { it.toJson() }}]}""")
        when (status) {
            200 -> if (second) store.delete(batch) else store.confirm(batch, clock.wall())
            400, 409 -> {
                val refusal = try { JSONObject(answer) } catch (_: JSONException) { JSONObject() }
                val seq = refusal.optLong("seq", -1)
                val reason = "$status ${refusal.optString("error")}"
                // Without a seq the request itself is wrong, and setting samples aside would only hide that.
                val sample = batch.firstOrNull { it.seq == seq } ?: return Problem(
                    "The NAS refuses the upload, so the app needs a fix. The readings are safe here.", reason,
                )
                store.quarantine(sample, reason, clock.wall())
                log("Upload: set sample $seq aside, the server said $reason")
            }
            401, 403 -> return Problem("The NAS doesn't accept this app's key. The readings are safe here.", "$status")
            else -> return Problem("The NAS has a problem. The app keeps trying.", "$status $answer")
        }
        return null
    }

    private fun post(json: String): Pair<Int, String> {
        val body = ByteArrayOutputStream().also { out -> GZIPOutputStream(out).use { it.write(json.toByteArray()) } }.toByteArray()
        val connection = URI("$baseUrl/v1/samples").toURL().openConnection() as HttpURLConnection
        try {
            connection.requestMethod = "POST"
            connection.connectTimeout = 15_000
            connection.readTimeout = 45_000
            connection.instanceFollowRedirects = false
            connection.useCaches = false
            connection.doOutput = true
            connection.setFixedLengthStreamingMode(body.size)
            connection.setRequestProperty("Authorization", "Bearer $token")
            connection.setRequestProperty("Content-Type", "application/json; charset=utf-8")
            connection.setRequestProperty("Content-Encoding", "gzip")
            connection.outputStream.use { it.write(body) }
            val status = connection.responseCode
            val stream = if (status < 400) connection.inputStream else connection.errorStream
            // Read to the end: an answer cut off halfway is no answer.
            return status to (stream?.use { it.readBytes().decodeToString() } ?: "")
        } finally {
            connection.disconnect()
        }
    }

    private companion object {
        /** Under the server's 5,000 and 4 MB. */
        const val MAX_SAMPLES = 2_000
        const val MAX_BYTES = 3_000_000
    }
}
