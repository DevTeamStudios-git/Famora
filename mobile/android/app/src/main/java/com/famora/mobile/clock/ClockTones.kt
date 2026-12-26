package com.famora.mobile.clock

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sign
import kotlin.math.sin
import kotlin.math.sqrt
import kotlin.math.tanh

/**
 * What alarms sound like: the twin of sounds.ts and codec.ts in
 * src/lib/tools/clock. Both are tested with sound-cases.json. Samples go from
 * -1 to 1. Nothing of Android in here.
 */
object ClockTones {
  const val RATE = 22_050
  const val OWN_SECONDS = 30
  private const val STRENGTH = 0.95

  private enum class Voice(vararg val parts: Pair<Double, Double>) {
    SINE(1.0 to 1.0), WARM(1.0 to 0.6, 2.0 to 0.25, 3.0 to 0.15), BELL(1.0 to 0.5, 2.0 to 0.2, 2.76 to 0.2, 5.4 to 0.1),
    WOOD(1.0 to 0.75, 4.0 to 0.25), SQUARE,
  }
  private class Note(val freq: Int, val ms: Int, val to: Int = freq)
  private class Pattern(val voice: Voice, val fade: Double, val rest: Int, val pause: Int, val notes: List<Note>)
  private fun notes(vararg all: Pair<Int, Int>) = all.map { (freq, ms) -> Note(freq, ms) }
  private val TRILL = List(20) { Note(if (it % 2 == 1) 1250 else 1000, 40) }
  private val PATTERNS = mapOf(
    "digital" to Pattern(Voice.SQUARE, 0.8, 50, 450, notes(880 to 110, 880 to 110, 880 to 110)),
    "classic" to Pattern(Voice.WARM, 0.6, 40, 300, notes(880 to 450, 1100 to 450)),
    "gentle" to Pattern(Voice.WARM, 0.12, 40, 800, notes(523 to 350, 659 to 350, 784 to 500)),
    "loud" to Pattern(Voice.SQUARE, 1.0, 30, 120, notes(1100 to 120, 1100 to 120, 880 to 120, 1100 to 120)),
    "siren" to Pattern(Voice.WARM, 1.0, 0, 0, listOf(Note(700, 600, 1500), Note(1500, 600, 700))),
    "bell" to Pattern(Voice.BELL, 0.03, 0, 200, notes(660 to 1500, 660 to 1500)),
    "chime" to Pattern(Voice.BELL, 0.08, 20, 700, notes(1319 to 350, 1047 to 350, 1175 to 350, 784 to 900)),
    "marimba" to Pattern(Voice.WOOD, 0.05, 10, 500, notes(523 to 180, 659 to 180, 784 to 180, 1047 to 280, 784 to 180, 1047 to 400)),
    "birds" to Pattern(Voice.SINE, 0.5, 15, 700,
      listOf(Note(2600, 90, 3400), Note(3400, 70, 2800), Note(0, 90), Note(2900, 60, 3600), Note(2900, 60, 3600), Note(2900, 60, 3600))),
    "pulse" to Pattern(Voice.WARM, 1.0, 90, 500, notes(740 to 180, 740 to 180)),
    "sunrise" to Pattern(Voice.WARM, 0.2, 20, 700, notes(392 to 300, 494 to 300, 587 to 300, 784 to 800)),
    "telephone" to Pattern(Voice.WARM, 1.0, 0, 1200, TRILL + Note(0, 200) + TRILL),
  )

  /** One round of a built-in sound with the silence after it; the first one for a name nobody knows. */
  fun render(sound: String, rate: Int = RATE): FloatArray {
    val pattern = PATTERNS[sound] ?: PATTERNS.getValue("digital")
    fun frames(ms: Int) = ms * rate / 1000
    val samples = FloatArray(pattern.notes.sumOf { frames(it.ms) + frames(pattern.rest) } + frames(pattern.pause))
    val edge = rate * 0.004
    var start = 0
    for (note in pattern.notes) {
      val length = frames(note.ms)
      if (note.freq > 0) for (i in 0 until length) {
        val turns = i.toDouble() / rate * (note.freq + (note.to - note.freq).toDouble() * i / (2 * length))
        val wave = if (pattern.voice == Voice.SQUARE) { if (turns - floor(turns) < 0.5) 1.0 else -1.0 }
          else pattern.voice.parts.sumOf { (multiple, share) -> share * sin(2 * PI * multiple * turns) }
        // Soft edges, or it clicks.
        samples[start + i] = (STRENGTH * wave * min(1.0, min(i / edge, (length - i) / edge)) * pattern.fade.pow(i.toDouble() / length)).toFloat()
      }
      start += length + frames(pattern.rest)
    }
    return samples
  }

