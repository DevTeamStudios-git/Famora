package com.famora.mobile

import android.content.Intent
import android.os.Bundle
import com.facebook.react.ReactActivity
import com.famora.mobile.clock.ClockNotices
import com.famora.mobile.clock.ClockRingService
import com.famora.mobile.clock.ClockVolume
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultReactActivityDelegate

class MainActivity : ReactActivity() {

  override fun onCreate(savedInstanceState: Bundle?) {
    (application as MainApplication).begin()
    super.onCreate(savedInstanceState)
    UpdateManager.cancelRelaunchNotification(this)
    if (savedInstanceState == null) installRequested(intent)
  }

  override fun onNewIntent(intent: Intent) {
    installRequested(intent)
    super.onNewIntent(intent)
  }

  private fun installRequested(intent: Intent?) {
    if (intent?.getBooleanExtra(UpdateManager.EXTRA_UPDATE_INSTALL, false) != true) return
    // Opening the app from the recent apps repeats its last intent.
    if (intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return
    UpdateManager(this).installRequested()
  }

  override fun onResume() {
    super.onResume()
    PushNotifications.onScreen = true
    // Without notifications an alarm has no screen of its own to be stopped on.
    if (ClockRingService.ringing.isNotEmpty()) startActivity(ClockNotices.screen(this))
    else ClockVolume.release(this)
  }

  override fun onPause() {
    PushNotifications.onScreen = false
    super.onPause()
  }

  /**
   * Returns the name of the main component registered from JavaScript. This is used to schedule
   * rendering of the component.
   */
  override fun getMainComponentName(): String = "FamoraMobile"

  /**
   * Returns the instance of the [ReactActivityDelegate]. We use [DefaultReactActivityDelegate]
   * which allows you to enable New Architecture with a single boolean flags [fabricEnabled]
   */
  override fun createReactActivityDelegate(): ReactActivityDelegate =
      DefaultReactActivityDelegate(this, mainComponentName)
}
