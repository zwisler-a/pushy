package dev.zwisler.pushy

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ParsingTest {
    @Test
    fun pairingLink() {
        val link = PairingLink.parse("pushy://pair?server=https%3A%2F%2Fpushy.home.zwisler.dev%2F&code=abc_123-x")
        assertEquals(PairingLink("https://pushy.home.zwisler.dev", "abc_123-x"), link)
        assertNull(PairingLink.parse("pushy://pair?server=http%3A%2F%2Fevil&code=x"))
        assertNull(PairingLink.parse("pushy://pair?server=https%3A%2F%2Fa"))
        assertNull(PairingLink.parse("https://pushy.home.zwisler.dev"))
        assertNull(PairingLink.parse("not a link"))
    }

    @Test
    fun pushMessage() {
        val m = PushMessage.from(mapOf(
            "id" to "1", "topic" to "/hermes/alert", "title" to "Deploy", "body" to "failed",
            "priority" to "urgent", "symbol" to "warning", "color" to "#d64545", "sentAt" to "1000",
            "url" to "javascript:alert(1)", "iconUrl" to "https://x/icon.png",
        ))!!
        assertEquals(Priority.URGENT, m.priority)
        assertEquals(0xFFD64545.toInt(), m.color)
        assertEquals(1000L, m.sentAt)
        assertNull(m.url)
        assertEquals("https://x/icon.png", m.iconUrl)
        assertNull(PushMessage.from(mapOf("body" to "no title")))
        assertEquals(Priority.DEFAULT, PushMessage.from(mapOf("title" to "t", "priority" to "loud"))!!.priority)
        assertNull(PushMessage.parseColor("red"))
    }

    @Test
    fun inboxJson() {
        val e = InboxEntry("1", "/t", "Title", "Body", 1_000, 1_250)
        assertEquals(e, InboxEntry.fromJson(e.toJson()))
        assertEquals(250L, e.latencyMs)
    }
}
