package com.famora.mobile.clock

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioTrack
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator

/** The noise and the buzz of an alarm, over and over until it is stopped. */
class ClockSounds(private val context: Context) {
  private var track: AudioTrack? = null
  private var focus: AudioFocusRequest? = null
  private val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
  @Suppress("DEPRECATION")
  private val vibrator = context.getSystemService(Context.VIBRATOR_SERVICE) as Vibrator

  companion object {
    private val VIBRATION = longArrayOf(0, 500, 300, 500, 900)
    private val ALARM = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM)
      .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()
  }

  /** [percent] is of the loudest this phone's alarms can be. */
  fun start(sound: String, vibrate: Boolean, percent: Int = ClockStore(context).volume) {
    stop()
    // A phone without a working speaker must still buzz and light up.
    try {
      ClockVolume.raise(context, this, percent)
      val own = ClockStore(context).ownSound(sound)
      try { play(own?.let { ClockTones.decode(it) } ?: ClockTones.render(sound)) }
      catch (error: Exception) { if (own == null) throw error; quiet(); play(ClockTones.render("digital")) }
    } catch (_: Exception) { }
    if (vibrate) try { buzz() } catch (_: Exception) { }
  }

  private fun play(samples: FloatArray) {
    if (focus == null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O)
      focus = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT).setAudioAttributes(ALARM).build()
        .also { audio.requestAudioFocus(it) }
    val pcm = ShortArray(samples.size) { (samples[it] * Short.MAX_VALUE).toInt().toShort() }
    track = AudioTrack.Builder().setAudioAttributes(ALARM)
      .setAudioFormat(AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT).setSampleRate(ClockTones.RATE)
        .setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
      .setTransferMode(AudioTrack.MODE_STATIC).setBufferSizeInBytes(pcm.size * 2).build().apply {
        check(write(pcm, 0, pcm.size) == pcm.size)
        setLoopPoints(0, pcm.size, -1)
        // Not at full volume into someone's ear.
        if (audio.mode == AudioManager.MODE_IN_CALL || audio.mode == AudioManager.MODE_IN_COMMUNICATION) setVolume(0.15f)
        play()
      }
  }

  @Suppress("DEPRECATION")
  private fun buzz() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) vibrator.vibrate(VibrationEffect.createWaveform(VIBRATION, 0), ALARM)
    else vibrator.vibrate(VIBRATION, 0, ALARM)
  }

  private fun quiet() {
    track?.let { try { it.pause(); it.flush() } catch (_: Exception) { }; it.release() }
    track = null
  }
  fun stop() {
    quiet()
    ClockVolume.release(context, this)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) focus?.let { audio.abandonAudioFocusRequest(it) }
    focus = null
    vibrator.cancel()
  }
}
