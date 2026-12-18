package com.nutritrack.app.health

/** Minimal string store, so the token logic is testable on the JVM (SharedPreferences in production). */
interface KeyValueStore {
    fun get(key: String): String?
    fun put(key: String, value: String?)
}

/**
 * The committed Health Connect change token per type: the last cursor the server has acknowledged
 * (a 2xx). Only [commit] moves it, so a failed upload leaves it where it was and the next sync
 * replays the same changes.
 *
 * Paging does not live here. A read takes its cursor from the caller (see the plugin's readChanges):
 * the caller passes the committed token, or the previous page's next token within one sync. Keeping
 * the cursor in the caller means a failed sync cannot skip changes by continuing from a token that
 * was never accepted.
 */
class ChangeTokenStore(private val store: KeyValueStore) {

    fun committed(type: HcType): String? = store.get(committedKey(type))

    /** Replaces the committed token. Called only after the server accepted the matching batch. */
    fun commit(type: HcType, token: String) {
        store.put(committedKey(type), token)
    }

    /** Forgets the committed token, e.g. after TOKEN_EXPIRED: the next read backfills the window. */
    fun clear(type: HcType) {
        store.put(committedKey(type), null)
    }

    private fun committedKey(type: HcType) = "token.committed.${type.name}"
}
