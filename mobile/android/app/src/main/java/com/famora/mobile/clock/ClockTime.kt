package com.famora.mobile.clock

import org.json.JSONArray
import org.json.JSONObject
import java.util.Calendar
import java.util.GregorianCalendar
import java.util.TimeZone

/** An alarm as saved by the app; see readAlarm in src/lib/tools/clock/alarms.ts. */
class Alarm(
  val hour: Int, val minute: Int, val label: String, val repeat: String, val days: Set<Int>, val date: String?, val on: Boolean,
  val sound: String, val snooze: Int, val vibrate: Boolean, val challenge: String, val since: Long,
) {
  companion object {
    private fun JSONObject.whole(name: String, range: IntRange): Int? {
      val value = (opt(name) as? Number)?.toDouble() ?: return null
      return value.toInt().takeIf { it.toDouble() == value && it in range }
    }
    fun read(data: JSONObject): Alarm? {
      val days = data.opt("days") as? JSONArray
      return Alarm(
        hour = data.whole("hour", 0..23) ?: return null,
        minute = data.whole("minute", 0..59) ?: return null,
        label = (data.opt("label") as? String).orEmpty().take(60),
        repeat = (data.opt("repeat") as? String)?.takeIf { it in setOf("daily", "weekdays", "weekends", "custom") } ?: "once",
        days = (0 until (days?.length() ?: 0)).mapNotNull { (days?.opt(it) as? Number)?.toInt()?.takeIf { day -> day in 0..6 } }.toSet(),
        date = data.opt("date") as? String,
        on = data.opt("on") == true,
        sound = (data.opt("sound") as? String) ?: "digital",
        snooze = data.whole("snooze", 0..60) ?: 10,
        vibrate = data.opt("vibrate") != false,
        challenge = (data.opt("challenge") as? String) ?: "none",
        since = (data.opt("since") as? Number)?.toLong() ?: 0,
      )
    }
  }
}

/** When an alarm rings: the same rules as alarms.ts and zone.ts, tested with the same schedule-cases.json. */
object ClockTime {
  private const val DAY = 86_400_000L
  private fun utc() = GregorianCalendar(TimeZone.getTimeZone("UTC")).apply { gregorianChange = java.util.Date(Long.MIN_VALUE) }

  /** When a wall time, written as if it were UTC, happens in [zone]. */
  private fun moment(wall: Long, zone: TimeZone): Long {
    val before = zone.getOffset(wall - DAY)
    if (zone.getOffset(wall - before) == before) return wall - before
    val after = zone.getOffset(wall + DAY)
    if (zone.getOffset(wall - after) == after) return wall - after
    return wall - before
  }

  /** Midnight of a day like "2026-12-25", as if in UTC; null when there is no such day. */
  private fun midnight(date: String?): Long? {
    val parts = Regex("""(\d{4})-(\d\d)-(\d\d)""").matchEntire(date ?: return null)?.groupValues?.drop(1)?.map { it.toInt() } ?: return null
    return try {
      utc().apply { clear(); isLenient = false; set(parts[0], parts[1] - 1, parts[2]) }.timeInMillis.takeIf { it >= 0 }
    } catch (_: IllegalArgumentException) { null }
  }

  fun nextRing(alarm: Alarm, after: Long, zone: TimeZone): Long? {
    if (!alarm.on) return null
    fun at(midnight: Long) = moment(midnight + (alarm.hour * 60 + alarm.minute) * 60_000L, zone)
    if (alarm.repeat == "once") return midnight(alarm.date)?.let(::at)?.takeIf { it > after }
    val today = Math.floorDiv(after + zone.getOffset(after), DAY) * DAY
    val calendar = utc()
    for (step in -1L..8L) {
      val day = today + step * DAY
      val weekday = calendar.apply { timeInMillis = day }.get(Calendar.DAY_OF_WEEK) - 1
      val rings = when (alarm.repeat) {
        "daily" -> true
        "weekdays" -> weekday in 1..5
        "weekends" -> weekday == 0 || weekday == 6
        else -> weekday in alarm.days
      }
      if (rings && at(day) > after) return at(day)
    }
    return null
  }
}
