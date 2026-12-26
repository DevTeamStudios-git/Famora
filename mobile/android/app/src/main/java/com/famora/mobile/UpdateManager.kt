package com.famora.mobile

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.job.JobInfo
import android.app.job.JobScheduler
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.content.pm.Signature
import android.net.Uri
import android.os.Build
import android.provider.Settings
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.Locale

data class AppUpdateStatus(
  val supported: Boolean = true,
  val currentVersion: String,
  val currentVersionCode: Long,
  val autoUpdates: Boolean,
  val state: String,
  val latestVersion: String?,
  val releaseNotes: String?,
  val releaseUrl: String?,
  val lastCheckedAt: Long,
  val error: String?,
  val progress: Int,
  val canInstall: Boolean,
  val pendingRelaunch: Boolean,
  val pendingRelaunchVersion: String?,
  val installDeclined: Boolean,
)

/**
 * Autonomous updater for the Android app. It reads the public GitHub Releases
 * feed of this repository, downloads the signed APK, checks that it belongs to
 * this package and signer, and hands it to Android's PackageInstaller.
 */
class UpdateManager(private val context: Context) {
  private val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  companion object {
    /** Shared by every instance, so installer callbacks and background checks reach the open app too. */
    @Volatile var onStateChanged: ((AppUpdateStatus) -> Unit)? = null
    private val LOCK = Any()
    const val ACTION_INSTALL_STATUS = "com.famora.mobile.action.UPDATE_INSTALL_STATUS"
    const val EXTRA_UPDATE_RELAUNCH = "famora.update.relaunch"
    const val EXTRA_UPDATE_INSTALL = "famora.update.install"
    const val REPOSITORY = "DevTeamStudios-git/Famora"
    private const val API_URL = "https://api.github.com/repos/$REPOSITORY/releases/latest"
    private const val RELEASE_DOWNLOAD_PREFIX = "https://github.com/$REPOSITORY/releases/download/"
    private const val PREFS = "famora.updates"
    private const val KEY_AUTO = "autoUpdates"
    private const val KEY_STATE = "state"
    private const val KEY_LATEST_VERSION = "latestVersion"
    private const val KEY_NOTES = "releaseNotes"
    private const val KEY_RELEASE_URL = "releaseUrl"
    private const val KEY_APK_URL = "apkUrl"
    private const val KEY_APK_NAME = "apkName"
    private const val KEY_CHECKSUM_URL = "checksumUrl"
    private const val KEY_LAST_CHECKED = "lastCheckedAt"
    private const val KEY_ERROR = "error"
    private const val KEY_PROGRESS = "progress"
    private const val KEY_PENDING_RELAUNCH = "pendingRelaunch"
    private const val KEY_PENDING_VERSION = "pendingRelaunchVersion"
    private const val KEY_DECLINED_VERSION = "declinedVersion"
    private const val KEY_TEXT_READY = "textReady"
    private const val KEY_TEXT_INSTALL = "textInstall"
    private const val KEY_SESSION = "installSession"
    private const val JOB_ID = 4817
    private const val INSTALL_REQUEST_CODE = 4818
    private const val UPDATE_NOTIFICATION_ID = 4819
    private const val RELAUNCH_NOTIFICATION_ID = 4820
    private const val UPDATE_CHANNEL = "famora_updates"
    private const val RELAUNCH_CHANNEL = "famora_relaunch"
    private const val MAX_APK_BYTES = 200L * 1024L * 1024L
    private const val CHECK_INTERVAL_MS = 6L * 60L * 60L * 1000L

    fun scheduleIntervalMs(): Long = CHECK_INTERVAL_MS

    /** Schedules the periodic background check when updates are enabled. */
    fun schedulePeriodicIfEnabled(context: Context) {
      val manager = UpdateManager(context)
      if (manager.autoUpdates()) manager.schedulePeriodic() else manager.cancelPeriodic()
    }

    fun normalizeVersion(raw: String?): String? {
      val match = Regex("(\\d+(?:\\.\\d+){0,3})").find(raw ?: "") ?: return null
      return match.groupValues[1]
    }

    fun compareVersions(a: String?, b: String?): Int {
      val left = normalizeVersion(a)?.split(".")?.mapNotNull { it.toIntOrNull() } ?: emptyList()
      val right = normalizeVersion(b)?.split(".")?.mapNotNull { it.toIntOrNull() } ?: emptyList()
      val size = maxOf(left.size, right.size)
      for (index in 0 until size) {
        val l = left.getOrElse(index) { 0 }
        val r = right.getOrElse(index) { 0 }
        if (l != r) return l.compareTo(r)
      }
      return 0
    }

    /** Says that a new version is downloaded, with a button that opens the app and installs it. */
    fun notifyUpdateReady(context: Context, version: String) {
      val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
      val intent = Intent(context, MainActivity::class.java)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        .putExtra(EXTRA_UPDATE_INSTALL, true)
      val pending = PendingIntent.getActivity(
        context, UPDATE_NOTIFICATION_ID, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
      )
      val install = prefs.getString(KEY_TEXT_INSTALL, null) ?: "Install App Update(s)"
      val notification = builder(context, UPDATE_CHANNEL)
        .setSmallIcon(R.drawable.ic_notification)
        .setContentTitle("Famora $version")
        .setContentText(prefs.getString(KEY_TEXT_READY, null) ?: "Update downloaded and ready to install.")
        .setContentIntent(pending)
        .addAction(Notification.Action.Builder(null, install, pending).build())
        .setOnlyAlertOnce(true)
        .setAutoCancel(true)
        .build()
      post(context, UPDATE_NOTIFICATION_ID, notification)
    }

    fun notifyRelaunch(context: Context, version: String?) {
      val intent = Intent(context, MainActivity::class.java).apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        putExtra(EXTRA_UPDATE_RELAUNCH, true)
      }
      val flags = PendingIntent.FLAG_UPDATE_CURRENT or mutableFlag()
      val pending = PendingIntent.getActivity(context, RELAUNCH_NOTIFICATION_ID, intent, flags)
      val title = if (version.isNullOrBlank()) "Famora updated" else "Famora $version is installed"
      val notification = builder(context, RELAUNCH_CHANNEL)
        .setSmallIcon(android.R.drawable.stat_notify_sync)
        .setContentTitle(title)
        .setContentText("Tap to relaunch Famora and use the new version.")
        .setContentIntent(pending)
        .setAutoCancel(true)
        .build()
      post(context, RELAUNCH_NOTIFICATION_ID, notification)
    }

