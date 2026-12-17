package dev.zwisler.pushy.ui

import java.text.DateFormat
import java.util.Date
import kotlin.math.roundToLong

fun formatLatency(ms: Long?): String = when {
    ms == null -> "–"
    ms < 1_000 -> "$ms ms"
    ms < 60_000 -> "%.1f s".format(ms / 1000.0)
    ms < 3_600_000 -> "${(ms / 60_000.0).roundToLong()} min"
    else -> "%.1f h".format(ms / 3_600_000.0)
}

fun formatTime(ts: Long): String = DateFormat.getTimeInstance(DateFormat.SHORT).format(Date(ts))
