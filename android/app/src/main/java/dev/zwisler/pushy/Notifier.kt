package dev.zwisler.pushy

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationChannelGroup
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.core.net.toUri
import java.net.HttpURLConnection
import java.net.URI

/** Builds notifications: one channel per topic, so sound/importance can be set per topic in Android settings. */
class Notifier(private val context: Context) {
    private val manager = context.getSystemService(NotificationManager::class.java)

    fun channelId(topic: String) = "topic:$topic"

    private fun ensureChannel(topic: String, priority: Priority): String {
        val id = channelId(topic)
        if (manager.getNotificationChannel(id) == null) {
            manager.createNotificationChannelGroup(NotificationChannelGroup(GROUP, context.getString(R.string.channel_group_topics)))
            // The importance of the first message decides; afterwards the user owns the channel settings.
            val channel = NotificationChannel(id, topic, priority.importance).apply {
                group = GROUP
                description = context.getString(R.string.channel_description, topic)
                enableVibration(priority >= Priority.DEFAULT)
            }
            manager.createNotificationChannel(channel)
        }
        return id
    }

    fun canNotify(): Boolean =
        (Build.VERSION.SDK_INT < 33 ||
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) &&
            NotificationManagerCompat.from(context).areNotificationsEnabled()

    fun show(m: PushMessage) {
        val channel = ensureChannel(m.topic, m.priority)
        val key = m.tag ?: m.id ?: System.currentTimeMillis().toString()
        val open = if (m.url != null) Intent(Intent.ACTION_VIEW, m.url.toUri())
        else Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        val pending = PendingIntent.getActivity(context, key.hashCode(), open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

        val builder = NotificationCompat.Builder(context, channel)
            .setSmallIcon(Symbols.icon(m.symbol))
            .setContentTitle(m.title)
            .setContentText(m.body)
            .setSubText(m.topic.takeIf { it != "/" })
            .setStyle(NotificationCompat.BigTextStyle().bigText(m.body))
            .setContentIntent(pending)
            .setAutoCancel(true)
            .setCategory(if (m.priority == Priority.URGENT) NotificationCompat.CATEGORY_ALARM else NotificationCompat.CATEGORY_MESSAGE)
        m.sentAt?.let { builder.setWhen(it).setShowWhen(true) }
        m.color?.let { builder.setColor(it) }
        m.iconUrl?.let { url -> download(url, 256)?.let { builder.setLargeIcon(it) } }
        m.imageUrl?.let { url ->
            download(url, 1024)?.let { builder.setStyle(NotificationCompat.BigPictureStyle().bigPicture(it).setSummaryText(m.body)) }
        }
        if (canNotify()) {
            @Suppress("MissingPermission") // checked in canNotify()
            NotificationManagerCompat.from(context).notify(key, 0, builder.build())
        }
    }

    /** Downloads an image for the notification, scaled down to about [maxSize] px; null on any problem. */
    private fun download(url: String, maxSize: Int): Bitmap? = runCatching {
        val connection = URI(url).toURL().openConnection() as HttpURLConnection
        connection.connectTimeout = 5_000
        connection.readTimeout = 5_000
        try {
            val bytes = connection.inputStream.use { input ->
                val out = java.io.ByteArrayOutputStream()
                val buffer = ByteArray(16 * 1024)
                while (out.size() < MAX_IMAGE_BYTES) {
                    val n = input.read(buffer)
                    if (n < 0) break
                    out.write(buffer, 0, n)
                }
                out.toByteArray()
            }
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
            var sample = 1
            while (bounds.outWidth / (sample * 2) >= maxSize || bounds.outHeight / (sample * 2) >= maxSize) sample *= 2
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sample })
        } finally {
            connection.disconnect()
        }
    }.getOrNull()

    companion object {
        private const val GROUP = "topics"
        private const val MAX_IMAGE_BYTES = 5 * 1024 * 1024
    }
}