    fun notifyConfirmInstall(context: Context, confirmIntent: Intent) {
      val flags = PendingIntent.FLAG_UPDATE_CURRENT or mutableFlag()
      val pending = PendingIntent.getActivity(context, UPDATE_NOTIFICATION_ID + 1, confirmIntent, flags)
      val notification = builder(context, UPDATE_CHANNEL)
        .setSmallIcon(android.R.drawable.stat_sys_download_done)
        .setContentTitle("Finish Famora update")
        .setContentText("Tap to confirm the Android installation prompt.")
        .setContentIntent(pending)
        .setAutoCancel(true)
        .build()
      post(context, UPDATE_NOTIFICATION_ID + 1, notification)
    }

    fun cancelUpdateNotification(context: Context) {
      try {
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        manager.cancel(UPDATE_NOTIFICATION_ID)
      } catch (_: Exception) {
      }
    }

    fun cancelRelaunchNotification(context: Context) {
      try {
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        manager.cancel(RELAUNCH_NOTIFICATION_ID)
      } catch (_: Exception) {
      }
    }

    private fun mutableFlag(): Int =
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0

    private fun builder(context: Context, channelId: String): Notification.Builder {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (manager.getNotificationChannel(channelId) == null) {
          manager.createNotificationChannel(
            NotificationChannel(channelId, "Famora updates", NotificationManager.IMPORTANCE_DEFAULT),
          )
        }
        return Notification.Builder(context, channelId)
      }
      @Suppress("DEPRECATION")
      return Notification.Builder(context)
    }

    private fun post(context: Context, id: Int, notification: Notification) {
      try {
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        manager.notify(id, notification)
      } catch (_: Exception) {
        // Notifications are best-effort; the in-app prompt still asks to relaunch.
      }
    }
  }

  fun autoUpdates(): Boolean = prefs.getBoolean(KEY_AUTO, true)

  fun canInstallPackages(): Boolean =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.packageManager.canRequestPackageInstalls()
    else Settings.Secure.getInt(context.contentResolver, Settings.Secure.INSTALL_NON_MARKET_APPS, 0) == 1

  fun currentStatus(): AppUpdateStatus {
    val (version, code) = appVersion()
    return AppUpdateStatus(
      currentVersion = version,
      currentVersionCode = code,
      autoUpdates = autoUpdates(),
      state = prefs.getString(KEY_STATE, "IDLE") ?: "IDLE",
      latestVersion = prefs.getString(KEY_LATEST_VERSION, null),
      releaseNotes = prefs.getString(KEY_NOTES, null),
      releaseUrl = prefs.getString(KEY_RELEASE_URL, null),
      lastCheckedAt = prefs.getLong(KEY_LAST_CHECKED, 0L),
      error = prefs.getString(KEY_ERROR, null),
      progress = prefs.getInt(KEY_PROGRESS, 0),
      canInstall = canInstallPackages(),
      pendingRelaunch = prefs.getBoolean(KEY_PENDING_RELAUNCH, false),
      pendingRelaunchVersion = prefs.getString(KEY_PENDING_VERSION, null),
      installDeclined = isDeclined(prefs.getString(KEY_LATEST_VERSION, null)),
    )
  }

  /** True when the user cancelled Android's installer for this version; only a manual install retries it. */
  private fun isDeclined(version: String?): Boolean =
    version != null && prefs.getString(KEY_DECLINED_VERSION, null) == version

  /**
   * Call when the app process starts. Work that was in progress died with the
   * previous process, so its saved state would otherwise block later checks.
   */
  fun recoverInterrupted() {
    val state = prefs.getString(KEY_STATE, null)
    if (state != "CHECKING" && state != "DOWNLOADING" && state != "INSTALLING") return
    val editor = prefs.edit().putString(KEY_STATE, "IDLE").putInt(KEY_PROGRESS, 0)
    if (state != "INSTALLING") editor.remove(KEY_LAST_CHECKED)
    editor.commit()
  }

  /** The notification is made while the app is closed, so its words are kept in the member's language. */
  fun saveTexts(ready: String, install: String) {
    prefs.edit().putString(KEY_TEXT_READY, ready).putString(KEY_TEXT_INSTALL, install).apply()
  }

  /** The user tapped the notification: the app installs the update as it opens, even if it was cancelled before. */
  fun installRequested() {
    prefs.edit().remove(KEY_DECLINED_VERSION).commit()
    cancelUpdateNotification(context)
  }

  fun setAutoUpdates(enabled: Boolean): AppUpdateStatus {
    prefs.edit().putBoolean(KEY_AUTO, enabled).commit()
    if (enabled) schedulePeriodic() else {
      cancelPeriodic()
      cancelUpdateNotification(context)
    }
    val status = currentStatus()
    emit(status)
    return status
  }

  fun clearPendingRelaunch(): AppUpdateStatus {
    prefs.edit()
      .putBoolean(KEY_PENDING_RELAUNCH, false)
      .remove(KEY_PENDING_VERSION)
      .putString(KEY_STATE, "IDLE")
      .putInt(KEY_PROGRESS, 0)
      .commit()
    cancelRelaunchNotification(context)
    val status = currentStatus()
    emit(status)
    return status
  }

  /**
   * Checks GitHub Releases and, when a newer version exists, downloads and
   * installs it. With [background] true, or when an [auto] check ends after the
   * user left the app, the APK is only prepared and a notification asks the
   * user to open the app to finish installing.
   */
  fun checkForUpdate(auto: Boolean, background: Boolean = false): AppUpdateStatus =
    synchronized(LOCK) { checkForUpdateLocked(auto, background) }

  private fun checkForUpdateLocked(auto: Boolean, background: Boolean): AppUpdateStatus {
    if (background && !autoUpdates()) return currentStatus()
    if (prefs.getBoolean(KEY_PENDING_RELAUNCH, false)) {
      if (background) notifyRelaunch(context, prefs.getString(KEY_PENDING_VERSION, null))
      return currentStatus()
    }
    // Android's installer is open; preparing the same update again would open a second one.
    if (background && prefs.getString(KEY_STATE, null) == "INSTALLING") return currentStatus()
    persistState("CHECKING", error = null, progress = 0)
    return try {
      val release = fetchLatestRelease()
      val now = System.currentTimeMillis()
      if (release == null) {
        prefs.edit()
          .putLong(KEY_LAST_CHECKED, now)
          .putString(KEY_LATEST_VERSION, null)
          .putString(KEY_NOTES, null)
          .putString(KEY_RELEASE_URL, null)
          .putString(KEY_APK_URL, null)
          .putString(KEY_APK_NAME, null)
          .putString(KEY_CHECKSUM_URL, null)
          .commit()
        persistState("UP_TO_DATE", error = null, progress = 0)
        return currentStatus()
      }
      saveRelease(release, now)
      if (compareVersions(release.version, appVersion().first) <= 0) {
        persistState("UP_TO_DATE", error = null, progress = 0)
        return currentStatus()
      }
      if ((auto || background) && isDeclined(release.version)) {
        persistState("READY_TO_INSTALL", error = null, progress = 0)
        return currentStatus()
      }
      persistState("UPDATE_AVAILABLE", error = null, progress = 0)
      val file = ensureDownloaded(release)
      // Android silently refuses to open its installer for an app that is no longer on screen.
      if (background || (auto && !PushNotifications.onScreen)) {
        persistState("READY_TO_INSTALL", error = null, progress = 100)
        // An open app goes straight on to the installer.
        if (!PushNotifications.onScreen) notifyUpdateReady(context, release.version)
        return currentStatus()
      }
      installDownloaded(file, release.version)
    } catch (problem: Exception) {
      val message = problem.message?.takeIf { it.isNotBlank() } ?: "Could not check for updates. Try again later."
      persistState("ERROR", error = message, progress = 0)
      if (background) {
        // A background check must never crash the job; the error stays in state for the app.
      }
      currentStatus()
    }
  }

  /** Installs a previously downloaded/known update, downloading it first if needed. */
  fun installUpdate(): AppUpdateStatus = synchronized(LOCK) { installUpdateLocked() }

  private fun installUpdateLocked(): AppUpdateStatus {
    if (prefs.getBoolean(KEY_PENDING_RELAUNCH, false)) return currentStatus()
    val release = storedRelease()
    if (release == null) {
      return try {
        val fetched = fetchLatestRelease() ?: return run {
          persistState("UP_TO_DATE", error = null, progress = 0)
          currentStatus()
        }
        saveRelease(fetched, System.currentTimeMillis())
        if (compareVersions(fetched.version, appVersion().first) <= 0) {
          persistState("UP_TO_DATE", error = null, progress = 0)
          return currentStatus()
        }
        persistState("UPDATE_AVAILABLE", error = null, progress = 0)
        val file = ensureDownloaded(fetched)
        installDownloaded(file, fetched.version)
      } catch (problem: Exception) {
        persistState("ERROR", error = problem.message ?: "Could not start the update. Try again later.", progress = 0)
        currentStatus()
      }
    }
    return try {
      if (compareVersions(release.version, appVersion().first) <= 0) {
        persistState("UP_TO_DATE", error = null, progress = 0)
        return currentStatus()
      }
      persistState("UPDATE_AVAILABLE", error = null, progress = prefs.getInt(KEY_PROGRESS, 0))
      val file = ensureDownloaded(release)
      installDownloaded(file, release.version)
    } catch (problem: Exception) {
      persistState("ERROR", error = problem.message ?: "Could not start the update. Try again later.", progress = 0)
      currentStatus()
    }
  }

  /** Entry point for the periodic JobScheduler check. */
  fun backgroundCheck(): AppUpdateStatus = checkForUpdate(auto = true, background = true)

  /** Whether an installer result is about the install in progress, not one that a newer attempt replaced. */
  fun isCurrentInstall(sessionId: Int): Boolean =
    !prefs.contains(KEY_SESSION) || prefs.getInt(KEY_SESSION, -1) == sessionId

  fun handleInstallStatus(status: Int, message: String?) {
    when (status) {
      PackageInstaller.STATUS_SUCCESS -> {
        // Android closes the app to replace it, so the next start already runs the
        // new version. Ask for a relaunch only if the old one is somehow still current.
        val version = prefs.getString(KEY_LATEST_VERSION, null)
        val needsRelaunch = version != null && compareVersions(version, appVersion().first) > 0
        prefs.edit()
          .putBoolean(KEY_PENDING_RELAUNCH, needsRelaunch)
          .putString(KEY_PENDING_VERSION, if (needsRelaunch) version else null)
          .putString(KEY_STATE, if (needsRelaunch) "INSTALLED_NEEDS_RELAUNCH" else "UP_TO_DATE")
          .putInt(KEY_PROGRESS, 0)
          .remove(KEY_ERROR)
          .remove(KEY_DECLINED_VERSION)
          .commit()
        deleteDownloads()
        cancelUpdateNotification(context)
        val updated = currentStatus()
        emit(updated)
      }
      PackageInstaller.STATUS_FAILURE_ABORTED -> {
        prefs.edit()
          .putString(KEY_STATE, "READY_TO_INSTALL")
          .putString(KEY_DECLINED_VERSION, prefs.getString(KEY_LATEST_VERSION, null))
          .remove(KEY_ERROR)
          .commit()
        emit(currentStatus())
      }
      else -> {
        val text = message?.takeIf { it.isNotBlank() }
          ?: "Android could not install the update (code $status)."
        persistState("ERROR", error = text, progress = 0)
      }
    }
  }

  private fun appVersion(): Pair<String, Long> {
    val info: PackageInfo = context.packageManager.getPackageInfo(context.packageName, 0)
    val code = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      info.longVersionCode
    } else {
      @Suppress("DEPRECATION")
      info.versionCode.toLong()
    }
    return Pair(info.versionName ?: "0", code)
  }

  private fun persistState(state: String, error: String?, progress: Int?) {
    val editor = prefs.edit().putString(KEY_STATE, state)
    if (error == null) editor.remove(KEY_ERROR) else editor.putString(KEY_ERROR, error)
    if (progress != null) editor.putInt(KEY_PROGRESS, progress)
    editor.commit()
    emit(currentStatus())
  }

  private fun setProgress(percent: Int) {
    prefs.edit().putInt(KEY_PROGRESS, percent.coerceIn(0, 100)).commit()
    emit(currentStatus())
  }

  private fun emit(status: AppUpdateStatus) {
    try {
      onStateChanged?.invoke(status)
    } catch (_: Exception) {
    }
  }

  private data class ReleaseAsset(val name: String, val url: String, val size: Long)

  private data class ReleaseInfo(
    val version: String,
    val tag: String,
    val notes: String?,
    val releaseUrl: String?,
    val apkUrl: String,
    val apkName: String,
    val checksumUrl: String?,
  )

  private fun storedRelease(): ReleaseInfo? {
    val version = prefs.getString(KEY_LATEST_VERSION, null) ?: return null
    val apkUrl = prefs.getString(KEY_APK_URL, null) ?: return null
    val apkName = prefs.getString(KEY_APK_NAME, null) ?: return null
    return ReleaseInfo(
      version = version,
      tag = version,
      notes = prefs.getString(KEY_NOTES, null),
      releaseUrl = prefs.getString(KEY_RELEASE_URL, null),
      apkUrl = apkUrl,
      apkName = apkName,
      checksumUrl = prefs.getString(KEY_CHECKSUM_URL, null),
    )
  }

  private fun saveRelease(release: ReleaseInfo, checkedAt: Long) {
    prefs.edit()
      .putString(KEY_LATEST_VERSION, release.version)
      .putString(KEY_NOTES, release.notes)
      .putString(KEY_RELEASE_URL, release.releaseUrl)
      .putString(KEY_APK_URL, release.apkUrl)
      .putString(KEY_APK_NAME, release.apkName)
      .putString(KEY_CHECKSUM_URL, release.checksumUrl)
      .putLong(KEY_LAST_CHECKED, checkedAt)
      .commit()
  }

  private fun fetchLatestRelease(): ReleaseInfo? {
    val connection = openConnection(API_URL, "application/vnd.github+json")
    connection.setRequestProperty("X-GitHub-Api-Version", "2022-11-28")
    try {
      val code = connection.responseCode
      if (code == HttpURLConnection.HTTP_NOT_FOUND) return null
      if (code == 403 || code == 429) {
        throw IllegalStateException("GitHub update checks are temporarily limited. Try again later.")
      }
      if (code !in 200..299) throw IllegalStateException("GitHub returned HTTP $code while checking for updates.")
      val body = connection.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
      val json = JSONObject(body)
      if (json.optBoolean("draft", false) || json.optBoolean("prerelease", false)) return null
      val tag = json.optString("tag_name", "").trim()
      val version = normalizeVersion(tag)
        ?: throw IllegalStateException("The latest GitHub release has an unrecognized version tag.")
      val assets = mutableListOf<ReleaseAsset>()
      val array: JSONArray = json.optJSONArray("assets") ?: JSONArray()
      for (index in 0 until array.length()) {
        val item = array.optJSONObject(index) ?: continue
        val name = item.optString("name", "")
        val url = item.optString("browser_download_url", "")
        if (name.isBlank() || !isAllowedAssetUrl(url)) continue
        assets.add(ReleaseAsset(name, url, item.optLong("size", 0L)))
      }
      val candidates = assets.filter {
        it.name.endsWith(".apk", ignoreCase = true) &&
          !it.name.contains("debug", ignoreCase = true)
      }
      if (candidates.isEmpty()) {
        throw IllegalStateException("The latest GitHub release does not include an Android APK.")
      }
      val apk = candidates.firstOrNull { it.name.equals("Famora.apk", ignoreCase = true) }
        ?: candidates.firstOrNull { it.name.startsWith("Famora", ignoreCase = true) }
        ?: candidates.maxByOrNull { it.size }
        ?: candidates.first()
      val checksum = assets.firstOrNull {
        it.name.equals("${apk.name}.sha256", ignoreCase = true) ||
          it.name.equals("Famora.apk.sha256", ignoreCase = true)
      }
      val notes = json.optString("body", "").trim().takeIf { it.isNotEmpty() }
      val page = json.optString("html_url", "").trim().takeIf { it.isNotEmpty() }
      return ReleaseInfo(
        version = version,
        tag = tag,
        notes = notes,
        releaseUrl = page,
        apkUrl = apk.url,
        apkName = apk.name,
        checksumUrl = checksum?.url,
      )
    } finally {
      connection.disconnect()
    }
  }

  private fun ensureDownloaded(release: ReleaseInfo): File {
    val directory = File(context.filesDir, "updates").apply { mkdirs() }
    val target = File(directory, "Famora-${release.version}.apk")
    if (target.exists()) {
      try {
        verifyApk(target, release.version)
        return target
      } catch (_: Exception) {
        target.delete()
      }
    }
    val temporary = File(directory, "Famora-${release.version}.apk.part")
    if (temporary.exists()) temporary.delete()
    persistState("DOWNLOADING", error = null, progress = 0)
    try {
      downloadFile(release.apkUrl, temporary)
      val expectedChecksum = release.checksumUrl?.let { downloadChecksum(it) }
      if (expectedChecksum != null) verifyChecksum(temporary, expectedChecksum)
      verifyApk(temporary, release.version)
      if (target.exists()) target.delete()
      if (!temporary.renameTo(target)) {
        temporary.copyTo(target, overwrite = true)
        temporary.delete()
      }
      deleteOldDownloads(target.name)
      return target
    } catch (problem: Exception) {
      temporary.delete()
      throw problem
    }
  }

  private fun downloadFile(rawUrl: String, destination: File) {
    val connection = openFollowingRedirects(rawUrl)
    try {
      val code = connection.responseCode
      if (code !in 200..299) throw IllegalStateException("The update download failed (HTTP $code).")
      val length = connection.contentLengthLong
      if (length > MAX_APK_BYTES) throw IllegalStateException("The update file is too large.")
      var total = 0L
      var lastPercent = -1
      connection.inputStream.use { input ->
        destination.outputStream().use { output ->
          val buffer = ByteArray(64 * 1024)
          while (true) {
            val read = input.read(buffer)
            if (read < 0) break
            total += read
            if (total > MAX_APK_BYTES) throw IllegalStateException("The update file is too large.")
            output.write(buffer, 0, read)
            val percent = if (length > 0) ((total * 100L) / length).toInt().coerceIn(0, 100) else 0
            if (percent >= lastPercent + 2) {
              lastPercent = percent
              setProgress(percent)
            }
          }
        }
      }
      setProgress(100)
    } finally {
      connection.disconnect()
    }
  }

  private fun downloadChecksum(rawUrl: String): String {
    val connection = openFollowingRedirects(rawUrl)
    try {
      val code = connection.responseCode
      if (code !in 200..299) return ""
      val bytes = connection.inputStream.use { input ->
        val buffer = ByteArray(1024)
        val count = input.read(buffer)
        if (count <= 0) ByteArray(0) else buffer.copyOf(count)
      }
      val text = String(bytes, Charsets.UTF_8)
      return Regex("([a-fA-F0-9]{64})").find(text)?.groupValues?.get(1)?.lowercase(Locale.US) ?: ""
    } finally {
      connection.disconnect()
    }
  }

  private fun verifyChecksum(file: File, expectedHex: String) {
    val actual = sha256Hex(file.readBytes())
    if (!MessageDigest.isEqual(actual.toByteArray(), expectedHex.toByteArray())) {
      throw IllegalStateException("The downloaded update failed its integrity check.")
    }
  }

  private fun verifyApk(file: File, expectedVersion: String) {
    if (!file.exists() || file.length() <= 0L) throw IllegalStateException("The downloaded update is empty.")
    if (file.length() > MAX_APK_BYTES) throw IllegalStateException("The update file is too large.")
    val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      PackageManager.GET_SIGNING_CERTIFICATES
    } else {
      @Suppress("DEPRECATION")
      PackageManager.GET_SIGNATURES
    }
    val archive = context.packageManager.getPackageArchiveInfo(file.absolutePath, flags)
      ?: throw IllegalStateException("The downloaded file is not a valid Android app.")
    if (archive.packageName != context.packageName) {
      throw IllegalStateException("The downloaded update belongs to a different app.")
    }
    val installed = context.packageManager.getPackageInfo(context.packageName, flags)
    val archiveSigners = signerDigests(archive)
    val installedSigners = signerDigests(installed)
    if (installedSigners.isEmpty() || archiveSigners != installedSigners) {
      throw IllegalStateException("The downloaded update is not signed by the same key as this app.")
    }
    val archiveCode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      archive.longVersionCode
    } else {
      @Suppress("DEPRECATION")
      archive.versionCode.toLong()
    }
    val (_, installedCode) = appVersion()
    if (archiveCode < installedCode) {
      throw IllegalStateException("The downloaded update is older than the installed app.")
    }
    val archiveVersion = normalizeVersion(archive.versionName)
    val expected = normalizeVersion(expectedVersion)
    if (expected != null && archiveVersion != null && compareVersions(archiveVersion, expected) != 0) {
      throw IllegalStateException("The downloaded update does not match the release version.")
    }
  }

  private fun signerDigests(info: PackageInfo): Set<String> {
    val signatures: Array<Signature> = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      val signing = info.signingInfo ?: return emptySet()
      signing.apkContentsSigners ?: emptyArray()
    } else {
      @Suppress("DEPRECATION")
      info.signatures ?: emptyArray()
    }
    return signatures.map { sha256Hex(it.toByteArray()) }.toSet()
  }

  private fun sha256Hex(bytes: ByteArray): String =
    MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }

  private fun installDownloaded(file: File, version: String): AppUpdateStatus {
    if (!canInstallPackages()) {
      persistState("PERMISSION_REQUIRED", error = null, progress = 100)
      return currentStatus()
    }
    prefs.edit().remove(KEY_DECLINED_VERSION).commit()
    cancelUpdateNotification(context)
    persistState("INSTALLING", error = null, progress = 100)
    val installer = context.packageManager.packageInstaller
    // An installer left without an answer keeps its own copy of the update, which can fill a phone.
    // Android reports each as cancelled, which must not count as an answer for this one.
    prefs.edit().putInt(KEY_SESSION, -1).commit()
    installer.mySessions.forEach { old ->
      try {
        installer.abandonSession(old.sessionId)
      } catch (_: Exception) {
      }
    }
    var sessionId = -1
    try {
      val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
      params.setSize(file.length())
      sessionId = installer.createSession(params)
      prefs.edit().putInt(KEY_SESSION, sessionId).commit()
      val session = installer.openSession(sessionId)
      try {
        session.openWrite("base.apk", 0, file.length()).use { output ->
          file.inputStream().use { input -> input.copyTo(output) }
          output.flush()
          try {
            (output as? java.io.FileOutputStream)?.fd?.sync()
          } catch (_: Exception) {
          }
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
              session.fsync(output)
            } catch (_: Exception) {
            }
          }
        }
        val statusIntent = Intent(context, UpdateInstallReceiver::class.java)
          .setAction(ACTION_INSTALL_STATUS)
          .setData(Uri.parse("famora://update/install/${System.currentTimeMillis()}"))
        val pending = PendingIntent.getBroadcast(
          context,
          INSTALL_REQUEST_CODE,
          statusIntent,
          PendingIntent.FLAG_UPDATE_CURRENT or mutableFlag(),
        )
        session.commit(pending.intentSender)
      } catch (problem: Exception) {
        try {
          session.abandon()
        } catch (_: Exception) {
        }
        throw problem
      }
    } catch (problem: Exception) {
      if (sessionId >= 0) {
        try {
          installer.abandonSession(sessionId)
        } catch (_: Exception) {
        }
      }
      persistState("ERROR", error = problem.message ?: "Could not start the Android installer.", progress = 0)
      return currentStatus()
    }
    return currentStatus()
  }

  private fun deleteDownloads() {
    val directory = File(context.filesDir, "updates")
    if (directory.exists()) {
      directory.listFiles()?.forEach { it.delete() }
    }
  }

  private fun deleteOldDownloads(keep: String) {
    val directory = File(context.filesDir, "updates")
    directory.listFiles()?.forEach { file ->
      if (file.name != keep && (file.name.endsWith(".apk") || file.name.endsWith(".part"))) {
        file.delete()
      }
    }
  }

  private fun openConnection(rawUrl: String, accept: String): HttpURLConnection {
    val url = URL(rawUrl)
    if (url.protocol != "https") throw IllegalStateException("Updates must be downloaded over HTTPS.")
    if (!isAllowedHost(url.host)) throw IllegalStateException("The update URL is not a GitHub address.")
    val connection = url.openConnection() as HttpURLConnection
    connection.instanceFollowRedirects = false
    connection.connectTimeout = 15000
    connection.readTimeout = 30000
    connection.setRequestProperty("User-Agent", "Famora-Android/${appVersion().first}")
    connection.setRequestProperty("Accept", accept)
    return connection
  }

  private fun openFollowingRedirects(rawUrl: String): HttpURLConnection {
    var current = rawUrl
    for (attempt in 0..5) {
      val connection = openConnection(current, "application/octet-stream, */*")
      val code = connection.responseCode
      if (code in 300..399) {
        val location = connection.getHeaderField("Location")
        connection.disconnect()
        if (location.isNullOrBlank()) throw IllegalStateException("The update download redirected without a target.")
        current = URL(URL(current), location).toString()
        continue
      }
      return connection
    }
    throw IllegalStateException("The update download redirected too many times.")
  }

  private fun isAllowedHost(host: String): Boolean {
    val value = host.lowercase(Locale.US)
    return value == "github.com" || value == "api.github.com" || value.endsWith(".github.com") ||
      value.endsWith(".githubusercontent.com")
  }

  private fun isAllowedAssetUrl(rawUrl: String): Boolean {
    if (!rawUrl.startsWith(RELEASE_DOWNLOAD_PREFIX, ignoreCase = true)) return false
    return try {
      val url = URL(rawUrl)
      url.protocol == "https" && url.host.equals("github.com", ignoreCase = true)
    } catch (_: Exception) {
      false
    }
  }

  private fun schedulePeriodic() {
    try {
      val scheduler = context.getSystemService(Context.JOB_SCHEDULER_SERVICE) as JobScheduler
      if (scheduler.getPendingJob(JOB_ID) != null) return
      val component = ComponentName(context, UpdateJobService::class.java)
      val job = JobInfo.Builder(JOB_ID, component)
        .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
        .setPeriodic(CHECK_INTERVAL_MS)
        .setPersisted(true)
        .build()
      scheduler.schedule(job)
    } catch (_: Exception) {
    }
  }

  private fun cancelPeriodic() {
    try {
      val scheduler = context.getSystemService(Context.JOB_SCHEDULER_SERVICE) as JobScheduler
      scheduler.cancel(JOB_ID)
    } catch (_: Exception) {
    }
  }
}