  private val STEPS = intArrayOf(
    7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 73, 80, 88, 97, 107, 118, 130, 143, 157, 173, 190, 209, 230,
    253, 279, 307, 337, 371, 408, 449, 494, 544, 598, 658, 724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066, 2272, 2499, 2749, 3024, 3327,
    3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493, 10442, 11487, 12635, 13899, 15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767)
  private val MOVES = intArrayOf(-1, -1, -1, -1, 2, 4, 6, 8)
  /** Where the wave is after a code of 4 bits (IMA ADPCM). */
  private class Follower {
    var value = 0
    private var index = 0
    val step get() = STEPS[index]
    fun take(code: Int): Int {
      var change = step shr 3
      if (code and 4 != 0) change += step
      if (code and 2 != 0) change += step shr 1
      if (code and 1 != 0) change += step shr 2
      value = (if (code and 8 != 0) value - change else value + change).coerceIn(-32768, 32767)
      index = (index + MOVES[code and 7]).coerceIn(0, STEPS.size - 1)
      return value
    }
  }
  /** Two samples in each byte, the first in the low half. */
  fun encode(samples: FloatArray): ByteArray {
    val bytes = ByteArray(samples.size / 2)
    val wave = Follower()
    for (i in 0 until bytes.size * 2) {
      // Halves go up, as Math.round does on the web.
      var gap = floor(samples[i].coerceIn(-1f, 1f).toDouble() * 32767 + 0.5).toInt() - wave.value
      var step = wave.step
      var code = 0
      if (gap < 0) { code = 8; gap = -gap }
      for (bit in intArrayOf(4, 2, 1)) {
        if (gap >= step) { code = code or bit; gap -= step }
        step = step shr 1
      }
      wave.take(code)
      bytes[i / 2] = (bytes[i / 2].toInt() or (if (i % 2 == 1) code shl 4 else code)).toByte()
    }
    return bytes
  }
  fun decode(bytes: ByteArray): FloatArray {
    val samples = FloatArray(bytes.size * 2)
    val wave = Follower()
    for ((i, byte) in bytes.withIndex()) {
      samples[i * 2] = wave.take(byte.toInt() and 15) / 32768f
      samples[i * 2 + 1] = wave.take(byte.toInt() shr 4 and 15) / 32768f
    }
    return samples
  }

  /** Makes a quiet recording as loud as an alarm has to be; false for silence. */
  fun level(samples: FloatArray, rate: Int = RATE): Boolean {
    var peak = 0.0
    var loudest = 0.0
    for (start in samples.indices step rate) {
      val end = min(samples.size, start + rate)
      var power = 0.0
      for (i in start until end) { val value = samples[i].toDouble(); peak = max(peak, abs(value)); power += value * value }
      loudest = max(loudest, sqrt(power / (end - start)))
    }
    if (peak < 0.002) return false
    val gain = min(20.0, max(0.95 / peak, 0.35 / loudest))
    val edge = min(rate * 0.02, samples.size / 2.0)
    for (i in samples.indices) {
      val wave = samples[i] * gain
      val over = abs(wave) - 0.7
      samples[i] = ((if (over > 0) sign(wave) * (0.7 + 0.25 * tanh(over / 0.25)) else wave) * min(1.0, min(i / edge, (samples.size - i) / edge))).toFloat()
    }
    return true
  }

  /** The same sound at [RATE]; takes the average when there are more samples than needed. */
  fun resample(samples: FloatArray, rate: Int): FloatArray {
    if (rate == RATE || samples.isEmpty()) return samples
    val ratio = rate.toDouble() / RATE
    return FloatArray((samples.size / ratio).toInt()) { i ->
      val from = i * ratio
      val first = from.toInt().coerceAtMost(samples.size - 1)
      if (ratio > 1) {
        val end = ((i + 1) * ratio).toInt().coerceIn(first + 1, samples.size)
        var sum = 0.0
        for (at in first until end) sum += samples[at]
        (sum / (end - first)).toFloat()
      } else {
        val next = samples[min(first + 1, samples.size - 1)]
        (samples[first] + (next - samples[first]) * (from - first)).toFloat()
      }
    }
  }
}
