package com.famora.mobile

import android.app.Activity
import android.app.DatePickerDialog
import android.app.DownloadManager
import android.app.TimePickerDialog
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.media.MediaRecorder
import android.net.ConnectivityManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.provider.OpenableColumns
import android.provider.Settings
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.text.format.DateFormat
import android.util.Base64
import com.facebook.react.bridge.*
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.google.firebase.FirebaseApp
import java.io.File
import java.security.KeyStore
import java.security.MessageDigest
import java.security.SecureRandom
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.Executors
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import kotlin.math.PI
import kotlin.math.asin
import kotlin.math.pow
import kotlin.math.sin

/** Device-only capabilities. Auth credentials never leave Android Keystore-backed storage. */
class FamoraNativeModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  private var picker: Promise? = null
  private var filesPicker: Pair<Promise, Long>? = null
  /** Copying and downloading files, off the app's own threads. */
  private val fileExecutor = Executors.newFixedThreadPool(2)
  private var recorder: MediaRecorder? = null
  private var recordingFile: File? = null
  private var recordingStarted: Long = 0
  private val soundExecutor = Executors.newSingleThreadExecutor()
  private val updateExecutor = Executors.newSingleThreadExecutor()
  private val updateListener: (AppUpdateStatus) -> Unit = { status -> emitUpdateState(status) }
  private val updates: UpdateManager by lazy {
    UpdateManager(context).also { UpdateManager.onStateChanged = updateListener }
  }

  companion object {
    private const val STORE = "famora.encrypted"
    private const val ALIAS = "famora.session.v1"
    private const val PICK_FILE = 49371
    private const val PICK_FILES = 49372
    private fun key(): SecretKey {
      val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
      (store.getKey(ALIAS, null) as? SecretKey)?.let { return it }
      return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
        init(KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
          .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
      }.generateKey()
    }
    @Synchronized fun writeSecure(context: Context, name: String, value: String) {
      val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, key()) }
      val encrypted = cipher.doFinal(value.toByteArray(Charsets.UTF_8))
      val stored = Base64.encodeToString(cipher.iv, Base64.NO_WRAP) + ":" + Base64.encodeToString(encrypted, Base64.NO_WRAP)
      check(context.getSharedPreferences(STORE, Context.MODE_PRIVATE).edit().putString(name, stored).commit())
    }
    @Synchronized fun readSecure(context: Context, name: String): String? {
      val stored = context.getSharedPreferences(STORE, Context.MODE_PRIVATE).getString(name, null) ?: return null
      val parts = stored.split(":", limit = 2)
      val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply {
        init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, Base64.decode(parts[0], Base64.NO_WRAP)))
      }
      return String(cipher.doFinal(Base64.decode(parts[1], Base64.NO_WRAP)), Charsets.UTF_8)
    }
    fun createPKCEPair(context: Context): Pair<String, String> {
      val bytes = ByteArray(32).apply { SecureRandom().nextBytes(this) }
      val flags = Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP
      val verifier = Base64.encodeToString(bytes, flags)
      val challenge = Base64.encodeToString(MessageDigest.getInstance("SHA-256").digest(verifier.toByteArray(Charsets.US_ASCII)), flags)
      writeSecure(context, "famora.pkce", verifier)
      return Pair(verifier, challenge)
    }
  }

  init {
    context.addActivityEventListener(object : BaseActivityEventListener() {
      override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode == PICK_FILES) { filesPicked(resultCode, data); return }
        if (requestCode != PICK_FILE) return
        val promise = picker ?: return
        picker = null
        val uri = data?.data
        if (resultCode != Activity.RESULT_OK || uri == null) { promise.resolve(null); return }
        try {
          var name = "attachment"
          var size = 0L
          context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { cursor ->
            if (cursor.moveToFirst()) {
              cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME).takeIf { it >= 0 }?.let { name = cursor.getString(it) ?: name }
              cursor.getColumnIndex(OpenableColumns.SIZE).takeIf { it >= 0 && !cursor.isNull(it) }?.let { size = cursor.getLong(it) }
            }
          }
          if (size > 4 * 1024 * 1024) { promise.reject("FILE_SIZE", "Choose a file smaller than 4 MB."); return }
          // Copy to private cache. Provider read grants can expire when the picker closes.
          val target = File(context.cacheDir, "picked-${System.nanoTime()}-${name.replace(Regex("[^A-Za-z0-9._-]"), "_").takeLast(120)}")
          context.contentResolver.openInputStream(uri)?.use { input ->
            target.outputStream().use { output ->
              val buffer = ByteArray(8192)
              var total = 0L
              while (true) { val count = input.read(buffer); if (count < 0) break; total += count; check(total <= 4 * 1024 * 1024) { "Choose a file smaller than 4 MB." }; output.write(buffer, 0, count) }
            }
          } ?: throw IllegalStateException("Could not open that file.")
          promise.resolve(Arguments.createMap().apply {
            putString("uri", Uri.fromFile(target).toString()); putString("name", name)
            putString("type", context.contentResolver.getType(uri) ?: "application/octet-stream"); putDouble("size", target.length().toDouble())
          })
        } catch (error: Exception) { promise.reject("FILE_PICK", error.message ?: "Could not open that file.") }
      }
    })
  }
  override fun getName() = "FamoraNative"
  @ReactMethod fun getItem(name: String, promise: Promise) { try { promise.resolve(readSecure(context, name)) } catch (error: Exception) { promise.reject("SECURE_READ", "Could not read the saved session.", error) } }
  @ReactMethod fun setItem(name: String, value: String, promise: Promise) { try { writeSecure(context, name, value); promise.resolve(null) } catch (error: Exception) { promise.reject("SECURE_WRITE", "Could not save the session.", error) } }
  @ReactMethod fun removeItem(name: String, promise: Promise) {
    if (context.getSharedPreferences(STORE, Context.MODE_PRIVATE).edit().remove(name).commit()) promise.resolve(null)
    else promise.reject("SECURE_REMOVE", "Could not clear the saved session.")
  }
  @ReactMethod fun createPKCE(promise: Promise) {
    try {
      val (verifier, challenge) = createPKCEPair(context)
      promise.resolve(Arguments.createMap().apply { putString("verifier", verifier); putString("challenge", challenge) })
    } catch (error: Exception) { promise.reject("PKCE", "Could not start secure sign-in.", error) }
  }
  /** Whether this phone can get notifications, and what was chosen for it. */
  @ReactMethod fun pushState(promise: Promise) {
    val choices = PushNotifications.choices(context)
    promise.resolve(Arguments.createMap().apply {
      // Only a build with the family's Firebase configuration has an app here.
      putBoolean("supported", FirebaseApp.getApps(context).isNotEmpty())
      putBoolean("allowed", PushNotifications.allowed(context))
      putBoolean("sound", choices.sound); putBoolean("vibrate", choices.vibrate)
      nullableString(this, "user", choices.user)
    })
  }
  @ReactMethod fun savePush(user: String?, sound: Boolean, vibrate: Boolean, names: ReadableMap, promise: Promise) {
    try {
      PushNotifications.save(context, PushNotifications.Choices(user, sound, vibrate),
        names.toHashMap().mapNotNull { (group, name) -> (name as? String)?.let { group to it } }.toMap())
      promise.resolve(null)
    } catch (error: Exception) { promise.reject("PUSH", "Could not save your notification settings.", error) }
  }
  @ReactMethod fun openNotificationSettings(promise: Promise) {
    val activity = context.currentActivity ?: run { promise.resolve(null); return }
    val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O)
        Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
      else Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null))
    try { activity.startActivity(intent); promise.resolve(null) }
    catch (error: Exception) { promise.reject("SETTINGS", "Could not open the phone's settings.", error) }
  }
  @ReactMethod fun pickFile(promise: Promise) {
    val activity = context.currentActivity ?: run { promise.reject("NO_ACTIVITY", "Open Famora before choosing a file."); return }
    if (picker != null) { promise.reject("PICKER_BUSY", "A file chooser is already open."); return }
    picker = promise
    activity.runOnUiThread {
      try { activity.startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT).apply { addCategory(Intent.CATEGORY_OPENABLE); type = "*/*" }, PICK_FILE) }
      catch (error: Exception) { picker = null; promise.reject("FILE_PICK", "Could not open the file chooser.", error) }
    }
  }
  /** Several documents at once. One over the limit comes back without an address, so the others still work. */
  @ReactMethod fun pickFiles(multiple: Boolean, maxBytes: Double, promise: Promise) {
    val activity = context.currentActivity ?: run { promise.reject("NO_ACTIVITY", "Open Famora before choosing a file."); return }
    if (filesPicker != null) { promise.reject("PICKER_BUSY", "A file chooser is already open."); return }
    filesPicker = Pair(promise, maxBytes.toLong())
    activity.runOnUiThread {
      try {
        activity.startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
          addCategory(Intent.CATEGORY_OPENABLE); type = "*/*"; putExtra(Intent.EXTRA_ALLOW_MULTIPLE, multiple)
        }, PICK_FILES)
      } catch (error: Exception) { filesPicker = null; promise.reject("FILE_PICK", "Could not open the file chooser.", error) }
    }
  }
  private fun filesPicked(resultCode: Int, data: Intent?) {
    val (promise, limit) = filesPicker ?: return
    filesPicker = null
    val clip = data?.clipData
    val uris = if (resultCode != Activity.RESULT_OK) emptyList()
      else if (clip != null) (0 until clip.itemCount).mapNotNull { clip.getItemAt(it).uri }
      else listOfNotNull(data?.data)
    fileExecutor.execute {
      try {
        SharedFiles.removeOld(context)
        val result = Arguments.createArray()
        for (uri in uris) {
          val picked = SharedFiles.keep(context, uri, limit)
          result.pushMap(Arguments.createMap().apply {
            nullableString(this, "uri", picked.file?.let { Uri.fromFile(it).toString() })
            putString("name", picked.name); putDouble("size", picked.size.toDouble())
            nullableString(this, "type", context.contentResolver.getType(uri))
          })
        }
        promise.resolve(result)
      } catch (error: Exception) { promise.reject("FILE_PICK", "Could not open that file.", error) }
    }
  }
  /** Duration, size, pages and a preview picture of a chosen file. */
  @ReactMethod fun describeFile(uri: String, mime: String, promise: Promise) {
    fileExecutor.execute {
      try {
        val found = ChatFiles.describe(context, Uri.parse(uri), mime)
        promise.resolve(Arguments.createMap().apply {
          found.durationMs?.let { putDouble("durationMs", it.toDouble()) }
          found.width?.let { putInt("width", it) }
          found.height?.let { putInt("height", it) }
          found.pages?.let { putInt("pages", it) }
          found.excerpt?.let { putString("excerpt", it) }
          found.poster?.let { putString("posterUri", Uri.fromFile(it).toString()) }
        })
      } catch (error: Exception) { promise.reject("FILE_READ", "Could not read that file.", error) }
    }
  }
  /** Whether sending a lot now may cost the member money. */
  @ReactMethod fun onMobileData(promise: Promise) {
    promise.resolve((context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager).isActiveNetworkMetered)
  }
  /** Hands a file to the app the phone uses for its type, such as a PDF viewer. */
  @ReactMethod fun openFile(url: String, name: String, mime: String, maxBytes: Double, promise: Promise) {
    fileExecutor.execute {
      try {
        SharedFiles.removeOld(context)
        val intent = SharedFiles.viewIntent(context, SharedFiles.download(context, url, name, maxBytes.toLong()), mime)
        val activity = context.currentActivity ?: throw IllegalStateException("Open Famora before opening a file.")
        activity.runOnUiThread {
          try { activity.startActivity(intent); promise.resolve(null) }
          catch (error: ActivityNotFoundException) { promise.reject("NO_APP", "No app can open this file.", error) }
          catch (error: Exception) { promise.reject("FILE_OPEN", "Could not open that file.", error) }
        }
      } catch (error: Exception) { promise.reject("FILE_OPEN", "Could not open that file.", error) }
    }
  }
  @ReactMethod fun readTextFile(url: String, maxBytes: Double, promise: Promise) {
    fileExecutor.execute {
      try { promise.resolve(SharedFiles.readText(url, maxBytes.toLong())) }
      catch (error: Exception) { promise.reject("FILE_READ", "Could not read that file.", error) }
    }
  }
  @ReactMethod fun copyText(text: String, promise: Promise) {
    // Throws for a very long text, which Android cannot hand over.
    try { (context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager).setPrimaryClip(ClipData.newPlainText("Famora", text)); promise.resolve(null) }
    catch (error: Exception) { promise.reject("COPY", "Could not copy.", error) }
  }
  @ReactMethod fun pickDateTime(initialISO: String, promise: Promise) = pick(initialISO, true, promise)
  @ReactMethod fun pickDate(initialISO: String, promise: Promise) = pick(initialISO, false, promise)
  private fun pick(initialISO: String, withTime: Boolean, promise: Promise) {
    val activity = context.currentActivity ?: run { promise.reject("NO_ACTIVITY", "Open Famora before choosing a date."); return }
    val calendar = Calendar.getInstance()
    val format = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply { timeZone = TimeZone.getTimeZone("UTC"); isLenient = false }
    try { format.parse(initialISO)?.let { calendar.time = it } } catch (_: Exception) { }
    val done = { promise.resolve(format.format(calendar.time)) }
    activity.runOnUiThread {
      DatePickerDialog(activity, { _, year, month, day ->
        calendar.set(year, month, day)
        // Noon, so the day stays the same once written in UTC.
        if (!withTime) { calendar.set(Calendar.HOUR_OF_DAY, 12); done() }
        else TimePickerDialog(activity, { _, hour, minute ->
          calendar.set(Calendar.HOUR_OF_DAY, hour); calendar.set(Calendar.MINUTE, minute); calendar.set(Calendar.SECOND, 0); calendar.set(Calendar.MILLISECOND, 0)
          done()
        }, calendar.get(Calendar.HOUR_OF_DAY), calendar.get(Calendar.MINUTE), DateFormat.is24HourFormat(activity)).apply { setOnCancelListener { promise.resolve(null) }; show() }
      }, calendar.get(Calendar.YEAR), calendar.get(Calendar.MONTH), calendar.get(Calendar.DAY_OF_MONTH)).apply { setOnCancelListener { promise.resolve(null) }; show() }
    }
  }
  @ReactMethod fun downloadFile(url: String, name: String, mime: String, promise: Promise) {
    try {
      val uri = Uri.parse(url)
      require(uri.scheme == "https") { "Downloads require a secure HTTPS address." }
      val safeName = name.replace(Regex("[^A-Za-z0-9._ -]"), "_").takeLast(160).ifBlank { "Famora-file" }
      val request = DownloadManager.Request(uri).setTitle(safeName).setMimeType(mime.ifBlank { "application/octet-stream" })
        .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
        .setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, safeName)
      promise.resolve((context.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager).enqueue(request).toDouble())
    } catch (error: Exception) { promise.reject("DOWNLOAD", error.message ?: "Could not download that file.") }
  }
  @Suppress("DEPRECATION")
  @ReactMethod fun startRecording(promise: Promise) {
    try {
      check(recorder == null) { "A recording is already in progress." }
      val file = File(context.cacheDir, "voice-${System.currentTimeMillis()}.m4a")
      val device = MediaRecorder()
      recorder = device; recordingFile = file
      device.apply {
        setAudioSource(MediaRecorder.AudioSource.MIC); setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
        setAudioEncoder(MediaRecorder.AudioEncoder.AAC); setAudioSamplingRate(44100); setAudioEncodingBitRate(96000)
        setOutputFile(file.absolutePath); setMaxDuration(120000); setMaxFileSize(8 * 1024 * 1024)
        prepare(); start()
      }
      recordingStarted = System.currentTimeMillis(); promise.resolve(null)
    } catch (error: Exception) { recorder?.release(); recorder = null; recordingFile?.delete(); recordingFile = null; promise.reject("RECORDING", "Could not record audio. Check microphone permission.", error) }
  }
  @ReactMethod fun stopRecording(promise: Promise) {
    val device = recorder ?: run { promise.resolve(null); return }
    val file = recordingFile
    recorder = null; recordingFile = null
    try {
      device.stop(); device.release()
      if (file == null || !file.exists() || file.length() == 0L) { promise.resolve(null); return }
      promise.resolve(Arguments.createMap().apply { putString("uri", Uri.fromFile(file).toString()); putString("name", file.name); putString("type", "audio/mp4"); putDouble("size", file.length().toDouble()); putDouble("durationMs", (System.currentTimeMillis() - recordingStarted).coerceAtMost(120000).toDouble()) })
    } catch (error: Exception) { device.release(); file?.delete(); promise.reject("RECORDING", "The recording was too short. Please try again.") }
  }
  private class Tone(val freq: Double, val start: Int, val length: Int, val type: String, val gain: Double)

  /**
   * Plays a cue from src/table/cues.ts. System sounds follow the phone's silent
   * mode and never interrupt music, and a cue that fails is simply not heard.
   */
  @ReactMethod fun playTones(tones: ReadableArray) {
    val rate = 22050
    fun samples(ms: Double) = (ms.coerceIn(0.0, 1500.0) * rate / 1000).toInt()
    val list = (0 until minOf(tones.size(), 8)).mapNotNull { index ->
      tones.getMap(index)?.let { map ->
        fun number(key: String, fallback: Double) = if (map.hasKey(key)) map.getDouble(key) else fallback
        Tone(number("freq", 440.0), samples(number("at", 0.0)), samples(number("ms", 80.0)),
          (if (map.hasKey("type")) map.getString("type") else null) ?: "sine", number("gain", 0.12))
      }
    }
    if (list.isEmpty()) return
    soundExecutor.execute {
      var track: AudioTrack? = null
      try {
        val total = list.maxOf { it.start + it.length } + rate / 50
        val mix = DoubleArray(total)
        for (tone in list) for (i in 0 until tone.length) {
          val wave = sin(2 * PI * tone.freq * i / rate)
          val shaped = when (tone.type) { "triangle" -> asin(wave) * 2 / PI; "square" -> if (wave >= 0) 1.0 else -1.0; else -> wave }
          // Fades in over 10 ms, then dies away, so there is no click.
          val attack = (i / (rate * 0.01)).coerceAtMost(1.0)
          mix[tone.start + i] += shaped * tone.gain * 3 * attack * 0.001.pow(i.toDouble() / tone.length)
        }
        val pcm = ShortArray(total) { (mix[it].coerceIn(-1.0, 1.0) * Short.MAX_VALUE).toInt().toShort() }
        val player = AudioTrack.Builder()
          .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
          .setAudioFormat(AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT).setSampleRate(rate)
            .setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
          .setTransferMode(AudioTrack.MODE_STATIC).setBufferSizeInBytes(total * 2).build()
        track = player
        player.write(pcm, 0, total); player.play()
        Thread.sleep(total * 1000L / rate + 60)
      } catch (_: Exception) {
      } finally { track?.release() }
    }
  }
  private fun nullableString(map: WritableMap, key: String, value: String?) {
    if (value == null) map.putNull(key) else map.putString(key, value)
  }

  private fun updateMap(status: AppUpdateStatus): WritableMap = Arguments.createMap().apply {
    putBoolean("supported", status.supported)
    putString("currentVersion", status.currentVersion)
    putDouble("currentVersionCode", status.currentVersionCode.toDouble())
    putBoolean("autoUpdates", status.autoUpdates)
    putString("state", status.state)
    nullableString(this, "latestVersion", status.latestVersion)
    nullableString(this, "releaseNotes", status.releaseNotes)
    nullableString(this, "releaseUrl", status.releaseUrl)
    putDouble("lastCheckedAt", status.lastCheckedAt.toDouble())
    nullableString(this, "error", status.error)
    putInt("progress", status.progress)
    putBoolean("canInstall", status.canInstall)
    putBoolean("pendingRelaunch", status.pendingRelaunch)
    nullableString(this, "pendingRelaunchVersion", status.pendingRelaunchVersion)
    putBoolean("installDeclined", status.installDeclined)
  }

  private fun emitUpdateState(status: AppUpdateStatus) {
    try {
      context.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
        .emit("FamoraUpdateState", updateMap(status))
    } catch (_: Exception) {
    }
  }

  @ReactMethod fun addListener(eventName: String) {}

  @ReactMethod fun removeListeners(count: Int) {}

  @ReactMethod fun getUpdateState(promise: Promise) {
    try {
      promise.resolve(updateMap(updates.currentStatus()))
    } catch (error: Exception) {
      promise.reject("UPDATE_STATE", error.message ?: "Could not read the update status.", error)
    }
  }

  @ReactMethod fun setAutoUpdates(enabled: Boolean, promise: Promise) {
    try {
      promise.resolve(updateMap(updates.setAutoUpdates(enabled)))
    } catch (error: Exception) {
      promise.reject("UPDATE_SETTING", error.message ?: "Could not save the update setting.", error)
    }
  }

  @ReactMethod fun saveUpdateTexts(ready: String, install: String) = updates.saveTexts(ready, install)

  @ReactMethod fun checkForUpdate(auto: Boolean, promise: Promise) {
    updateExecutor.execute {
      try {
        promise.resolve(updateMap(updates.checkForUpdate(auto)))
      } catch (error: Exception) {
        promise.reject("UPDATE_CHECK", error.message ?: "Could not check for updates.", error)
      }
    }
  }

  @ReactMethod fun installUpdate(promise: Promise) {
    updateExecutor.execute {
      try {
        promise.resolve(updateMap(updates.installUpdate()))
      } catch (error: Exception) {
        promise.reject("UPDATE_INSTALL", error.message ?: "Could not install the update.", error)
      }
    }
  }

  @ReactMethod fun clearRelaunchPrompt(promise: Promise) {
    try {
      promise.resolve(updateMap(updates.clearPendingRelaunch()))
    } catch (error: Exception) {
      promise.reject("UPDATE_RELAUNCH", error.message ?: "Could not clear the relaunch prompt.", error)
    }
  }

  @ReactMethod fun openInstallPermissionSettings(promise: Promise) {
    val activity = context.currentActivity
    val launch = Runnable {
      try {
        val intent = if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
          Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}"))
        } else {
          Intent(Settings.ACTION_SECURITY_SETTINGS)
        }
        if (activity != null) activity.startActivity(intent)
        else {
          intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          context.startActivity(intent)
        }
        promise.resolve(true)
      } catch (error: Exception) {
        promise.reject("UPDATE_SETTINGS", error.message ?: "Could not open Android settings.", error)
      }
    }
    if (activity != null) activity.runOnUiThread(launch) else launch.run()
  }

  @ReactMethod fun relaunchApp(promise: Promise) {
    val activity = context.currentActivity
    val launch = Runnable {
      try {
        val intent = context.packageManager.getLaunchIntentForPackage(context.packageName)
          ?: Intent(context, MainActivity::class.java)
        intent.addFlags(
          Intent.FLAG_ACTIVITY_NEW_TASK or
            Intent.FLAG_ACTIVITY_CLEAR_TASK or
            Intent.FLAG_ACTIVITY_CLEAR_TOP,
        )
        context.startActivity(intent)
        promise.resolve(true)
        Handler(Looper.getMainLooper()).postDelayed({
          try {
            activity?.finishAffinity()
            android.os.Process.killProcess(android.os.Process.myPid())
          } catch (_: Exception) {
          }
          Runtime.getRuntime().exit(0)
        }, 250)
      } catch (error: Exception) {
        promise.reject("UPDATE_RELAUNCH", error.message ?: "Could not relaunch Famora.", error)
      }
    }
    if (activity != null) activity.runOnUiThread(launch) else launch.run()
  }

  override fun invalidate() {
    recorder?.release()
    recorder = null
    if (UpdateManager.onStateChanged === updateListener) UpdateManager.onStateChanged = null
    updateExecutor.shutdownNow()
    fileExecutor.shutdownNow()
    super.invalidate()
  }
}
