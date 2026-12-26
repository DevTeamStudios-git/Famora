package com.famora.mobile.clock

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test
import java.io.File
import java.util.Base64

/** The phone and the web make the same sounds: one file of samples for both, written by sounds.test.ts. */
class ClockTonesTest {
  private val cases = generateSequence(File("").absoluteFile) { it.parentFile }.map { File(it, "src/lib/tools/clock/sound-cases.json") }.first { it.exists() }
    .let { JSONObject(it.readText()) }
  private fun floats(list: JSONArray) = FloatArray(list.length()) { list.getDouble(it).toFloat() }
  private fun same(name: String, wanted: JSONArray, given: FloatArray, every: Int) {
    for (i in 0 until wanted.length()) assertEquals("$name at ${i * every}", wanted.getDouble(i), given[i * every].toDouble(), 0.0002)
  }

  @Test fun rendersTheSameSounds() {
    val sounds = cases.getJSONObject("sounds")
    assertEquals(12, sounds.length())
    for (name in sounds.keys()) {
      val samples = ClockTones.render(name, 8000)
      assertEquals(name, sounds.getJSONObject(name).getInt("length"), samples.size)
      same(name, sounds.getJSONObject(name).getJSONArray("every97"), samples, 97)
    }
    assertEquals(ClockTones.render("digital").toList(), ClockTones.render("a newer one").toList())
  }
  @Test fun readsAndWritesTheSameFormat() {
    val bytes = Base64.getDecoder().decode(cases.getString("encoded"))
    assertEquals(bytes.toList(), ClockTones.encode(floats(cases.getJSONArray("recording"))).toList())
    same("decoded", cases.getJSONArray("decodedEvery7"), ClockTones.decode(bytes), 7)
  }
  @Test fun levelsTheSame() {
    val samples = floats(cases.getJSONArray("quiet"))
    assertEquals(true, ClockTones.level(samples, 1000))
    same("leveled", cases.getJSONArray("leveledEvery11"), samples, 11)
    assertFalse(ClockTones.level(FloatArray(500)))
  }
  @Test fun changesTheRate() {
    val wave = { rate: Int -> FloatArray(rate) { kotlin.math.sin(2 * Math.PI * 300 * it / rate).toFloat() } }
    for (rate in listOf(8000, 16_000, 44_100, 48_000)) {
      val given = ClockTones.resample(wave(rate), rate)
      assertEquals(ClockTones.RATE.toDouble(), given.size.toDouble(), 1.0)
      val wanted = wave(ClockTones.RATE)
      assertEquals("$rate", 0.0, (0 until given.size - 10).maxOf { kotlin.math.abs(given[it] - wanted[it]) }.toDouble(), 0.12)
    }
    assertEquals(0, ClockTones.resample(FloatArray(0), 8000).size)
  }
}
