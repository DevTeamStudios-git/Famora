package com.famora.mobile

import com.google.firebase.messaging.RemoteMessage
import io.invertase.firebase.messaging.ReactNativeFirebaseMessagingService

/**
 * Where Firebase hands over a message, also while Famora is closed. The library
 * underneath only starts the app for urgent messages, so silent ones and those
 * that clear the screen would be lost; it still announces new phone addresses.
 */
class PushService : ReactNativeFirebaseMessagingService() {
  override fun onMessageReceived(message: RemoteMessage) = PushNotifications.receive(applicationContext, message.data)
}
