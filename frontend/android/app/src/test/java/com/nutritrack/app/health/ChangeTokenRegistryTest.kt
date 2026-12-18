package com.nutritrack.app.health

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Per-user change tokens. A file per user, named by the user's id, so one signed-in user's cursor is never read for
 * another. The "files" here are maps shared by the registry instances, so a second registry over the same files is a
 * process restart.
 */
class ChangeTokenRegistryTest {

    private class MemoryStore(private val map: HashMap<String, String>) : KeyValueStore {
        override fun get(key: String): String? = map[key]
        override fun put(key: String, value: String?) {
            if (value == null) map.remove(key) else map[key] = value
        }

        override fun clearAll() {
            map.clear()
        }
    }

    /** Files by name, as SharedPreferences would hold them across restarts. */
    private val files = HashMap<String, HashMap<String, String>>()

    private fun registry(): ChangeTokenRegistry = ChangeTokenRegistry { name ->
        MemoryStore(files.getOrPut(name) { HashMap() })
    }

    @Test
    fun aCursorCommittedForOneUserIsNotReadForAnother() {
        registry().forUser("user-a").commit(HcType.STEPS, "cursor-a")

        assertNull(registry().forUser("user-b").committed(HcType.STEPS))
        assertEquals("cursor-a", registry().forUser("user-a").committed(HcType.STEPS))
    }

    @Test
    fun aRestartWithTheSameUserKeepsTheCursor() {
        registry().forUser("user-a").commit(HcType.HEART_RATE, "token-after-restart")

        // A new registry is a new process: nothing is held in memory.
        assertEquals("token-after-restart", registry().forUser("user-a").committed(HcType.HEART_RATE))
    }

    @Test
    fun clearingOneUserLeavesEveryOtherUnchanged() {
        registry().forUser("user-a").commit(HcType.STEPS, "a")
        registry().forUser("user-b").commit(HcType.STEPS, "b")

        registry().clearUser("user-a")

        assertNull(registry().forUser("user-a").committed(HcType.STEPS))
        assertEquals("b", registry().forUser("user-b").committed(HcType.STEPS))
    }

    @Test
    fun eachUserHasItsOwnFile() {
        registry().forUser("user-a").commit(HcType.STEPS, "a")

        assertTrue(files.containsKey(ChangeTokenRegistry.FILE_PREFIX + "user-a"))
        assertEquals(ChangeTokenRegistry.FILE_PREFIX + "user-a", ChangeTokenRegistry.fileFor("user-a"))
    }

    @Test
    fun aMissingOrMalformedUserIdIsRefusedAndNothingIsOpened() {
        val opened = mutableListOf<String>()
        val refusing = ChangeTokenRegistry { name ->
            opened.add(name)
            MemoryStore(HashMap())
        }

        assertThrows(IllegalArgumentException::class.java) { refusing.forUser(null) }
        assertThrows(IllegalArgumentException::class.java) { refusing.forUser("") }
        assertThrows(IllegalArgumentException::class.java) { refusing.forUser("a|b") }
        assertThrows(IllegalArgumentException::class.java) { refusing.forUser("../escape") }
        assertTrue("no file is opened for a refused id", opened.isEmpty())
    }

    @Test
    fun theLegacyFileIsNotAnyUsersFile() {
        assertTrue(ChangeTokenRegistry.LEGACY_FILE != ChangeTokenRegistry.fileFor("user-a"))
    }
}
