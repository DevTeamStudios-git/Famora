package com.famora.mobile.clock

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import android.provider.Settings
import android.text.format.DateFormat
import com.famora.mobile.MainActivity
import com.famora.mobile.ToolDatabase
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/** Something that rings now. */
class Ring(val id: String, val kind: String, val at: Long, val first: Long, val count: Int, val label: String, val sound: String,
  val snooze: Int, val vibrate: Boolean, val challenge: String) {
  fun json(): JSONObject = JSONObject().put("id", id).put("kind", kind).put("at", at).put("first", first).put("count", count).put("label", label)
    .put("sound", sound).put("snooze", snooze).put("vibrate", vibrate).put("challenge", challenge)
  companion object {
    fun read(from: JSONObject) = Ring(from.getString("id"), from.getString("kind"), from.getLong("at"), from.getLong("first"), from.getInt("count"),
      from.getString("label"), from.getString("sound"), from.getInt("snooze"), from.getBoolean("vibrate"), from.getString("challenge"))
  }
}

/**
 * Keeps Android waking the phone for the next alarm or timer. Everything that
 * may change when that is ends in [tick]: a change in the app, a push message,
 * a restart, another time zone, and the alarm itself.
 */
object ClockAlarms {
  /** After this long an alarm is only told as missed; the same as LATE in alarms.ts. */
  const val LATE = 10 * 60_000L
  /** Told when something changed without the app, so its screens can follow. */
  @Volatile var onChange: (() -> Unit)? = null

  private fun manager(context: Context) = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
  fun mayBeExact(context: Context) = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || manager(context).canScheduleExactAlarms()

  @Synchronized fun tick(context: Context, clockWasSet: Boolean = false) {
    // Still raised from before Android ended the app.
    if (ClockRingService.ringing.isEmpty()) ClockVolume.release(context)
    val store = ClockStore(context)
    if (store.user == null) { arm(context, null); silence(context, store); return }
    store.refresh()
    if (clockWasSet) followClock(context, store)
    val now = System.currentTimeMillis()
    val zone = TimeZone.getDefault()

    val due = objects(store.plan).filter { it.getLong("at") <= now }.mapNotNull { ringOf(store, it.getString("id"), it.getLong("at"), zone) }
    if (due.isNotEmpty()) {
      val snoozed = store.snoozed
      val rang = store.rang
      for (ring in due) { snoozed.remove(ring.id); if (ring.kind == "alarm") rang.put(ring.id, now) }
      store.snoozed = snoozed
      store.rang = rang
    }

    val plan = plan(store, now, zone)
    store.plan = JSONArray(plan)
    store.anchors = anchors(context, store, now)
    arm(context, plan.minOfOrNull { it.getLong("at") })

    val (late, ringing) = due.sortedBy { it.at }.partition { now - it.at > LATE }
    for (ring in late) ClockNotices.missed(context, ring)
    if (ringing.isNotEmpty()) ClockRingService.ring(context, ringing)
    silence(context, store)
  }

  /** Stops what rings but was deleted, turned off or stopped in the app meanwhile. */
  private fun silence(context: Context, store: ClockStore) {
    val items = store.items
    for (ring in ClockRingService.ringing) {
      val data = items.optJSONObject(ring.id)?.getJSONObject("data")
      val stands = data != null && if (ring.kind == "timer") data.optLong("endsAt") == ring.at else data.opt("on") == true
      if (!stands) ClockRingService.answer(context, ClockRingService.DROP, ring)
    }
  }

  private fun objects(list: JSONArray) = (0 until list.length()).map { list.getJSONObject(it) }

  /** The ring planned for [at], unless it was changed or turned off meanwhile. */
  private fun ringOf(store: ClockStore, id: String, at: Long, zone: TimeZone): Ring? {
    val item = store.items.optJSONObject(id) ?: return null
    val data = item.getJSONObject("data")
    if (item.getString("kind") == "timer") return if (data.optLong("endsAt") != at) null else Ring(id, "timer", at, at, 0,
      (data.opt("name") as? String).orEmpty().take(60), (data.opt("sound") as? String) ?: "digital", data.optInt("snooze", 5), data.opt("vibrate") != false, "none")
    val alarm = Alarm.read(data)?.takeIf { it.on } ?: return null
    val pause = store.snoozed.optJSONObject(id)?.takeIf { it.getLong("until") == at }
    if (pause == null && ClockTime.nextRing(alarm, at - 1, zone) != at) return null
    return Ring(id, "alarm", at, pause?.getLong("first") ?: at, pause?.getInt("count") ?: 0, alarm.label, alarm.sound, alarm.snooze, alarm.vibrate, alarm.challenge)
  }

