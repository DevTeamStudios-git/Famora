package com.famora.mobile.clock

import org.json.JSONArray
import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.File
import java.time.Instant
import java.util.TimeZone

/** The phone and the web agree on when an alarm rings: one list of cases for both. */
class ClockTimeTest {
  @Test fun ringsWhenTheWebAppSaysSo() {
    val file = generateSequence(File("").absoluteFile) { it.parentFile }.map { File(it, "src/lib/tools/clock/schedule-cases.json") }.first { it.exists() }
    val cases = JSONArray(file.readText())
    assertEquals(true, cases.length() > 15)
    for (i in 0 until cases.length()) {
      val case = cases.getJSONObject(i)
      val next = Alarm.read(case.getJSONObject("alarm"))
        ?.let { ClockTime.nextRing(it, Instant.parse(case.getString("after")).toEpochMilli(), TimeZone.getTimeZone(case.getString("zone"))) }
      assertEquals(case.getString("name"), if (case.isNull("next")) null else case.getString("next"), next?.let { Instant.ofEpochMilli(it).toString() })
    }
  }
}
