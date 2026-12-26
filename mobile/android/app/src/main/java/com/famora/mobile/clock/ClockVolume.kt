package com.famora.mobile.clock

import android.content.Context
import android.media.AudioManager
import kotlin.math.ceil

/**
 * The volume of alarms is the member's own setting: the phone's alarm volume is
 * set to it while something rings and put back afterwards. The old volume is
 * saved, so it also comes back after Android ended the app in the middle: when
 * the next alarm is over, or Famora is opened.
 */
object ClockVolume {
  private val holders = mutableSetOf<Any>()

  @Synchronized fun raise(context: Context, holder: Any, percent: Int) {
    val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    val store = ClockStore(context)
    val wanted = ceil(audio.getStreamMaxVolume(AudioManager.STREAM_ALARM) * percent.coerceIn(10, 100) / 100.0).toInt()
    val now = audio.getStreamVolume(AudioManager.STREAM_ALARM)
    holders += holder
    if (wanted == now) return
    // What we once set and could not put back is not what the member chose.
    val before = store.volumeBefore?.takeIf { it.second == now }?.first ?: now
    store.volumeBefore = before to wanted
    // Refused while "Do not disturb" silences everything; then it stays as it is.
    try { audio.setStreamVolume(AudioManager.STREAM_ALARM, wanted, 0) } catch (_: SecurityException) { store.volumeBefore = null }
  }

  /** Puts it back once nobody needs it, unless someone pressed the volume keys meanwhile. */
  @Synchronized fun release(context: Context, holder: Any? = null) {
    if (holder != null) holders -= holder
    if (holders.isNotEmpty()) return
    val store = ClockStore(context)
    val (before, set) = store.volumeBefore ?: return
    val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    if (before != set && audio.getStreamVolume(AudioManager.STREAM_ALARM) == set) {
      try { audio.setStreamVolume(AudioManager.STREAM_ALARM, before, 0) } catch (_: SecurityException) { return }
      // From Android 17 on this does nothing, and says nothing, while the app is in the background. Then again later.
      if (audio.getStreamVolume(AudioManager.STREAM_ALARM) == set) return
    }
    store.volumeBefore = null
  }
}
