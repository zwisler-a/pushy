package dev.zwisler.pushy

/** A notification as sent by the Pushy server in the FCM data payload. */
data class PushMessage(
    val id: String?,
    val topic: String,
    val title: String,
    val body: String,
    val url: String?,
    val imageUrl: String?,
    val iconUrl: String?,
    val tag: String?,
    val symbol: String?,
    val color: Int?,
    val priority: Priority,
    val sentAt: Long?,
) {
    companion object {
        fun from(data: Map<String, String>): PushMessage? {
            val title = data["title"] ?: return null
            return PushMessage(
                id = data["id"],
                topic = data["topic"] ?: "/",
                title = title,
                body = data["body"].orEmpty(),
                url = data["url"]?.takeIf { it.startsWith("https://") },
                imageUrl = data["imageUrl"]?.takeIf { it.startsWith("https://") },
                iconUrl = data["iconUrl"]?.takeIf { it.startsWith("https://") },
                tag = data["tag"],
                symbol = data["symbol"],
                color = data["color"]?.let(::parseColor),
                priority = Priority.from(data["priority"]),
                sentAt = data["sentAt"]?.toLongOrNull(),
            )
        }

        /** "#rrggbb" -> opaque ARGB int, without android.graphics so it is unit-testable. */
        fun parseColor(value: String): Int? {
            if (!Regex("^#[0-9a-fA-F]{6}$").matches(value)) return null
            return (0xFF000000 or value.substring(1).toLong(16)).toInt()
        }
    }
}

enum class Priority(val importance: Int, val label: String) {
    // Values of NotificationManager.IMPORTANCE_*
    MIN(1, "Min"), LOW(2, "Low"), DEFAULT(3, "Default"), HIGH(4, "High"), URGENT(4, "Urgent");

    companion object {
        fun from(value: String?): Priority = entries.firstOrNull { it.name.equals(value, ignoreCase = true) } ?: DEFAULT
    }
}
