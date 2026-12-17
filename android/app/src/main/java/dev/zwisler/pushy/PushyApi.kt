package dev.zwisler.pushy

import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URI

class ApiException(val status: Int, message: String) : IOException(message)

data class DeviceInfo(val id: Long, val name: String, val topics: List<String>, val lastLatencyMs: Long?) {
    companion object {
        fun fromJson(o: JSONObject) = DeviceInfo(
            id = o.getLong("id"),
            name = o.getString("name"),
            topics = o.optJSONArray("topics").strings(),
            lastLatencyMs = if (o.isNull("last_latency_ms")) null else o.optLong("last_latency_ms"),
        )
    }
}

data class PairResult(val id: Long, val name: String, val secret: String, val firebase: FirebaseConfig)

private fun JSONArray?.strings(): List<String> = if (this == null) emptyList() else (0 until length()).map { getString(it) }

/**
 * Client for the /api/device endpoints of a Pushy server. Blocking: call it from Dispatchers.IO or from
 * the messaging service's worker thread.
 */
class PushyApi(private val server: String, private val secret: String?) {

    fun pair(code: String, name: String): PairResult {
        val o = request("POST", "/api/device/pair", JSONObject().put("code", code).put("name", name))
        return PairResult(o.getLong("id"), o.getString("name"), o.getString("secret"), FirebaseConfig.fromJson(o.getJSONObject("firebase")))
    }

    fun me() = DeviceInfo.fromJson(request("GET", "/api/device/me"))
    fun rename(name: String) = DeviceInfo.fromJson(request("PUT", "/api/device/me", JSONObject().put("name", name)))
    fun unpair() { request("DELETE", "/api/device/me") }
    fun putToken(token: String) { request("PUT", "/api/device/token", JSONObject().put("token", token)) }
    fun subscribe(topic: String) = DeviceInfo.fromJson(request("POST", "/api/device/subscribe", JSONObject().put("topic", topic)))
    fun unsubscribe(topic: String) = DeviceInfo.fromJson(request("POST", "/api/device/unsubscribe", JSONObject().put("topic", topic)))
    fun topics(): List<String> = JSONArray(raw("GET", "/api/device/topics", null)).strings()
    fun receipt(id: String) { request("POST", "/api/device/receipt", JSONObject().put("id", id)) }
    fun test() { request("POST", "/api/device/test") }

    private fun request(method: String, path: String, body: JSONObject? = null): JSONObject =
        JSONObject(raw(method, path, body).ifBlank { "{}" })

    private fun raw(method: String, path: String, body: JSONObject?): String {
        val connection = URI(server.trimEnd('/') + path).toURL().openConnection() as HttpURLConnection
        try {
            connection.requestMethod = method
            connection.connectTimeout = 10_000
            connection.readTimeout = 15_000
            connection.instanceFollowRedirects = false // a redirect means a login page, not the API
            connection.setRequestProperty("Accept", "application/json")
            secret?.let { connection.setRequestProperty("Authorization", "Bearer $it") }
            if (body != null) {
                connection.doOutput = true
                connection.setRequestProperty("Content-Type", "application/json")
                connection.outputStream.use { it.write(body.toString().toByteArray()) }
            }
            val status = connection.responseCode
            val text = (if (status < 400) connection.inputStream else connection.errorStream)
                ?.bufferedReader()?.use { it.readText() }.orEmpty()
            if (status in 300..399) throw ApiException(status, "The server asked for a login. Is /api/device/ excluded from the proxy login?")
            if (status >= 400) {
                val message = runCatching { JSONObject(text).getString("error") }.getOrDefault("HTTP $status")
                throw ApiException(status, message)
            }
            return text
        } finally {
            connection.disconnect()
        }
    }
}
