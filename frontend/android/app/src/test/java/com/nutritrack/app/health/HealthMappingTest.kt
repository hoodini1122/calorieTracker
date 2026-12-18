package com.nutritrack.app.health

import org.junit.Assert.assertEquals
import org.junit.Test

class HealthMappingTest {

    @Test
    fun availability_sdkAvailable_isAvailable() {
        assertEquals(Availability.AVAILABLE, mapAvailability(SdkState.AVAILABLE, providerInstalled = true))
    }

    @Test
    fun availability_providerMissing_isInstallRequired() {
        assertEquals(
            Availability.INSTALL_REQUIRED,
            mapAvailability(SdkState.PROVIDER_UPDATE_REQUIRED, providerInstalled = false),
        )
    }

    @Test
    fun availability_providerOutdated_isUpdateRequired() {
        assertEquals(
            Availability.UPDATE_REQUIRED,
            mapAvailability(SdkState.PROVIDER_UPDATE_REQUIRED, providerInstalled = true),
        )
    }

    @Test
    fun availability_noProvider_isUnsupported() {
        assertEquals(Availability.UNSUPPORTED, mapAvailability(SdkState.UNAVAILABLE, providerInstalled = false))
    }

    @Test
    fun wireValues_matchTheTypeScriptFacade() {
        assertEquals(
            listOf("available", "install_required", "update_required", "unsupported"),
            Availability.entries.map { it.wire },
        )
    }

    @Test
    fun partialGrant_reportsEveryTypeWithGrantedOrDenied() {
        val granted = setOf(HcType.STEPS.permission, HcType.HEART_RATE.permission)

        val states = permissionStates(granted)

        assertEquals(HcType.entries.size, states.size)
        assertEquals(PermissionState.GRANTED, states[HcType.STEPS])
        assertEquals(PermissionState.GRANTED, states[HcType.HEART_RATE])
        assertEquals(PermissionState.DENIED, states[HcType.SLEEP_SESSION])
        assertEquals(PermissionState.DENIED, states[HcType.BODY_TEMPERATURE])
    }

    @Test
    fun twelveTypes_havePermissionStringsAndServerNames() {
        assertEquals(12, HcType.entries.size)
        assertEquals(HcType.entries.size, HcType.entries.map { it.permission }.toSet().size)
        assertEquals(setOf(HcType.STEPS, HcType.DISTANCE, HcType.ACTIVE_CALORIES, HcType.SLEEP_SESSION), HcType.AGGREGATED)
    }
}
