package dev.zwisler.pushy.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import dev.zwisler.pushy.Device
import dev.zwisler.pushy.PairingLink
import dev.zwisler.pushy.R

@Composable
fun PairScreen(actions: Actions, onPaired: () -> Unit) {
    val context = LocalContext.current
    var text by remember { mutableStateOf("") }
    val link = PairingLink.parse(text)
    val done = stringResource(R.string.pair_done)

    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(stringResource(R.string.pair_title), style = MaterialTheme.typography.titleLarge)
            Text(stringResource(R.string.pair_steps))
            OutlinedTextField(
                value = text,
                onValueChange = { text = it },
                label = { Text(stringResource(R.string.pair_link_label)) },
                singleLine = true,
                isError = text.isNotBlank() && link == null,
                modifier = Modifier.fillMaxWidth(),
            )
            Button(
                onClick = {
                    actions.run(done) {
                        Device.pair(context, link!!)
                        onPaired()
                    }
                },
                enabled = link != null && !actions.busy,
            ) { Text(stringResource(R.string.pair_button)) }
        }
    }
}
