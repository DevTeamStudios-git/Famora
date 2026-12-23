package com.famora.mobile

import android.content.Context
import android.content.pm.PackageInstaller
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/** Saved updater state after installer results and interrupted work. No network is used. */
@RunWith(AndroidJUnit4::class)
class UpdateManagerTest {
  private val context = InstrumentationRegistry.getInstrumentation().targetContext
  private val prefs = context.getSharedPreferences("famora.updates", Context.MODE_PRIVATE)
  private val manager = UpdateManager(context)
  private lateinit var saved: Map<String, *>

  @Before fun reset() { saved = prefs.all.toMap(); prefs.edit().clear().commit() }

  @After fun restore() {
    val editor = prefs.edit().clear()
    saved.forEach { (key, value) ->
      when (value) {
        is Boolean -> editor.putBoolean(key, value)
        is Int -> editor.putInt(key, value)
        is Long -> editor.putLong(key, value)
        is String -> editor.putString(key, value)
      }
    }
    editor.commit()
  }

  @Test fun cancellingRemembersOnlyThatVersion() {
    prefs.edit().putString("latestVersion", "99.0").putString("state", "INSTALLING").commit()
    var heard: AppUpdateStatus? = null
    val previous = UpdateManager.onStateChanged
    UpdateManager.onStateChanged = { heard = it }
    try {
      // The installer callback uses its own instance; the open app must still hear about it.
      UpdateManager(context).handleInstallStatus(PackageInstaller.STATUS_FAILURE_ABORTED, null)
    } finally { UpdateManager.onStateChanged = previous }
    assertEquals("READY_TO_INSTALL", manager.currentStatus().state)
    assertTrue(manager.currentStatus().installDeclined)
    assertTrue(heard!!.installDeclined)
    prefs.edit().putString("latestVersion", "99.1").commit()
    assertFalse("A newer version may ask again", manager.currentStatus().installDeclined)
  }

  @Test fun successfulInstallNeedsNoRelaunchPrompt() {
    val running = manager.currentStatus().currentVersion
    prefs.edit().putString("latestVersion", running).putString("state", "INSTALLING").commit()
    manager.handleInstallStatus(PackageInstaller.STATUS_SUCCESS, null)
    assertFalse(manager.currentStatus().pendingRelaunch)
    assertEquals("UP_TO_DATE", manager.currentStatus().state)
  }

  @Test fun interruptedWorkDoesNotBlockLaterChecks() {
    for (state in listOf("CHECKING", "DOWNLOADING", "INSTALLING")) {
      prefs.edit().putString("state", state).putLong("lastCheckedAt", 5L).commit()
      manager.recoverInterrupted()
      assertEquals("IDLE", manager.currentStatus().state)
      assertEquals(if (state == "INSTALLING") 5L else 0L, manager.currentStatus().lastCheckedAt)
    }
    prefs.edit().putString("state", "READY_TO_INSTALL").commit()
    manager.recoverInterrupted()
    assertEquals("READY_TO_INSTALL", manager.currentStatus().state)
  }
}
