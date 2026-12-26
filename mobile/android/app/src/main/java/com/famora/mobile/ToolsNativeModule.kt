package com.famora.mobile

import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.util.Base64
import androidx.core.app.NotificationManagerCompat
import com.facebook.react.bridge.*
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.famora.mobile.clock.ClockAlarms
import com.famora.mobile.clock.ClockImport
import com.famora.mobile.clock.ClockNotices
import com.famora.mobile.clock.ClockRingService
import com.famora.mobile.clock.ClockSounds
import com.famora.mobile.clock.ClockStore
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.Executors

/** The personal tools for the app: their records on this phone, and the alarm clock. Records travel as JSON text. */
class ToolsNativeModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  private val worker = Executors.newSingleThreadExecutor()
  /** Reading a file may take seconds, and saving must not wait for it. */
  private val reader = Executors.newSingleThreadExecutor()
  private val database by lazy { ToolDatabase.of(context) }
  private val preview by lazy { ClockSounds(context) }
  private val changed: () -> Unit = {
    try { context.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java).emit("FamoraToolsChanged", null) } catch (_: Exception) { }
  }
  init { ClockAlarms.onChange = changed }

  override fun getName() = "FamoraTools"
  private fun work(promise: Promise, task: () -> Any?) = worker.execute {
    try { promise.resolve(task().let { if (it is Unit) null else it }) } catch (error: Exception) { promise.reject("TOOLS", "Your change could not be saved on this device.", error) }
  }

  /** Someone is signed in: their alarms ring on this phone from now on. */
  @ReactMethod fun open(user: String, device: String, timeFormat: String, volume: Double, words: String, promise: Promise) = work(promise) {
    val store = ClockStore(context)
    val before = store.user
    store.open(user, device, timeFormat, volume.toInt(), JSONObject(words))
    if (before != null && before != user) database.forget(before)
    ClockNotices.channels(context)
    ClockAlarms.tick(context)
  }
  /** Signed out: nothing of them rings or stays, except what was never sent. */
  @ReactMethod fun leave(promise: Promise) = work(promise) {
    val store = ClockStore(context)
    val user = store.user
    store.clear()
    ClockAlarms.tick(context)
    user?.let { database.forget(it) }
  }

  /** Whose alarms ring on this phone, for opening them without a connection; null after signing out. */
  @ReactMethod fun member(promise: Promise) = work(promise) { ClockStore(context).user }

  @ReactMethod fun list(user: String, tool: String, kind: String, promise: Promise) = work(promise) { JSONArray(database.list(user, tool, kind)).toString() }
  @ReactMethod fun find(user: String, ids: String, promise: Promise) = work(promise) {
    val wanted = JSONArray(ids)
    JSONArray((0 until wanted.length()).mapNotNull { database.find(user, wanted.getString(it)) }).toString()
  }
  /** What waits for the server: { rows, count, cursor }. */
  @ReactMethod fun waiting(user: String, limit: Double, promise: Promise) = work(promise) {
    JSONObject().put("rows", JSONArray(database.waiting(user, limit.toInt()))).put("count", database.count(user)).put("cursor", database.cursor(user)).toString()
  }
  /** See ToolDatabase.write; `cursor` below 0 leaves it as it is. */
  @ReactMethod fun write(user: String, rows: String, cursor: Double, promise: Promise) = work(promise) {
    val list = JSONArray(rows)
    database.write(user, list, cursor.toLong().takeIf { it >= 0 }).also { saved ->
      if (saved && (0 until list.length()).any { list.getJSONObject(it).getString("tool") == "clock" }) ClockAlarms.tick(context)
    }
  }

  /** What Android allows, for the guidance in the app. */
  @ReactMethod fun clockState(promise: Promise) = work(promise) {
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    ClockNotices.channels(context)
    JSONObject()
      .put("notifications", NotificationManagerCompat.from(context).areNotificationsEnabled())
      .put("channel", Build.VERSION.SDK_INT < 26 || manager.getNotificationChannel(ClockNotices.RINGING).importance >= NotificationManager.IMPORTANCE_HIGH)
      .put("exact", ClockAlarms.mayBeExact(context))
      .put("fullScreen", Build.VERSION.SDK_INT < 34 || manager.canUseFullScreenIntent())
      .put("hours24", android.text.format.DateFormat.is24HourFormat(context))
      .toString()
  }
  @ReactMethod fun openClockSetting(name: String, promise: Promise) {
    val app = Uri.fromParts("package", context.packageName, null)
    fun notifications() = if (Build.VERSION.SDK_INT >= 26) Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
      else Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, app)
    val intent = when {
      name == "exact" && Build.VERSION.SDK_INT >= 31 -> Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, app)
      name == "fullScreen" && Build.VERSION.SDK_INT >= 34 -> Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, app)
      name == "channel" && Build.VERSION.SDK_INT >= 26 -> Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
        .putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName).putExtra(Settings.EXTRA_CHANNEL_ID, ClockNotices.RINGING)
      else -> notifications()
    }
    val activity = context.currentActivity ?: run { promise.resolve(null); return }
    try {
      try { activity.startActivity(intent) }
      // Not every phone has every page; the page of the app always exists.
      catch (_: android.content.ActivityNotFoundException) { activity.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, app)) }
      promise.resolve(null)
    } catch (error: Exception) { promise.reject("SETTINGS", "Could not open the phone's settings.", error) }
  }
  /** Lets someone hear a sound while choosing it, as loud as an alarm; an empty name stops it. */
  @ReactMethod fun previewSound(sound: String, volume: Double, promise: Promise) = work(promise) {
    if (sound.isEmpty()) preview.stop() else if (ClockRingService.ringing.isEmpty()) preview.start(sound, false, volume.toInt())
  }
  /** Turns a sound file into our own format: { ms, cut, parts }, each part in base64 of at most [partBytes]. */
  @ReactMethod fun readSound(uri: String, partBytes: Double, promise: Promise) = reader.execute {
    try {
      val sound = ClockImport.read(context, Uri.parse(uri))
      val size = partBytes.toInt()
      val parts = (sound.bytes.indices step size).map { Base64.encodeToString(sound.bytes, it, minOf(size, sound.bytes.size - it), Base64.NO_WRAP) }
      promise.resolve(JSONObject().put("ms", sound.ms).put("cut", sound.cut).put("parts", JSONArray(parts)).toString())
    } catch (error: ClockImport.Refused) { promise.reject(error.reason, "This sound could not be read.", error) }
    catch (error: Throwable) { promise.reject("UNREADABLE", "This sound could not be read.", error) }
  }

  @ReactMethod fun addListener(eventName: String) {}
  @ReactMethod fun removeListeners(count: Int) {}
  override fun invalidate() {
    if (ClockAlarms.onChange === changed) ClockAlarms.onChange = null
    worker.execute { preview.stop() }
    worker.shutdown()
    reader.shutdown()
    super.invalidate()
  }
}
