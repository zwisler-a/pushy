package dev.zwisler.pushy

import android.content.Context
import android.os.Build
import android.os.PowerManager
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** App-level actions shared by the screens. */
object Device {
    fun defaultName(): String {
        val maker = Build.MANUFACTURER.replaceFirstChar { it.uppercase() }
        return if (Build.MODEL.startsWith(maker, ignoreCase = true)) Build.MODEL else "$maker ${Build.MODEL}"
    }

    fun ignoresBatteryOptimizations(context: Context): Boolean =
        context.getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(context.packageName)

    suspend fun pair(context: Context, link: PairingLink) = withContext(Dispatchers.IO) {
        val result = PushyApi(link.server, null).pair(link.code, defaultName())
        val prefs = Prefs(context)
        prefs.savePairing(link.server, result.secret, result.firebase)
        Firebase.init(context.applicationContext, result.firebase)
        syncToken(context)
    }

    /** Registers with FCM and sends the installation ID to the server if it does not know it yet. */
    suspend fun syncToken(context: Context) = withContext(Dispatchers.IO) {
        val prefs = Prefs(context)
        val api = prefs.api() ?: return@withContext
        val fid = Firebase.register()
        if (fid != prefs.registeredToken) {
            api.putToken(fid)
            prefs.registeredToken = fid
        }
    }

    suspend fun unpair(context: Context) = withContext(Dispatchers.IO) {
        val prefs = Prefs(context)
        try {
            prefs.api()?.unpair()
        } catch (_: Exception) {
            // offline or already removed on the server: unpair locally anyway
        }
        Firebase.unregister()
        prefs.clear()
    }
}
