package dev.zwisler.pushy.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CenterAlignedTopAppBar
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import dev.zwisler.pushy.Device
import dev.zwisler.pushy.PairingLink
import dev.zwisler.pushy.Prefs
import dev.zwisler.pushy.R
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

/** Runs [block] and shows its error in the snackbar. */
class Actions(private val scope: CoroutineScope, private val snackbar: SnackbarHostState) {
    var busy by mutableStateOf(false)
        private set

    fun run(success: String? = null, block: suspend () -> Unit) {
        scope.launch {
            busy = true
            try {
                block()
                success?.let { snackbar.showSnackbar(it) }
            } catch (e: Exception) {
                snackbar.showSnackbar(e.message ?: e.toString())
            } finally {
                busy = false
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PushyRoot(pendingLink: MutableState<String?>) {
    PushyTheme {
        val context = LocalContext.current
        val snackbar = remember { SnackbarHostState() }
        val scope = rememberCoroutineScope()
        val actions = remember { Actions(scope, snackbar) }
        var paired by remember { mutableStateOf(Prefs(context).paired) }
        val invalidLink = stringResource(R.string.pair_invalid_link)
        val pairDone = stringResource(R.string.pair_done)

        // A pairing link opened the app: pair right away (also replaces an existing pairing).
        LaunchedEffect(pendingLink.value) {
            val text = pendingLink.value ?: return@LaunchedEffect
            pendingLink.value = null
            val link = PairingLink.parse(text)
            if (link == null) {
                snackbar.showSnackbar(invalidLink)
                return@LaunchedEffect
            }
            actions.run(pairDone) {
                if (Prefs(context).paired) Device.unpair(context)
                paired = false
                Device.pair(context, link)
                paired = true
            }
        }

        Scaffold(
            topBar = { CenterAlignedTopAppBar(title = { Text(stringResource(R.string.app_name)) }) },
            snackbarHost = { SnackbarHost(snackbar) },
        ) { padding ->
            Column(
                Modifier
                    .fillMaxSize()
                    .padding(padding)
                    .verticalScroll(rememberScrollState())
                    .padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                if (paired) MainScreen(actions, onUnpaired = { paired = false })
                else PairScreen(actions, onPaired = { paired = true })
            }
        }
    }
}
