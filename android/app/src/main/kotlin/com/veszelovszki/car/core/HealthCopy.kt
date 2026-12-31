package com.veszelovszki.car.core

import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * What Service's Health page is made of: the server's facts about every drive (docs/architecture.md, "Health"), kept for offline. Only the server works them out, so what
 * isn't uploaded yet is missing. The car's self-tests are the exception: the phone reads those itself.
 */
class HealthCopy(file: File, baseUrl: String, token: String, store: Store, clock: Clock, log: (String) -> Unit) :
    ServerCopy("Health", file, baseUrl, token, store, clock, log) {
    override val path get() = "/v1/health"
    override val what get() = "the car’s health"

    /** The bridge's `CarHealth`. */
    override fun page(): String {
        val copy = copy
        return start(copy).put("drives", copy?.answer?.getJSONArray("drives") ?: JSONArray()).put("tests", SelfTests.json(store.selfTestAnswers())).toString()
    }

    override fun check(answer: JSONObject) {
        val drives = answer.getJSONArray("drives")
        for (i in 0 until drives.length()) drives.getJSONObject(i)
    }
}
