package com.famora.mobile.clock

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Android's alarm, and everything after which it has forgotten it or needs another one. */
class ClockReceiver : BroadcastReceiver() {
  companion object { const val DUE = "com.famora.mobile.clock.DUE" }
  override fun onReceive(context: Context, intent: Intent) =
    ClockAlarms.tick(context.applicationContext, clockWasSet = intent.action == Intent.ACTION_TIME_CHANGED)
}
