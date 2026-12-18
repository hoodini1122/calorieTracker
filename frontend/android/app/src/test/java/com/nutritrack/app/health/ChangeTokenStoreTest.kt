package com.nutritrack.app.health

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ChangeTokenStoreTest {

    private class MemoryStore : KeyValueStore {
        private val map = HashMap<String, String>()
        override fun get(key: String): String? = map[key]
        override fun put(key: String, value: String?) {
            if (value == null) map.remove(key) else map[key] = value
        }
    }

    private val store = ChangeTokenStore(MemoryStore())

    @Test
    fun neverCommittedType_returnsNull() {
        assertNull(store.committed(HcType.STEPS))
        assertNull(store.tokenForRead(HcType.STEPS))
    }

    @Test
    fun commit_replacesTheToken() {
        store.commit(HcType.STEPS, "first")
        store.commit(HcType.STEPS, "second")

        assertEquals("second", store.committed(HcType.STEPS))
    }

    @Test
    fun pendingToken_isNotReturnedAsCommitted() {
        store.setPending(HcType.HEART_RATE, "paging")

        assertNull(store.committed(HcType.HEART_RATE))
        assertEquals("paging", store.pending(HcType.HEART_RATE))
        assertEquals("paging", store.tokenForRead(HcType.HEART_RATE))
    }

    @Test
    fun commit_clearsPendingAndKeepsOtherTypesSeparate() {
        store.setPending(HcType.STEPS, "steps-pending")
        store.commit(HcType.STEPS, "steps-committed")
        store.commit(HcType.SLEEP_SESSION, "sleep-committed")

        assertNull(store.pending(HcType.STEPS))
        assertEquals("steps-committed", store.tokenForRead(HcType.STEPS))
        assertEquals("sleep-committed", store.committed(HcType.SLEEP_SESSION))
        assertNull(store.committed(HcType.HEART_RATE))
    }

    @Test
    fun clear_forgetsBothSlots() {
        store.commit(HcType.STEPS, "committed")
        store.setPending(HcType.STEPS, "pending")

        store.clear(HcType.STEPS)

        assertNull(store.committed(HcType.STEPS))
        assertNull(store.pending(HcType.STEPS))
    }
}
