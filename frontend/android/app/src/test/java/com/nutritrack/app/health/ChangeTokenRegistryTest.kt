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

    /**
     * A token read for a missing or malformed user id is refused before any file is opened. The check is on the file
     * system stand-in: no token file is created, and no read is attempted, for any refused id. The exception alone would
     * not show that, so the test looks at what was opened and what exists afterwards.
     */
    @Test
    fun aMissingOrMalformedUserIdRefusesTheTokenReadBeforeAnyFileIsOpened() {
        val opened = mutableListOf<String>()
        val recordingRegistry = ChangeTokenRegistry { name ->
            opened.add(name)
            MemoryStore(files.getOrPut(name) { HashMap() })
        }
        val refusedIds = listOf(null, "", "a|b", "../escape", "user a", "x".repeat(129), "dev/sub")

        for (id in refusedIds) {
            assertThrows("refused: $id", IllegalArgumentException::class.java) {
                recordingRegistry.forUser(id).committed(HcType.STEPS)
            }
        }

        assertTrue("no read is attempted for a refused id", opened.isEmpty())
        assertTrue("no token file is created for a refused id", files.isEmpty())
    }

    @Test
    fun aValidUserIdOpensExactlyOneNamedFile() {
        val opened = mutableListOf<String>()
        val recordingRegistry = ChangeTokenRegistry { name ->
            opened.add(name)
            MemoryStore(files.getOrPut(name) { HashMap() })
        }

        recordingRegistry.forUser("103948576").committed(HcType.STEPS)

        assertEquals(listOf(ChangeTokenRegistry.FILE_PREFIX + "103948576"), opened)
    }

    @Test
    fun theLegacyFileIsNotAnyUsersFile() {
        assertTrue(ChangeTokenRegistry.LEGACY_FILE != ChangeTokenRegistry.fileFor("user-a"))
    }
}