  private fun plan(store: ClockStore, now: Long, zone: TimeZone): List<JSONObject> = buildList {
    val items = store.items
    val snoozed = store.snoozed
    val rang = store.rang
    fun add(id: String, at: Long?) { if (at != null && at > now) add(JSONObject().put("id", id).put("at", at)) }
    for (id in items.keys()) {
      val item = items.getJSONObject(id)
      val data = item.getJSONObject("data")
      if (item.getString("kind") == "timer") { if (data.opt("device") == store.device) add(id, data.optLong("endsAt")); continue }
      val alarm = Alarm.read(data)
      if (alarm == null || !alarm.on) { snoozed.remove(id); continue }
      add(id, snoozed.optJSONObject(id)?.getLong("until"))
      // Its day can come a second time in another time zone.
      val again = alarm.repeat == "once" && rang.optLong(id) > alarm.since
      if (!again) add(id, ClockTime.nextRing(alarm, now, zone))
    }
    for (list in listOf(snoozed, rang)) for (id in list.keys().asSequence().toList()) if (!items.has(id)) list.remove(id)
    store.snoozed = snoozed
    store.rang = rang
  }

  private fun boot(context: Context) = Settings.Global.getInt(context.contentResolver, Settings.Global.BOOT_COUNT, 0)
  private fun anchors(context: Context, store: ClockStore, now: Long): JSONObject {
    val before = store.anchors
    val next = JSONObject()
    val items = store.items
    for (id in items.keys()) {
      val item = items.getJSONObject(id)
      val endsAt = item.getJSONObject("data").optLong("endsAt")
      if (item.getString("kind") != "timer" || endsAt <= now) continue
      val known = before.optJSONObject(id)?.takeIf { it.getLong("endsAt") == endsAt && it.getInt("boot") == boot(context) }
      next.put(id, known ?: JSONObject().put("endsAt", endsAt).put("tick", SystemClock.elapsedRealtime() + endsAt - now).put("boot", boot(context)))
    }
    return next
  }
  /** Someone set the clock of the phone: a timer of ten minutes still takes ten minutes. */
  private fun followClock(context: Context, store: ClockStore) {
    val anchors = store.anchors
    for (id in anchors.keys()) {
      val anchor = anchors.getJSONObject(id)
      if (anchor.getInt("boot") != boot(context) || store.items.optJSONObject(id)?.getJSONObject("data")?.optLong("endsAt") != anchor.getLong("endsAt")) continue
      val endsAt = System.currentTimeMillis() + anchor.getLong("tick") - SystemClock.elapsedRealtime()
      if (kotlin.math.abs(endsAt - anchor.getLong("endsAt")) < 1000) continue
      store.editTimer(id, JSONObject().put("endsAt", endsAt))
      store.plan = JSONArray(objects(store.plan).map { if (it.getString("id") == id) it.put("at", endsAt) else it })
    }
    onChange?.invoke()
  }

  private fun arm(context: Context, at: Long?) {
    val fire = PendingIntent.getBroadcast(context, 1, Intent(context, ClockReceiver::class.java).setAction(ClockReceiver.DUE)
      .addFlags(Intent.FLAG_RECEIVER_FOREGROUND), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    if (at == null) { manager(context).cancel(fire); return }
    try {
      // Android never delays this one, and shows the time next to its own alarms.
      if (mayBeExact(context)) { manager(context).setAlarmClock(AlarmManager.AlarmClockInfo(at, openClock(context)), fire); return }
    } catch (_: SecurityException) { } // Taken away this very moment.
    manager(context).setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, fire)
  }
  fun openClock(context: Context): PendingIntent = PendingIntent.getActivity(context, 2,
    Intent(Intent.ACTION_VIEW, Uri.parse("famora://open?link=%2Ftools%2Fclock"), context, MainActivity::class.java)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)

  /** Snoozing is a matter of this phone; the alarm itself stays as it is. */
  @Synchronized fun snooze(context: Context, ring: Ring) {
    if (ring.snooze <= 0) return
    val store = ClockStore(context)
    val length = ring.snooze * 60_000L
    val until = System.currentTimeMillis() + length
    if (ring.kind == "timer") store.editTimer(ring.id, JSONObject().put("endsAt", until).put("left", JSONObject.NULL).put("span", length))
    else store.snoozed = store.snoozed.put(ring.id, JSONObject().put("until", until).put("first", ring.first).put("count", ring.count + 1))
    tick(context)
    onChange?.invoke()
  }
  @Synchronized fun stop(context: Context, ring: Ring) {
    val store = ClockStore(context)
    val data = store.items.optJSONObject(ring.id)?.getJSONObject("data")
    // Unless it was started again in the app meanwhile.
    if (ring.kind == "timer" && data?.optLong("endsAt") == ring.at)
      store.editTimer(ring.id, JSONObject().put("endsAt", JSONObject.NULL).put("left", JSONObject.NULL).put("span", data.opt("duration")))
    tick(context)
    onChange?.invoke()
  }

  /** Alarms made elsewhere, brought by a push message, so they ring here without opening the app. */
  fun receive(context: Context, data: Map<String, String>) {
    val user = ClockStore(context).user
    if (user == null || data["to"] != user) return
    try { if (!ToolDatabase.of(context).receive(user, JSONArray(data["records"] ?: return))) return }
    catch (_: org.json.JSONException) { return }
    tick(context)
    onChange?.invoke()
  }

  fun timeText(context: Context, at: Long): String {
    val full = when (ClockStore(context).timeFormat) { "24h" -> true; "12h" -> false; else -> DateFormat.is24HourFormat(context) }
    return SimpleDateFormat(if (full) "HH:mm" else "h:mm a", Locale.getDefault()).format(Date(at))
  }
}
