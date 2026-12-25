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
import kotlin.math.PI
import kotlin.math.pow
import kotlin.math.sin

/** The noise and the buzz of an alarm, over and over until it is stopped. */
class ClockSounds(private val context: Context) {
  private var track: AudioTrack? = null
  private var focus: AudioFocusRequest? = null
  private val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
  @Suppress("DEPRECATION")
  private val vibrator = context.getSystemService(Context.VIBRATOR_SERVICE) as Vibrator

  private enum class Wave { SINE, SQUARE }
  private class Pattern(val wave: Wave, val notes: List<Pair<Int, Int>>, val gap: Int)

  companion object {
    private const val RATE = 22050
    private const val NOTE_GAP = 40
    /** Hertz to milliseconds; the same as src/lib/tools/clock/sounds.ts, which a test compares. */
    private val PATTERNS = mapOf(
      "digital" to Pattern(Wave.SQUARE, listOf(880 to 80, 880 to 80, 880 to 80), gap = 600),
      "classic" to Pattern(Wave.SINE, listOf(440 to 500, 550 to 500), gap = 400),
      "gentle" to Pattern(Wave.SINE, listOf(523 to 250, 659 to 250, 784 to 250), gap = 900),
      "loud" to Pattern(Wave.SQUARE, listOf(1100 to 100, 1100 to 100, 880 to 100, 1100 to 100), gap = 250),
    )
    private val VIBRATION = longArrayOf(0, 500, 300, 500, 900)
    private val ALARM = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM)
      .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()

    private fun frames(ms: Int) = ms * RATE / 1000
    /** One round of a pattern with the silence after it. */
    private fun render(pattern: Pattern): ShortArray {
      val pcm = ShortArray(pattern.notes.sumOf { frames(it.second) + frames(NOTE_GAP) } + frames(pattern.gap))
      var start = 0
      for ((freq, ms) in pattern.notes) {
        val length = frames(ms)
        for (i in 0 until length) {
          val wave = sin(2 * PI * freq * i / RATE)
          val shaped = if (pattern.wave == Wave.SINE) wave else if (wave >= 0) 0.6 else -0.6
          val attack = (i / (RATE * 0.005)).coerceAtMost(1.0)
          pcm[start + i] = (shaped * 0.9 * attack * 0.02.pow(i.toDouble() / length) * Short.MAX_VALUE).toInt().toShort()
        }
        start += length + frames(NOTE_GAP)
      }
      return pcm
    }
  }

  fun start(sound: String, vibrate: Boolean) {
    stop()
    // A phone without a working speaker must still buzz and light up.
    try { play(PATTERNS[sound] ?: PATTERNS.getValue("digital")) } catch (_: Exception) { }
    if (vibrate) try { buzz() } catch (_: Exception) { }
  }

  private fun play(pattern: Pattern) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O)
      focus = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT).setAudioAttributes(ALARM).build()
        .also { audio.requestAudioFocus(it) }
    val pcm = render(pattern)
    track = AudioTrack.Builder().setAudioAttributes(ALARM)
      .setAudioFormat(AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT).setSampleRate(RATE)
        .setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
      .setTransferMode(AudioTrack.MODE_STATIC).setBufferSizeInBytes(pcm.size * 2).build().apply {
        write(pcm, 0, pcm.size)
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

  fun stop() {
    track?.let { try { it.pause(); it.flush() } catch (_: Exception) { }; it.release() }
    track = null
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) focus?.let { audio.abandonAudioFocusRequest(it) }
    focus = null
    vibrator.cancel()
  }
}
