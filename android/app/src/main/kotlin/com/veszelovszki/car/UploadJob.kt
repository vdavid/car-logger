package com.veszelovszki.car

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import kotlin.concurrent.thread

/** Gets the rest of a drive to the server once the service is gone, as soon as Android sees a network. */
class UploadJob : JobService() {
    override fun onStartJob(params: JobParameters): Boolean {
        thread(name = "upload-job") {
            val retry = try {
                val car = Car.get(this)
                val isDone = car.uploader.sendAll()
                // What's uploaded leaves the phone an hour later, so the pages need the server's word on it, also offline.
                if (isDone) {
                    car.history.refresh()
                    car.health.refresh()
                }
                car.uploader.isOn && !isDone
            } catch (e: RuntimeException) {
                AppState.log("Upload job: ${e.message}")
                true
            }
            jobFinished(params, retry)
        }
        return true
    }

    /** The upload may still finish, and repeating it is harmless. */
    override fun onStopJob(params: JobParameters) = true

    companion object {
        fun schedule(context: Context) {
            val job = JobInfo.Builder(1, ComponentName(context, UploadJob::class.java))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setBackoffCriteria(60_000, JobInfo.BACKOFF_POLICY_EXPONENTIAL)
                .setPersisted(true)
                .build()
            context.getSystemService(JobScheduler::class.java).schedule(job)
        }
    }
}
