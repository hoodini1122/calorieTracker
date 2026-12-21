package com.nutritrack.app.health

/** Minimal string store, so the token logic is testable on the JVM (SharedPreferences in production). */
interface KeyValueStore {
    fun get(key: String): String?
    fun put(key: String, value: String?)

    /** Removes every key of this store. Used when one user's local state is reset. */
    fun clearAll()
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

    /** Forgets every committed token in this store. */
    fun clearAll() {
        store.clearAll()
    }

    private fun committedKey(type: HcType) = "token.committed.${type.name}"
}

/**
 * One [ChangeTokenStore] per signed-in user. The user's id names the store, so a cursor committed for one user is
 * never read for another. The id must be a plain identifier (the JWT `sub`); anything else is refused before any file
 * is opened, and the refusal never echoes the id.
 *
 * This is app-level isolation: separate preference files inside the app's private storage. It is not a security
 * boundary against code that already runs in the app, or against a rooted device.
 *
 * Which plugin calls carry a user id: readChanges, commit and clearChangeTokens. readRange and readDailyTotals do not.
 * They read device-wide Health Connect data and never touch these files.
 */
class ChangeTokenRegistry(private val openStore: (fileName: String) -> KeyValueStore) {

    fun forUser(sub: String?): ChangeTokenStore {
        require(isValidSub(sub)) { "a valid user id is required" }
        return ChangeTokenStore(openStore(fileFor(sub!!)))
    }

    /** Forgets every committed token of one user. Other users' stores are not opened. */
    fun clearUser(sub: String?) {
        forUser(sub).clearAll()
    }

    companion object {
        /** Prefix of the per-user file. Pre-namespace installs used the bare name, which is discarded on upgrade. */
        const val FILE_PREFIX = "health_connect_tokens_"
        const val LEGACY_FILE = "health_connect_tokens"

        private val SUB = Regex("^[A-Za-z0-9_-]{1,128}$")

        fun isValidSub(sub: String?): Boolean = sub != null && SUB.matches(sub)

        fun fileFor(sub: String): String = FILE_PREFIX + sub
    }
}
