package com.famora.mobile

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.UserManager
import android.util.Base64
import com.famora.mobile.clock.ClockAlarms
import com.famora.mobile.clock.ClockRingService
import com.famora.mobile.clock.ClockStore
import org.json.JSONArray
import org.json.JSONObject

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
      store.open(USER, "test-device", "24h", JSONObject())
      val rows = (0 until given.length()).map { given.getJSONObject(it) }.onEach { row ->
        val was = database.find(USER, row.getString("id"))
        row.put("tool", "clock").put("rev", was?.getLong("rev") ?: 1).put("base", JSONObject.NULL).put("dirty", 0).put("editedAt", System.currentTimeMillis())
        if (was != null) row.put("was", was)
      }
      database.write(USER, JSONArray(rows), null)
      ClockAlarms.tick(context)
    }
    val unlocked = (context.getSystemService(Context.USER_SERVICE) as UserManager).isUserUnlocked
    resultData = JSONObject().put("unlocked", unlocked).put("plan", store.plan).put("snoozed", store.snoozed).put("items", store.items)
      .put("ringing", JSONArray(ClockRingService.ringing.map { it.json() }))
      .put("rows", if (unlocked) JSONArray(ToolDatabase.of(context).run { list(USER, "clock", "alarm") + list(USER, "clock", "timer") }) else JSONObject.NULL)
      .toString()
  }
  private companion object { const val USER = "clock-test" }
}
