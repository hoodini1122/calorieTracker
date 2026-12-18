package com.nutritrack.app.health

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ChangeTokenStoreTest {

    private class MemoryStore : KeyValueStore {
        private val map = HashMap<String, String>()
        override fun get(key: String): String? = map[key]
        override fun clearAll() {
            map.clear()
        }

        override fun put(key: String, value: String?) {
            if (value == null) map.remove(key) else map[key] = value
        }
    }

    private val store = ChangeTokenStore(MemoryStore())

    @Test
    fun neverCommittedType_returnsNull() {
        assertNull(store.committed(HcType.STEPS))
    }

    @Test
    fun commit_replacesTheToken() {
        store.commit(HcType.STEPS, "first")
        store.commit(HcType.STEPS, "second")

        assertEquals("second", store.committed(HcType.STEPS))
    }

    @Test
    fun commit_isPerType() {
        store.commit(HcType.STEPS, "steps")
        store.commit(HcType.SLEEP_SESSION, "sleep")

        assertEquals("steps", store.committed(HcType.STEPS))
        assertEquals("sleep", store.committed(HcType.SLEEP_SESSION))
        assertNull(store.committed(HcType.HEART_RATE))
    }

    @Test
    fun clear_forgetsTheCommittedToken() {
        store.commit(HcType.STEPS, "committed")

        store.clear(HcType.STEPS)

        assertNull(store.committed(HcType.STEPS))
    }
}
