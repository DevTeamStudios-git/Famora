package com.famora.mobile

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.media.AudioManager
import android.net.Uri
import android.os.UserManager
import android.util.Base64
import com.famora.mobile.clock.ClockAlarms
import com.famora.mobile.clock.ClockImport
import com.famora.mobile.clock.ClockRingService
import com.famora.mobile.clock.ClockStore
import com.famora.mobile.clock.ClockTones
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * Lets scripts/android-clock-test.mjs set alarms and read what happened, in
 * debug builds and from adb only (the manifest asks for a permission just the
 * shell has). Answers with JSON.
 */
class ClockTestReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val store = ClockStore(context)
    intent.getStringExtra("records")?.let { text ->
      val database = ToolDatabase.of(context)
      val given = JSONArray(String(Base64.decode(text, Base64.DEFAULT)))
      store.open(USER, "test-device", "24h", intent.getIntExtra("volume", 80), JSONObject())
      val rows = (0 until given.length()).map { given.getJSONObject(it) }.onEach { row ->
        val was = database.find(USER, row.getString("id"))
        row.put("tool", "clock").put("rev", was?.getLong("rev") ?: 1).put("base", JSONObject.NULL).put("dirty", 0).put("editedAt", System.currentTimeMillis())
        if (was != null) row.put("was", was)
      }
      database.write(USER, JSONArray(rows), null)
      ClockAlarms.tick(context)
    }
    // A file in the app's own folder as an uploaded sound, under the id in "as".
    var read: Any = JSONObject.NULL
    intent.getStringExtra("sound")?.let { name ->
      val id = intent.getStringExtra("as")!!
      read = try {
        val sound = ClockImport.read(context, Uri.fromFile(File(context.filesDir, name)))
        val parts = sound.bytes.toList().chunked(45_000).map { it.toByteArray() }
        fun row(id: String, kind: String, data: JSONObject) = JSONObject().put("id", id).put("tool", "clock").put("kind", kind).put("data", data)
          .put("rev", 1).put("base", JSONObject.NULL).put("dirty", 0).put("editedAt", System.currentTimeMillis())
          .also { row -> ToolDatabase.of(context).find(USER, id)?.let { row.put("was", it) } }
        val ids = parts.indices.map { "${id.dropLast(2)}%02d".format(it + 10) }
        val saved = ToolDatabase.of(context).write(USER, JSONArray(parts.mapIndexed { i, part ->
          row(ids[i], "sound-part", JSONObject().put("data", Base64.encodeToString(part, Base64.NO_WRAP)))
        } + row(id, "sound", JSONObject().put("name", name).put("ms", sound.ms).put("parts", JSONArray(ids)))), null)
        check(saved)
        // A new content under an old id only happens in this test.
        ClockAlarms.tick(context)
        JSONObject().put("ms", sound.ms).put("cut", sound.cut)
          .put("loudest", ClockTones.decode(sound.bytes).maxOf { kotlin.math.abs(it) }.toDouble())
      } catch (refused: ClockImport.Refused) { refused.reason }
    }
    val unlocked = (context.getSystemService(Context.USER_SERVICE) as UserManager).isUserUnlocked
    resultData = JSONObject().put("unlocked", unlocked).put("read", read).put("plan", store.plan).put("snoozed", store.snoozed).put("items", store.items)
      .put("alarmVolume", (context.getSystemService(Context.AUDIO_SERVICE) as AudioManager).getStreamVolume(AudioManager.STREAM_ALARM))
      .put("ownSounds", JSONObject().also { all -> store.ownSounds().forEach { (id, bytes) -> all.put(id, bytes) } })
      .put("ringing", JSONArray(ClockRingService.ringing.map { it.json() }))
      .put("rows", if (unlocked) JSONArray(ToolDatabase.of(context).run { list(USER, "clock", "alarm") + list(USER, "clock", "timer") }) else JSONObject.NULL)
      .toString()
  }
  private companion object { const val USER = "clock-test" }
}
