package dev.zwisler.pushy

import java.net.URI
import java.net.URLDecoder

/** pushy://pair?server=https%3A%2F%2Fpushy.example.com&code=abc, created by the web app. */
data class PairingLink(val server: String, val code: String) {
    companion object {
        fun parse(text: String): PairingLink? {
            val uri = runCatching { URI(text.trim()) }.getOrNull() ?: return null
            if (uri.scheme != "pushy" || uri.host != "pair") return null
            val params = (uri.rawQuery ?: return null).split("&").mapNotNull { part ->
                val i = part.indexOf('=')
                if (i <= 0) null else part.substring(0, i) to URLDecoder.decode(part.substring(i + 1), "UTF-8")
            }.toMap()
            val server = params["server"]?.trimEnd('/') ?: return null
            val code = params["code"]?.takeIf { it.isNotBlank() } ?: return null
            if (!server.startsWith("https://")) return null
            return PairingLink(server, code)
        }
    }
}
