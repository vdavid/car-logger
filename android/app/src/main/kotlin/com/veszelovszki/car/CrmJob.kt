package com.veszelovszki.car

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import com.veszelovszki.car.core.Store
import kotlin.concurrent.thread

/**
 * Fetches the CRM's copy once after a trip, as soon as Android sees a network. Apart from [UploadJob], so neither waits for
 * the other. It never tries twice: the next trip and the next look at the app do.
 */
class CrmJob : JobService() {
    override fun onStartJob(params: JobParameters): Boolean {
        thread(name = "crm-job") {
            try {
                Car.get(this).crm.refresh(olderThanMs = 0, AppState::mayBeDriving)
            } catch (e: RuntimeException) {
                AppState.log("CRM job: ${e.javaClass.simpleName}")
            }
            jobFinished(params, false)
        }
        return true
    }

    /** A fetch that's cut off keeps the old copy. */
    override fun onStopJob(params: JobParameters) = false

    companion object {
        /** Call it when a session with the car is over. The trip ends five minutes after the car's last answer. */
        fun schedule(context: Context, car: Car) {
            if (!car.crm.isOn) return
            val tripEndsIn = car.store.lastAnswerAt + Store.TRIP_GAP_MS + 1_000 - System.currentTimeMillis()
            val job = JobInfo.Builder(2, ComponentName(context, CrmJob::class.java))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setMinimumLatency(tripEndsIn.coerceIn(0, Store.TRIP_GAP_MS + 1_000))
                .build()
            context.getSystemService(JobScheduler::class.java).schedule(job)
        }
    }
}
