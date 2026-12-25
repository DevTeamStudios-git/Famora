package com.famora.mobile.clock

import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import org.json.JSONArray
import org.json.JSONObject

/** Rings until someone answers, one alarm after the other, also with the phone locked and the app closed. */
class ClockRingService : Service() {
  companion object {
    private const val RING = "ring"
    const val SNOOZE = "snooze"
    const val STOP = "stop"
    const val SHOW = "show"
    /** It is no longer there. */
    const val DROP = "drop"
    /** What is ringing and what waits behind it. Only changed on the main thread. */
    @Volatile var ringing: List<Ring> = emptyList()
      private set
    /** The open ring screen, told when [ringing] changes. */
    var onRinging: (() -> Unit)? = null

    fun ring(context: Context, rings: List<Ring>) {
      val intent = Intent(context, ClockRingService::class.java).setAction(RING).putExtra("rings", JSONArray(rings.map { it.json() }).toString())
      try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(intent) else context.startService(intent)
      } catch (_: IllegalStateException) {
        // Only where exact alarms are not allowed. Android's own sound is then better than none.
        ClockNotices.showLoud(context, rings.first())
      }
    }
    /** The answer from the ring screen. */
    fun answer(context: Context, action: String, ring: Ring) {
      context.startService(Intent(context, ClockRingService::class.java).setAction(action).putExtra("ring", ring.json().toString()))
    }
  }

  private lateinit var sounds: ClockSounds
  private var wake: PowerManager.WakeLock? = null
  private val handler = Handler(Looper.getMainLooper())
  private var loud: Ring? = null
  private val giveUp = Runnable { ringing.firstOrNull()?.let { ClockNotices.missed(this, it); answered(it) { ring -> ClockAlarms.stop(this, ring) } } }

  override fun onBind(intent: Intent?): IBinder? = null
  override fun onCreate() {
    super.onCreate()
    sounds = ClockSounds(this)
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    // Not in the list when Android showed the alarm without this service.
    val target = intent?.getStringExtra("ring")?.let { Ring.read(JSONObject(it)) }?.let { sent -> ringing.find { it.id == sent.id && it.at == sent.at } ?: sent }
    when (intent?.action) {
      RING -> {
        val more = JSONArray(intent.getStringExtra("rings") ?: "[]")
        ringing = ringing + (0 until more.length()).map { Ring.read(more.getJSONObject(it)) }.filter { ring -> ringing.none { it.id == ring.id && it.at == ring.at } }
        update()
      }
      SNOOZE -> if (target != null) answered(target) { ClockAlarms.snooze(this, it) } else update()
      STOP -> if (target != null) answered(target) { ClockAlarms.stop(this, it) } else update()
      DROP -> if (target != null) answered(target) { } else update()
      else -> update()
    }
    // If Android ends the app while it rings, it starts again with the same alarm.
    return if (ringing.isEmpty()) START_NOT_STICKY else START_REDELIVER_INTENT
  }

  private fun answered(ring: Ring, act: (Ring) -> Unit) {
    ringing = ringing.filter { it !== ring }
    act(ring)
    update()
  }

  private fun update() {
    val ring = ringing.firstOrNull()
    if (ring == null) {
      loud = null
      ClockNotices.cancelRinging(this)
      @Suppress("DEPRECATION")
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) stopForeground(STOP_FOREGROUND_REMOVE) else stopForeground(true)
      stopSelf()
      onRinging?.invoke()
      return
    }
    val notification = ClockNotices.ringing(this, ring)
    try {
      // Android's kind of service for apps that may set exact alarms; unlike others it may start right after a restart.
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
        startForeground(ClockNotices.RINGING_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SYSTEM_EXEMPTED)
      else startForeground(ClockNotices.RINGING_ID, notification)
    } catch (_: IllegalStateException) { ClockNotices.showLoud(this, ring) }
    if (loud !== ring) {
      loud = ring
      if (wake == null) wake = (getSystemService(Context.POWER_SERVICE) as PowerManager).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "famora:alarm")
        .apply { setReferenceCounted(false) }
      wake?.acquire(ClockAlarms.LATE + 60_000)
      sounds.start(ring.sound, ring.vibrate)
      handler.removeCallbacks(giveUp)
      handler.postDelayed(giveUp, ClockAlarms.LATE)
    }
    onRinging?.invoke()
  }

  override fun onDestroy() {
    handler.removeCallbacks(giveUp)
    sounds.stop()
    wake?.release()
    ringing = emptyList()
    onRinging?.invoke()
    super.onDestroy()
  }
}
