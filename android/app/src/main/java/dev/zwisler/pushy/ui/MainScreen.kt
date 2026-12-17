package dev.zwisler.pushy.ui

import android.Manifest
import android.content.Intent
import android.os.Build
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.AssistChip
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.InputChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.net.toUri
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import dev.zwisler.pushy.Device
import dev.zwisler.pushy.DeviceInfo
import dev.zwisler.pushy.InboxEntry
import dev.zwisler.pushy.Notifier
import dev.zwisler.pushy.Prefs
import dev.zwisler.pushy.R
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun MainScreen(actions: Actions, onUnpaired: () -> Unit) {
    val context = LocalContext.current
    val prefs = remember { Prefs(context) }
    var device by remember { mutableStateOf<DeviceInfo?>(null) }
    var knownTopics by remember { mutableStateOf(emptyList<String>()) }
    var inbox by remember { mutableStateOf(prefs.inbox()) }
    var canNotify by remember { mutableStateOf(Notifier(context).canNotify()) }
    var unrestricted by remember { mutableStateOf(Device.ignoresBatteryOptimizations(context)) }
    var refresh by remember { mutableIntStateOf(0) }
    val testSent = stringResource(R.string.test_sent)

    // Settings may change while the app is in the background (permission screens): re-check on resume.
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) {
        canNotify = Notifier(context).canNotify()
        unrestricted = Device.ignoresBatteryOptimizations(context)
        inbox = prefs.inbox()
        refresh++
    }
    LaunchedEffect(refresh) {
        runCatching {
            Device.syncToken(context)
            withContext(Dispatchers.IO) {
                val api = prefs.api()!!
                device = api.me()
                knownTopics = api.topics()
            }
        }.onFailure { e ->
            if ((e as? dev.zwisler.pushy.ApiException)?.status == 401) {
                prefs.clear()
                onUnpaired()
            }
        }
    }

    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {
        canNotify = Notifier(context).canNotify()
    }

    // --- status ---
    if (!canNotify || !unrestricted) {
        Card(Modifier.fillMaxWidth()) {
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (!canNotify) {
                    Text(stringResource(R.string.status_notifications_off))
                    Button(onClick = {
                        if (Build.VERSION.SDK_INT >= 33) permission.launch(Manifest.permission.POST_NOTIFICATIONS)
                        else context.startActivity(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                            .putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName))
                    }) { Text(stringResource(R.string.status_allow_notifications)) }
                }
                if (!unrestricted) {
                    Text(stringResource(R.string.status_battery))
                    Button(onClick = {
                        context.startActivity(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, "package:${context.packageName}".toUri()))
                    }) { Text(stringResource(R.string.status_allow_background)) }
                }
            }
        }
    }

    // --- this device ---
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            val d = device
            if (d == null) {
                Text(stringResource(R.string.loading))
            } else {
                var name by remember(d.name) { mutableStateOf(d.name) }
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(name, { name = it }, label = { Text(stringResource(R.string.device_name)) },
                        singleLine = true, modifier = Modifier.weight(1f))
                    TextButton(
                        onClick = { actions.run { device = withContext(Dispatchers.IO) { prefs.api()!!.rename(name.trim()) } } },
                        enabled = name.isNotBlank() && name.trim() != d.name && !actions.busy,
                    ) { Text(stringResource(R.string.save)) }
                }
                Text(stringResource(R.string.last_delivery, formatLatency(d.lastLatencyMs)), style = MaterialTheme.typography.bodySmall)

                Text(stringResource(R.string.topics), style = MaterialTheme.typography.titleMedium)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    d.topics.forEach { topic ->
                        InputChip(
                            selected = true,
                            onClick = { actions.run { device = withContext(Dispatchers.IO) { prefs.api()!!.unsubscribe(topic) } } },
                            label = { Text(topic) },
                            trailingIcon = { Text("×") },
                        )
                    }
                }
                var topic by remember { mutableStateOf("") }
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(topic, { topic = it }, label = { Text(stringResource(R.string.topic_hint)) },
                        singleLine = true, modifier = Modifier.weight(1f))
                    TextButton(
                        onClick = {
                            val t = topic.trim()
                            actions.run {
                                device = withContext(Dispatchers.IO) { prefs.api()!!.subscribe(t) }
                                topic = ""
                            }
                        },
                        enabled = topic.isNotBlank() && !actions.busy,
                    ) { Text(stringResource(R.string.subscribe)) }
                }
                val suggestions = knownTopics.filter { it !in d.topics }
                if (suggestions.isNotEmpty()) {
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        suggestions.forEach { s ->
                            AssistChip(onClick = { topic = s }, label = { Text("+ $s") })
                        }
                    }
                }
            }
        }
    }

    // --- actions ---
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Button(
            onClick = { actions.run(testSent) { withContext(Dispatchers.IO) { prefs.api()!!.test() } } },
            enabled = !actions.busy,
        ) { Text(stringResource(R.string.send_test)) }
        OutlinedButton(onClick = {
            context.startActivity(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName))
        }) { Text(stringResource(R.string.notification_settings)) }
    }

    // --- received ---
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(stringResource(R.string.received), style = MaterialTheme.typography.titleMedium)
            if (inbox.isEmpty()) Text(stringResource(R.string.received_empty), style = MaterialTheme.typography.bodySmall)
            inbox.forEachIndexed { i, entry ->
                if (i > 0) HorizontalDivider()
                InboxRow(entry)
            }
        }
    }

    // --- unpair ---
    var confirm by remember { mutableStateOf(false) }
    TextButton(onClick = { confirm = true }) { Text(stringResource(R.string.unpair)) }
    if (confirm) {
        AlertDialog(
            onDismissRequest = { confirm = false },
            title = { Text(stringResource(R.string.unpair)) },
            text = { Text(stringResource(R.string.unpair_confirm, prefs.server.orEmpty())) },
            confirmButton = {
                TextButton(onClick = {
                    confirm = false
                    actions.run { Device.unpair(context); onUnpaired() }
                }) { Text(stringResource(R.string.unpair)) }
            },
            dismissButton = { TextButton(onClick = { confirm = false }) { Text(stringResource(R.string.cancel)) } },
        )
    }
    Text(prefs.server.orEmpty(), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
}

@Composable
private fun InboxRow(entry: InboxEntry) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(entry.title, style = MaterialTheme.typography.bodyLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text("${entry.topic} · ${entry.body}", style = MaterialTheme.typography.bodySmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        Column(horizontalAlignment = Alignment.End) {
            Text(formatTime(entry.receivedAt), style = MaterialTheme.typography.bodySmall)
            Text(formatLatency(entry.latencyMs), style = MaterialTheme.typography.labelMedium,
                color = if (entry.latencyMs < 5_000) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.error)
        }
    }
}
