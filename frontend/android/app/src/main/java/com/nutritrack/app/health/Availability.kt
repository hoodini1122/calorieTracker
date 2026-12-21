package com.nutritrack.app.health

/**
 * Health Connect availability as the app sees it. Wire values must equal HC_AVAILABILITY in
 * frontend/src/platform/healthConnect.ts (minus not_native, which only exists on web). Pinned by
 * HealthMappingTest and healthConnect.test.ts; change both together.
 */
enum class Availability(val wire: String) {
    AVAILABLE("available"),
    INSTALL_REQUIRED("install_required"),
    UPDATE_REQUIRED("update_required"),
    UNSUPPORTED("unsupported"),
}

/** The three SDK statuses from HealthConnectClient.getSdkStatus, decoupled for unit tests. */
enum class SdkState { AVAILABLE, PROVIDER_UPDATE_REQUIRED, UNAVAILABLE }

/**
 * SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED covers both a missing provider app (Android 9-13) and an
 * outdated one; the installed flag tells them apart. SDK_UNAVAILABLE means no provider at all.
 */
fun mapAvailability(sdk: SdkState, providerInstalled: Boolean): Availability = when (sdk) {
    SdkState.AVAILABLE -> Availability.AVAILABLE
    SdkState.PROVIDER_UPDATE_REQUIRED ->
        if (providerInstalled) Availability.UPDATE_REQUIRED else Availability.INSTALL_REQUIRED
    SdkState.UNAVAILABLE -> Availability.UNSUPPORTED
}
