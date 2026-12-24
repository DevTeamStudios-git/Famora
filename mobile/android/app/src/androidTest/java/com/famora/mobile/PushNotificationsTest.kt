package com.famora.mobile

import android.app.Notification
import android.app.NotificationManager
import android.content.Context
import android.os.Build
import android.os.ParcelFileDescriptor
import android.service.notification.StatusBarNotification
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/** What the phone does with each message of the server; Firebase itself is not part of it. */
@RunWith(AndroidJUnit4::class)
class PushNotificationsTest {
  private val instrumentation = InstrumentationRegistry.getInstrumentation()
  private val context = instrumentation.targetContext
  private val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
  /** Android drops what is weeks old, so times are counted from now. */
  private val start = System.currentTimeMillis()
  private fun at(later: Int) = "at" to "${start + later}"
  private val before = PushNotifications.choices(context)

  @Before fun prepare() {
    if (Build.VERSION.SDK_INT >= 33)
      ParcelFileDescriptor.AutoCloseInputStream(instrumentation.uiAutomation.executeShellCommand(
        "pm grant ${context.packageName} android.permission.POST_NOTIFICATIONS")).use { it.readBytes() }
    PushNotifications.onScreen = false
    PushNotifications.save(context, PushNotifications.Choices("ben", sound = true, vibrate = true), mapOf("messages" to "Mensajes"))
  }
  @After fun restore() {
    PushNotifications.save(context, PushNotifications.Choices(null, sound = true, vibrate = true))
    PushNotifications.save(context, before)
  }

  private fun message(vararg over: Pair<String, String>) = mapOf("kind" to "show", "to" to "ben", "id" to "n1", "tag" to "conv:1",
    at(1000), "group" to "messages", "title" to "Ana", "body" to "Hello", "count" to "", "link" to "/dms?conversation=1",
    "silent" to "", "lock" to "sender", "hidden" to "New notification") + over
  private fun receive(vararg over: Pair<String, String>) = PushNotifications.receive(context, message(*over))
  private fun shown(): List<StatusBarNotification> = manager.activeNotifications.filter { it.tag == "conv:1" || it.tag == "n2" || it.tag == "test" }
  /** Android shows and removes them a moment later. */
  private fun wait(count: Int): List<StatusBarNotification> {
    val end = System.currentTimeMillis() + 5000
    while (shown().size != count && System.currentTimeMillis() < end) Thread.sleep(50)
    Thread.sleep(200)
    return shown().also { assertEquals(count, it.size) }
  }
  private fun Notification.title() = extras.getCharSequence(Notification.EXTRA_TITLE).toString()
  private fun Notification.text() = extras.getCharSequence(Notification.EXTRA_TEXT).toString()

  @Test fun showsOnlyWhatIsForTheMemberSignedIn() {
    receive("to" to "ana")
    wait(0)
    receive()
    val shown = wait(1)[0].notification
    assertEquals("Ana", shown.title())
    assertEquals("Hello", shown.text())
    assertEquals("The lock screen names the sender only", "New notification", shown.publicVersion.text())
    assertEquals(Notification.VISIBILITY_PRIVATE, shown.visibility)
    PushNotifications.save(context, PushNotifications.Choices(null, sound = true, vibrate = true))
    wait(0)
    receive()
    wait(0)
  }

  @Test fun theAppInFrontSaysItItself() {
    PushNotifications.onScreen = true
    receive()
    wait(0)
    receive("test" to "1", "tag" to "test")
    wait(1)
  }

  @Test fun aNewerOneTakesThePlaceAndOnlyAnAnswerToItRemovesIt() {
    receive()
    wait(1)
    receive(at(2000), "body" to "Again", "count" to "2 messages")
    Thread.sleep(500)
    assertEquals("2 messages · Again", wait(1)[0].notification.text())
    PushNotifications.receive(context, mapOf("kind" to "clear", "to" to "ben", "tag" to "conv:1", at(1500)))
    wait(1)
    PushNotifications.receive(context, mapOf("kind" to "clear", "to" to "ben", "tag" to "conv:1", at(2500)))
    wait(0)
    receive("kind" to "update", "body" to "Edited")
    wait(0)
  }

  @Test fun theLockScreenCanHideEverythingOrNothing() {
    receive("lock" to "none")
    assertEquals("Famora", wait(1)[0].notification.publicVersion.title())
    receive("lock" to "text", "tag" to "n2")
    assertEquals(Notification.VISIBILITY_PUBLIC, wait(2).first { it.tag == "n2" }.notification.visibility)
  }

  @Test fun soundAndVibrationHaveTheirOwnChannels() {
    if (Build.VERSION.SDK_INT < 26) return
    fun channels() = manager.notificationChannels.filter { it.id.startsWith("famora.push.") }
    assertEquals(5, channels().size)
    assertEquals("Mensajes", channels().first { it.id.contains("messages") }.name.toString())
    assertTrue(channels().all { it.sound != null })
    PushNotifications.save(context, PushNotifications.Choices("ben", sound = false, vibrate = true))
    assertEquals(5, channels().size)
    assertTrue(channels().all { it.sound == null && it.shouldVibrate() })
    receive()
    assertTrue(wait(1)[0].notification.channelId in channels().map { it.id })
  }
}
