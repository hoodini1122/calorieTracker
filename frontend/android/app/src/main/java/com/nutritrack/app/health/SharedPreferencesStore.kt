package com.nutritrack.app.health

import android.content.Context

/** Production [KeyValueStore] backed by a private SharedPreferences file. */
class SharedPreferencesStore(context: Context, name: String = "health_connect_tokens") : KeyValueStore {
    private val prefs = context.getSharedPreferences(name, Context.MODE_PRIVATE)

    override fun get(key: String): String? = prefs.getString(key, null)

    override fun put(key: String, value: String?) {
        prefs.edit().apply {
            if (value == null) remove(key) else putString(key, value)
        }.apply()
    }
}
