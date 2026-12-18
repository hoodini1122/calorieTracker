package com.nutritrack.app.health

/** Minimal string store, so the token logic is testable on the JVM (SharedPreferences in production). */
interface KeyValueStore {
    fun get(key: String): String?
    fun put(key: String, value: String?)
}

/**
 * One Health Connect change token per type, in two slots:
 * - pending: the last page's next token, used to continue paging inside one sync;
 * - committed: the token the server has acknowledged (a 2xx), the only one used to start a sync.
 * Paging never moves the committed slot, so a failed upload replays the same changes.
 */
class ChangeTokenStore(private val store: KeyValueStore) {

    fun committed(type: HcType): String? = store.get(committedKey(type))

    fun pending(type: HcType): String? = store.get(pendingKey(type))

    /** The token a read continues from: the pending one if paging, else the committed one. */
    fun tokenForRead(type: HcType): String? = pending(type) ?: committed(type)

    fun setPending(type: HcType, token: String) = store.put(pendingKey(type), token)

    /** Replaces the committed token and drops any pending one that was for this sync. */
    fun commit(type: HcType, token: String) {
        store.put(committedKey(type), token)
        store.put(pendingKey(type), null)
    }

    /** Forgets both slots, e.g. after TOKEN_EXPIRED: the next read backfills from the window. */
    fun clear(type: HcType) {
        store.put(committedKey(type), null)
        store.put(pendingKey(type), null)
    }

    private fun committedKey(type: HcType) = "token.committed.${type.name}"
    private fun pendingKey(type: HcType) = "token.pending.${type.name}"
}
