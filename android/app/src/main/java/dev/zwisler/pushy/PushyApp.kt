package dev.zwisler.pushy

import android.app.Application

class PushyApp : Application() {
    override fun onCreate() {
        super.onCreate()
        // Runs before PushService when a push starts the process, so Firebase is ready to deliver it.
        Prefs(this).firebase?.let { Firebase.init(this, it) }
    }
}
