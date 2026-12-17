package dev.zwisler.pushy

import android.content.Context
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import com.google.firebase.installations.FirebaseInstallations
import com.google.firebase.messaging.FirebaseMessaging
import kotlinx.coroutines.tasks.await
import org.json.JSONObject

/** Firebase options of the server's project; the server hands them out at pairing. */
data class FirebaseConfig(val projectId: String, val appId: String, val apiKey: String, val senderId: String) {
    fun toJson(): String = JSONObject()
        .put("projectId", projectId).put("appId", appId).put("apiKey", apiKey).put("senderId", senderId)
        .toString()

    companion object {
        fun fromJson(json: JSONObject) = FirebaseConfig(
            projectId = json.getString("projectId"),
            appId = json.getString("appId"),
            apiKey = json.getString("apiKey"),
            senderId = json.getString("senderId"),
        )
    }
}

object Firebase {
    fun init(context: Context, config: FirebaseConfig) {
        if (FirebaseApp.getApps(context).isNotEmpty()) return
        val options = FirebaseOptions.Builder()
            .setProjectId(config.projectId)
            .setApplicationId(config.appId)
            .setApiKey(config.apiKey)
            .setGcmSenderId(config.senderId)
            .build()
        FirebaseApp.initializeApp(context, options)
    }

    /**
     * Registers this installation with FCM and returns its Firebase Installation ID (FID), the
     * address the server sends to. Later changes arrive in PushService.onRegistered.
     */
    suspend fun register(): String {
        FirebaseMessaging.getInstance().register().await()
        return FirebaseInstallations.getInstance().id.await()
    }

    suspend fun unregister() {
        try {
            FirebaseMessaging.getInstance().unregister().await()
        } catch (_: Exception) {
            // best effort: the server forgets the device anyway
        }
    }
}
