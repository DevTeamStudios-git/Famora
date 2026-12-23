package com.famora.mobile

import android.app.job.JobParameters
import android.app.job.JobService
import android.os.Handler
import android.os.Looper

/** Periodic background update check while automatic updates are enabled. */
class UpdateJobService : JobService() {
  override fun onStartJob(params: JobParameters): Boolean {
    val manager = UpdateManager(applicationContext)
    if (!manager.autoUpdates()) return false
    val main = Handler(Looper.getMainLooper())
    Thread {
      try {
        manager.backgroundCheck()
      } catch (_: Exception) {
      } finally {
        main.post { jobFinished(params, false) }
      }
    }.start()
    return true
  }

  override fun onStopJob(params: JobParameters): Boolean = true
}
