package com.famora.mobile.clock

import android.content.Context
import android.content.SharedPreferences
import android.os.UserManager
import android.util.Base64
import android.util.Log
import com.famora.mobile.ToolDatabase
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * What the clock needs to ring, in the storage that can be read before a phone
 * is unlocked for the first time after a restart. Many phones restart at night
 * by themselves, and nobody unlocks them before the alarm. So only alarms,
 * running timers and own alarm sounds are copied here, nothing else of the member.
 */
class ClockStore(private val context: Context) {
  private companion object { const val MOST_PARTS = 8 }
  private val open = context.createDeviceProtectedStorageContext()
  private val sounds get() = File(open.filesDir, "clock-sounds")
  private val prefs = open.getSharedPreferences("famora.clock", Context.MODE_PRIVATE)
  private val unlocked get() = (context.getSystemService(Context.USER_SERVICE) as UserManager).isUserUnlocked

  /** Whose alarms ring on this phone; null after signing out. */
  val user get() = prefs.getString("user", null)
  /** This installation: a timer only rings on the device that started it. */
  val device get() = prefs.getString("device", null)
  /** Words in the member's language, by the keys in mobile/src/clock/native.ts. */
  fun word(key: String, fallback: String) = JSONObject(prefs.getString("words", null) ?: "{}").optString(key).ifEmpty { fallback }
  val timeFormat get() = prefs.getString("timeFormat", "auto")

  /** How loud alarms are, in percent; the default is that of clock.volume in clock-settings.ts. */
  val volume get() = prefs.getInt("volume", 80)
  /** The phone's alarm volume from before we changed it, and what we made it. */
  var volumeBefore: Pair<Int, Int>?
    get() = prefs.getString("volumeBefore", null)?.split(" ")?.let { it[0].toInt() to it[1].toInt() }
    set(value) { prefs.edit().putString("volumeBefore", value?.let { "${it.first} ${it.second}" }).commit() }

  fun open(user: String, device: String, timeFormat: String, volume: Int, words: JSONObject) {
    val same = this.user == user
    if (!same) sounds.deleteRecursively()
    prefs.edit().apply { if (!same) forget() }.putString("user", user).putString("device", device)
      .putString("timeFormat", timeFormat).putInt("volume", volume).putString("words", words.toString()).commit()
  }
  /** The phone's own volume still has to be put back. */
  private fun SharedPreferences.Editor.forget() = prefs.getString("volumeBefore", null).let { clear().putString("volumeBefore", it) }
  fun clear() { prefs.edit().forget().commit(); sounds.deleteRecursively() }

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
    keepSounds(database, user)
  }

  /** "own:" and an id, as in sounds.ts. Only such a name ever becomes a file. */
  private val ownName = Regex("own:([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})")
  /** An uploaded sound; null for a built-in one, or when it is not on this phone. */
  fun ownSound(sound: String): ByteArray? = ownName.matchEntire(sound)?.let { File(sounds, it.groupValues[1]) }
    ?.takeIf { it.exists() }?.let { try { it.readBytes() } catch (_: java.io.IOException) { null } }?.takeIf { it.isNotEmpty() }
  /** The own sounds that can ring here, with their size. */
  fun ownSounds(): Map<String, Long> = sounds.listFiles().orEmpty().associate { it.name to it.length() }
  /** Copies own sounds here once all their parts have arrived; what they contain never changes. */
  private fun keepSounds(database: ToolDatabase, user: String) {
    try {
      val rows = database.list(user, "clock", "sound").associateBy { it.getString("id") }
      for (file in sounds.listFiles().orEmpty()) if (file.name !in rows) file.delete()
      for ((id, row) in rows) {
        val file = File(sounds, id)
        val parts = row.getJSONObject("data").optJSONArray("parts")
        if (file.exists() || !ownName.matches("own:$id") || parts == null || parts.length() !in 1..MOST_PARTS) continue
        val texts = (0 until parts.length()).mapNotNull { database.find(user, parts.optString(it))?.optJSONObject("data")?.opt("data") as? String }
        if (texts.size < parts.length()) continue
        sounds.mkdirs()
        // Whole or not at all, also when the phone goes off right now.
        val half = File(sounds, "$id.part")
        half.outputStream().use { out -> for (text in texts) out.write(Base64.decode(text, Base64.DEFAULT)); out.fd.sync() }
        half.renameTo(file)
      }
    } catch (error: Exception) {
      // The alarms matter more; without the file they ring with a built-in sound.
      Log.w("FamoraClock", "Own sounds could not be copied", error)
    }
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
