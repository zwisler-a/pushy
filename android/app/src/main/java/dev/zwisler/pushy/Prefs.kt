package dev.zwisler.pushy

import android.content.Context
import androidx.core.content.edit
import org.json.JSONArray
import org.json.JSONObject

/** Pairing state and the local list of received notifications. */
class Prefs(context: Context) {
    private val sp = context.applicationContext.getSharedPreferences("pushy", Context.MODE_PRIVATE)

    val server: String? get() = sp.getString("server", null)
    val secret: String? get() = sp.getString("secret", null)
    val paired: Boolean get() = server != null && secret != null
    val firebase: FirebaseConfig?
        get() = sp.getString("firebase", null)?.let { FirebaseConfig.fromJson(JSONObject(it)) }

    /** FCM token the server knows; re-sent when Firebase reports a different one. */
    var registeredToken: String?
        get() = sp.getString("token", null)
        set(value) = sp.edit { putString("token", value) }

    fun savePairing(server: String, secret: String, firebase: FirebaseConfig) = sp.edit {
        putString("server", server)
        putString("secret", secret)
        putString("firebase", firebase.toJson())
        remove("token")
    }

    fun clear() = sp.edit { clear() }

    fun api(): PushyApi? {
        val s = server ?: return null
        return PushyApi(s, secret)
    }

    // --- received notifications (newest first), shown in the app with their delivery time ---
    fun inbox(): List<InboxEntry> {
        val array = JSONArray(sp.getString("inbox", "[]"))
        return (0 until array.length()).map { InboxEntry.fromJson(array.getJSONObject(it)) }
    }

    @Synchronized
    fun addToInbox(entry: InboxEntry) {
        val entries = listOf(entry) + inbox().filter { it.id != entry.id }.take(MAX_INBOX - 1)
        sp.edit { putString("inbox", JSONArray(entries.map { it.toJson() }).toString()) }
    }

    companion object {
        const val MAX_INBOX = 30
    }
}

data class InboxEntry(val id: String, val topic: String, val title: String, val body: String, val sentAt: Long, val receivedAt: Long) {
    val latencyMs: Long get() = (receivedAt - sentAt).coerceAtLeast(0)

    fun toJson(): JSONObject = JSONObject()
        .put("id", id).put("topic", topic).put("title", title).put("body", body)
        .put("sentAt", sentAt).put("receivedAt", receivedAt)

    companion object {
        fun fromJson(o: JSONObject) = InboxEntry(
            o.getString("id"), o.optString("topic"), o.optString("title"), o.optString("body"),
            o.optLong("sentAt"), o.optLong("receivedAt"),
        )
    }
}
