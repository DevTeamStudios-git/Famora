package com.famora.mobile

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.os.Build

/** Receives PackageInstaller status callbacks for the self-update session. */
class UpdateInstallReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != UpdateManager.ACTION_INSTALL_STATUS) return
    val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
    val message = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE)
    val manager = UpdateManager(context.applicationContext)
    if (!manager.isCurrentInstall(intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1))) return
    when (status) {
      PackageInstaller.STATUS_PENDING_USER_ACTION -> {
        val confirmation: Intent? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
          intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java)
        } else {
          @Suppress("DEPRECATION")
          intent.getParcelableExtra(Intent.EXTRA_INTENT)
        }
        if (confirmation != null) {
          confirmation.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          try {
            context.startActivity(confirmation)
          } catch (_: Exception) {
            UpdateManager.notifyConfirmInstall(context, confirmation)
          }
        }
      }
      PackageInstaller.STATUS_SUCCESS -> {
        val version = manager.currentStatus().latestVersion
        manager.handleInstallStatus(status, message)
        val launch = Intent(context, MainActivity::class.java).apply {
          addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK or
              Intent.FLAG_ACTIVITY_CLEAR_TOP or
              Intent.FLAG_ACTIVITY_SINGLE_TOP,
          )
          putExtra(UpdateManager.EXTRA_UPDATE_RELAUNCH, true)
        }
        try {
          context.startActivity(launch)
        } catch (_: Exception) {
        }
        // The notification is a reliable fallback if Android blocked the background launch.
        UpdateManager.notifyRelaunch(context, version)
      }
      else -> manager.handleInstallStatus(status, message)
    }
  }
}
