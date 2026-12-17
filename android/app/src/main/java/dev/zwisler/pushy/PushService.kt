package dev.zwisler.pushy

import android.util.Log
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

/** Receives pushes. Runs on a Firebase worker thread, so blocking network calls are fine here. */
class PushService : FirebaseMessagingService() {

    override fun onMessageReceived(message: RemoteMessage) {
        val received = System.currentTimeMillis()
        val push = PushMessage.from(message.data) ?: return
        // High-priority messages stay instant only while each one ends in a visible notification.
        Notifier(this).show(push)
        val prefs = Prefs(this)
        if (push.id != null) {
            prefs.addToInbox(InboxEntry(push.id, push.topic, push.title, push.body, push.sentAt ?: received, received))
            try {
                prefs.api()?.receipt(push.id)
            } catch (e: Exception) {
                Log.w(TAG, "receipt failed: ${e.message}")
            }
        }
    }

    /** FCM registered this installation (first start, or the installation ID changed). */
    override fun onRegistered(installationId: String) {
        val prefs = Prefs(this)
        if (!prefs.paired || installationId == prefs.registeredToken) return
        try {
            prefs.api()?.putToken(installationId)
            prefs.registeredToken = installationId
        } catch (e: Exception) {
            Log.w(TAG, "registration update failed, retried when the app opens: ${e.message}")
        }
    }

    companion object {
        private const val TAG = "PushyPush"
    }
}
