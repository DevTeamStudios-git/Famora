package com.famora.mobile.clock

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build
import androidx.core.app.NotificationCompat
import com.famora.mobile.R

object ClockNotices {
  const val RINGING_ID = 7101
  private const val MISSED_ID = 7102
  /** Silent: the service makes the noise, so the member's own sound is heard. */
  const val RINGING = "famora.clock.ringing"
  /** With the phone's own alarm sound, for when Android does not let the service start. */
  private const val LOUD = "famora.clock.loud"
  private const val MISSED = "famora.clock.missed"

  private fun manager(context: Context) = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
  fun channels(context: Context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val store = ClockStore(context)
    val name = store.word("channel", "Alarms and timers")
    val sound = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build()
    manager(context).createNotificationChannels(listOf(
      NotificationChannel(RINGING, name, NotificationManager.IMPORTANCE_HIGH).apply { setSound(null, null); enableVibration(false) },
      NotificationChannel(LOUD, "$name (2)", NotificationManager.IMPORTANCE_HIGH).apply {
        setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM), sound); enableVibration(true)
      },
      NotificationChannel(MISSED, store.word("missed", "Missed alarm"), NotificationManager.IMPORTANCE_DEFAULT),
    ).onEach { it.lockscreenVisibility = Notification.VISIBILITY_PUBLIC })
  }

  /** The screen of a ringing alarm; Android opens it by itself when the phone is locked. */
  fun screen(context: Context) = Intent(context, ClockRingActivity::class.java)
    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_USER_ACTION)
  fun title(context: Context, ring: Ring): String {
    val store = ClockStore(context)
    return ring.label.ifEmpty { if (ring.kind == "timer") store.word("timer", "Timer") else store.word("alarm", "Alarm") }
  }
  private fun text(context: Context, ring: Ring) =
    if (ring.kind == "timer") ClockStore(context).word("timeUp", "Time is up") else ClockAlarms.timeText(context, ring.first)

  fun ringing(context: Context, ring: Ring, loud: Boolean = false): Notification {
    channels(context)
    val store = ClockStore(context)
    val open = PendingIntent.getActivity(context, 3, screen(context), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    fun act(action: String, code: Int) = PendingIntent.getService(context, code, Intent(context, ClockRingService::class.java).setAction(action)
      .putExtra("ring", ring.json().toString()), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    return NotificationCompat.Builder(context, if (loud) LOUD else RINGING)
      .setSmallIcon(R.drawable.ic_notification).setColor(0xFF0B57D0.toInt())
      .setContentTitle(title(context, ring)).setContentText(text(context, ring))
      .setCategory(NotificationCompat.CATEGORY_ALARM).setPriority(NotificationCompat.PRIORITY_MAX).setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setOngoing(true).setShowWhen(false).setContentIntent(open).setFullScreenIntent(open, true)
      // Android 14 lets people swipe it away while it still rings.
      .setDeleteIntent(act(ClockRingService.SHOW, 13))
      .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
      .apply {
        if (ring.snooze > 0) addAction(0, store.word("snooze", "Snooze {minutes} min").replace("{minutes}", ring.snooze.toString()), act(ClockRingService.SNOOZE, 11))
        // With a challenge it is stopped on its own screen only.
        if (ring.challenge == "none") addAction(0, store.word("stop", "Stop"), act(ClockRingService.STOP, 12))
      }.build().apply { if (loud) flags = flags or Notification.FLAG_INSISTENT }
  }
  fun showLoud(context: Context, ring: Ring) = notify(context, RINGING_ID, ringing(context, ring, loud = true))
  fun cancelRinging(context: Context) = manager(context).cancel(RINGING_ID)

  fun missed(context: Context, ring: Ring) {
    channels(context)
    val store = ClockStore(context)
    notify(context, MISSED_ID, NotificationCompat.Builder(context, MISSED).setSmallIcon(R.drawable.ic_notification).setColor(0xFF0B57D0.toInt())
      .setContentTitle(if (ring.kind == "timer") store.word("timeUp", "Time is up") else store.word("missed", "Missed alarm"))
      .setContentText("${title(context, ring)} · ${ClockAlarms.timeText(context, ring.at)}")
      .setWhen(ring.at).setShowWhen(true).setAutoCancel(true).setCategory(NotificationCompat.CATEGORY_ALARM)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC).setContentIntent(ClockAlarms.openClock(context)).build(), ring.id)
  }
  private fun notify(context: Context, id: Int, notification: Notification, tag: String? = null) =
    try { manager(context).notify(tag, id, notification) } catch (_: SecurityException) { }
}
