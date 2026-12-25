package com.famora.mobile.clock

import android.content.Context
import android.os.UserManager
import com.famora.mobile.ToolDatabase
import org.json.JSONArray
import org.json.JSONObject

/**
 * What the clock needs to ring, in the storage that can be read before a phone
 * is unlocked for the first time after a restart. Many phones restart at night
 * by themselves, and nobody unlocks them before the alarm. So only alarms and
 * running timers are copied here, nothing else of the member.
 */
class ClockStore(private val context: Context) {
  private val prefs = context.createDeviceProtectedStorageContext().getSharedPreferences("famora.clock", Context.MODE_PRIVATE)
  private val unlocked get() = (context.getSystemService(Context.USER_SERVICE) as UserManager).isUserUnlocked

  /** Whose alarms ring on this phone; null after signing out. */
  val user get() = prefs.getString("user", null)
  /** This installation: a timer only rings on the device that started it. */
  val device get() = prefs.getString("device", null)
  /** Words in the member's language, by the keys in mobile/src/clock/native.ts. */
  fun word(key: String, fallback: String) = JSONObject(prefs.getString("words", null) ?: "{}").optString(key).ifEmpty { fallback }
  val timeFormat get() = prefs.getString("timeFormat", "auto")

  fun open(user: String, device: String, timeFormat: String, words: JSONObject) {
    val same = this.user == user
    prefs.edit().apply { if (!same) clear() }.putString("user", user).putString("device", device)
      .putString("timeFormat", timeFormat).putString("words", words.toString()).commit()
  }
  fun clear() { prefs.edit().clear().commit() }

  private fun read(key: String) = JSONObject(prefs.getString(key, null) ?: "{}")
  private fun save(key: String, value: JSONObject) { prefs.edit().putString(key, value.toString()).commit() }

  /** Alarms and running timers of the member: { id: { kind, data } }. */
  var items: JSONObject get() = read("items"); private set(value) = save("items", value)
  /** { id: { until, first, count } } */
  var snoozed: JSONObject get() = read("snoozed"); set(value) = save("snoozed", value)
  /** When each "once" alarm rang here, so it does not ring again after flying west. */
  var rang: JSONObject get() = read("rang"); set(value) = save("rang", value)
  /** What Android was asked to wake the phone for: [{ id, at }]. */
  var plan: JSONArray
    get() = JSONArray(prefs.getString("plan", null) ?: "[]")
    set(value) { prefs.edit().putString("plan", value.toString()).commit() }
  /** Where each timer ends on the clock that nobody can set: { id: { endsAt, tick, boot } }. */
  var anchors: JSONObject get() = read("anchors"); set(value) = save("anchors", value)
  /** Changes to timers made before the phone was unlocked: { id: { field: value } }. */
  private var queued: JSONObject get() = read("queued"); set(value) = save("queued", value)

  /** Brings the copy up to date, once the database can be read. */
  fun refresh() {
    val user = user ?: return
    if (!unlocked) return
    val database = ToolDatabase.of(context)
    val waiting = queued
    for (id in waiting.keys()) database.edit(user, id) { merge(it, waiting.getJSONObject(id)) }
    if (waiting.length() > 0) queued = JSONObject()
    val next = JSONObject()
    for (kind in listOf("alarm", "timer")) for (row in database.list(user, "clock", kind)) {
      val data = row.getJSONObject("data")
      if (kind == "alarm" || !data.isNull("endsAt")) next.put(row.getString("id"), JSONObject().put("kind", kind).put("data", data))
    }
    items = next
  }

  private fun merge(data: JSONObject, fields: JSONObject) = data.apply { for (key in fields.keys()) put(key, fields.get(key)) }
  fun editTimer(id: String, fields: JSONObject) {
    val all = items
    val item = all.optJSONObject(id) ?: return
    merge(item.getJSONObject("data"), fields)
    items = all
    if (unlocked) ToolDatabase.of(context).edit(user ?: return, id) { merge(it, fields) }
    else queued = queued.put(id, merge(queued.optJSONObject(id) ?: JSONObject(), fields))
  }
}
