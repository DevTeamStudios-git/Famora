package com.famora.mobile

import android.app.KeyguardManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat

/**
 * Shows what the server sent, without starting the app itself. The words come
 * from the server, already in the member's language.
 */
object PushNotifications {
  private const val STORE = "famora.push"
  private const val CHANNEL = "famora.push."
  private const val ID = 7001
  private const val AT = "famora.at"
  /** Order and names of the groups in Android's settings; see PUSH_GROUPS. */
  private val GROUPS = listOf("messages" to "Messages", "family" to "Family activity", "reminders" to "Reminders",
    "games" to "Games", "security" to "Security")

  /** Famora is on screen, where its own banner tells the news. */
  @Volatile var onScreen = false

  data class Choices(val user: String?, val sound: Boolean, val vibrate: Boolean)

  private fun store(context: Context) = context.getSharedPreferences(STORE, Context.MODE_PRIVATE)
  private fun manager(context: Context) = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

  fun choices(context: Context) = store(context).let {
    Choices(it.getString("user", null), it.getBoolean("sound", true), it.getBoolean("vibrate", true))
  }

  /** [user] is who this phone may show notifications for; null for nobody. */
  fun save(context: Context, next: Choices, names: Map<String, String> = emptyMap()) {
    val before = choices(context).user
    store(context).edit().putString("user", next.user).putBoolean("sound", next.sound)
      .putBoolean("vibrate", next.vibrate).apply {
        for ((group, _) in GROUPS) names[group]?.let { putString("name.$group", it) }
      }.commit()
    if (before != next.user) removeAll(context)
    if (next.user != null) channels(context)
  }

  /** Android fixes the sound of a channel once made, so each choice has channels of its own. */
  private fun channelId(group: String, choices: Choices) =
    "$CHANNEL$group.${if (choices.sound) 1 else 0}${if (choices.vibrate) 1 else 0}"

  private fun channels(context: Context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val choices = choices(context)
    val wanted = GROUPS.map { (group, name) ->
      val importance = if (group == "messages" || group == "security") NotificationManager.IMPORTANCE_HIGH
        else NotificationManager.IMPORTANCE_DEFAULT
      NotificationChannel(channelId(group, choices), store(context).getString("name.$group", name), importance).apply {
        if (!choices.sound) setSound(null, null)
        enableVibration(choices.vibrate)
      }
    }
    val manager = manager(context)
    manager.createNotificationChannels(wanted)
    manager.notificationChannels.filter { it.id.startsWith(CHANNEL) && wanted.none { channel -> channel.id == it.id } }
      .forEach { manager.deleteNotificationChannel(it.id) }
  }

  fun allowed(context: Context) = NotificationManagerCompat.from(context).areNotificationsEnabled()

  fun receive(context: Context, data: Map<String, String>) {
    val user = choices(context).user
    // Meant for someone who has signed out here, or turned this phone off.
    if (user == null || data["to"] != user) return
    when (data["kind"]) {
      "show" -> if (!onScreen || data["test"] == "1") show(context, data)
      "update" -> if (shown(context, data["tag"]).isNotEmpty()) show(context, data)
      "clear" -> {
        val at = data["at"]?.toLongOrNull() ?: return
        // Something newer may have taken its place.
        shown(context, data["tag"]).filter { it.notification.extras.getLong(AT) <= at }
          .forEach { manager(context).cancel(it.tag, it.id) }
      }
    }
  }

  private fun shown(context: Context, tag: String?) =
    manager(context).activeNotifications.filter { it.id == ID && it.tag == tag }

  private fun removeAll(context: Context) =
    manager(context).activeNotifications.filter { it.id == ID }.forEach { manager(context).cancel(it.tag, it.id) }

  /** The address MainActivity hands to the app; only its own screens can be opened with it. */
  private fun open(context: Context, data: Map<String, String>): PendingIntent {
    val uri = Uri.Builder().scheme("famora").authority("open")
      .appendQueryParameter("link", data["link"].orEmpty())
      .appendQueryParameter("id", data["id"].orEmpty())
      .appendQueryParameter("at", data["at"].orEmpty()).build()
    val intent = Intent(Intent.ACTION_VIEW, uri, context, MainActivity::class.java)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    return PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
  }

  private fun show(context: Context, data: Map<String, String>) {
    val tag = data["tag"] ?: return
    val title = data["title"].orEmpty()
    val text = listOf(data["count"], data["body"]).filter { !it.isNullOrBlank() }.joinToString(" · ")
    val group = GROUPS.firstOrNull { it.first == data["group"] }?.first ?: "family"
    val choices = choices(context)
    channels(context)
    fun builder(title: String, text: String) = NotificationCompat.Builder(context, channelId(group, choices))
      .setSmallIcon(R.drawable.ic_notification)
      .setColor(0xFF0B57D0.toInt())
      .setContentTitle(title)
      .apply { if (text.isNotEmpty()) setContentText(text) }
    val hidden = data["hidden"].orEmpty().ifEmpty { "Famora" }
    // What a locked phone may show.
    val outside = when (data["lock"]) {
      "text" -> builder(title, text)
      "none" -> builder("Famora", hidden)
      else -> builder(title, hidden)
    }
    val locked = (context.getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager).isKeyguardLocked
    // Many phones show everything on the lock screen, whatever an app asks. So
    // one that is locked right now is not given the words in the first place.
    val notification = (if (locked) outside else builder(title, text).setStyle(NotificationCompat.BigTextStyle().bigText(text)))
      .setPublicVersion(outside.build())
      .setVisibility(if (data["lock"] == "text") Notification.VISIBILITY_PUBLIC else Notification.VISIBILITY_PRIVATE)
      .setContentIntent(open(context, data))
      .setAutoCancel(true)
      .setSilent(data["silent"] == "1")
      .setWhen(data["at"]?.toLongOrNull() ?: System.currentTimeMillis())
      .setShowWhen(true)
      .setCategory(if (group == "messages") NotificationCompat.CATEGORY_MESSAGE else NotificationCompat.CATEGORY_SOCIAL)
      .setPriority(if (group == "messages" || group == "security") NotificationCompat.PRIORITY_HIGH else NotificationCompat.PRIORITY_DEFAULT)
      .setDefaults((if (choices.sound) Notification.DEFAULT_SOUND else 0) or (if (choices.vibrate) Notification.DEFAULT_VIBRATE else 0))
      .addExtras(Bundle().apply { putLong(AT, data["at"]?.toLongOrNull() ?: 0L) })
      .build()
    // Without the permission Android drops it; the list in the app still has it.
    try { manager(context).notify(tag, ID, notification) } catch (_: SecurityException) { }
  }
}
