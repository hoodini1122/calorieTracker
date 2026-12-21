package com.nutritrack.app.health

/**
 * The 12 Health Connect data types the app reads. Names match the server's sync types in
 * plan §4.3 (POST /api/health/sync/{type}); permissions are the manifest read strings.
 */
enum class HcType(val permission: String) {
    STEPS("android.permission.health.READ_STEPS"),
    DISTANCE("android.permission.health.READ_DISTANCE"),
    ACTIVE_CALORIES("android.permission.health.READ_ACTIVE_CALORIES_BURNED"),
    EXERCISE_SESSION("android.permission.health.READ_EXERCISE"),
    SLEEP_SESSION("android.permission.health.READ_SLEEP"),
    HEART_RATE("android.permission.health.READ_HEART_RATE"),
    RESTING_HEART_RATE("android.permission.health.READ_RESTING_HEART_RATE"),
    HRV_RMSSD("android.permission.health.READ_HEART_RATE_VARIABILITY"),
    OXYGEN_SATURATION("android.permission.health.READ_OXYGEN_SATURATION"),
    RESPIRATORY_RATE("android.permission.health.READ_RESPIRATORY_RATE"),
    BLOOD_PRESSURE("android.permission.health.READ_BLOOD_PRESSURE"),
    BODY_TEMPERATURE("android.permission.health.READ_BODY_TEMPERATURE");

    companion object {
        fun fromName(name: String): HcType =
            entries.firstOrNull { it.name == name }
                ?: throw IllegalArgumentException("unknown health type: $name")

        /** Types whose daily totals the device sends (aggregate()). */
        val AGGREGATED: Set<HcType> = setOf(STEPS, DISTANCE, ACTIVE_CALORIES, SLEEP_SESSION)
    }
}

enum class PermissionState { GRANTED, DENIED }

/** Every type gets an entry: a type the user did not grant reads as DENIED, never absent. */
fun permissionStates(granted: Set<String>): Map<HcType, PermissionState> =
    HcType.entries.associateWith { type ->
        if (type.permission in granted) PermissionState.GRANTED else PermissionState.DENIED
    }
