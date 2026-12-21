package com.nutritrack.app.health

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * One source of truth for the availability strings: frontend/src/platform/healthAvailability.contract.json.
 * The TypeScript facade imports that file, and this test reads the same file, so a Kotlin state that is
 * not in the contract (or a contract string with no Kotlin state) fails the unit tests.
 */
class AvailabilityContractTest {

    private val contractFile = File("../../src/platform/healthAvailability.contract.json")

    /** The file is a flat JSON array of strings; parsed here to avoid android.jar's org.json stub. */
    private fun contractStrings(): List<String> =
        Regex("\"([^\"]+)\"").findAll(contractFile.readText()).map { it.groupValues[1] }.toList()

    @Test
    fun contractFile_isFoundFromTheAppModule() {
        assertEquals(true, contractFile.exists())
    }

    @Test
    fun kotlinStates_plusNotNative_equalTheContractExactly() {
        val kotlin = Availability.entries.map { it.wire } + "not_native"
        assertEquals(contractStrings(), kotlin)
    }
}
