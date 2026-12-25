package com.famora.mobile

import android.app.Application
import android.os.UserManager
import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import com.facebook.react.defaults.DefaultReactHost.getDefaultReactHost

class MainApplication : Application(), ReactApplication {

  override val reactHost: ReactHost by lazy {
    begin()
    getDefaultReactHost(
      context = applicationContext,
      // Both installable variants load the embedded bundle; Metro is optional.
      useDevSupport = false,
      packageList =
        PackageList(this).packages.apply {
          add(FamoraNativePackage())
        },
    )
  }

  override fun onCreate() {
    super.onCreate()
    // An alarm can start the app after a restart, before the phone is unlocked
    // and the app may read its files.
    if ((getSystemService(USER_SERVICE) as UserManager).isUserUnlocked) lookAfterUpdates()
  }

  private var updates = false
  private fun lookAfterUpdates() {
    if (updates) return
    updates = true
    UpdateManager(this).recoverInterrupted()
    UpdateManager.schedulePeriodicIfEnabled(this)
  }

  private var react = false
  /** Loads what the app's own screens need. It takes seconds on a slow phone, and an alarm must not wait for it. */
  fun begin() {
    if (react) return
    react = true
    loadReactNative(this)
    lookAfterUpdates()
  }
}
