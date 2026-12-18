package com.nutritrack.app.health

import androidx.health.connect.client.records.ActiveCaloriesBurnedRecord
import androidx.health.connect.client.records.BloodPressureRecord
import androidx.health.connect.client.records.BodyTemperatureRecord
import androidx.health.connect.client.records.DistanceRecord
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.HeartRateRecord
import androidx.health.connect.client.records.HeartRateVariabilityRmssdRecord
import androidx.health.connect.client.records.OxygenSaturationRecord
import androidx.health.connect.client.records.RespiratoryRateRecord
import androidx.health.connect.client.records.RestingHeartRateRecord
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.records.metadata.Metadata
import androidx.health.connect.client.units.Energy
import androidx.health.connect.client.units.Length
import androidx.health.connect.client.units.Percentage
import androidx.health.connect.client.units.Pressure
import androidx.health.connect.client.units.Temperature
import java.time.Instant
import java.time.ZoneOffset
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class RecordMapperTest {

    private val start: Instant = Instant.parse("2026-12-18T06:00:00Z")
    private val end: Instant = Instant.parse("2026-12-18T06:01:00Z")
    private val amsterdam = ZoneOffset.ofHours(1)

    // Metadata's constructor is internal to the library; the public factory gives the id, and the
    // library stamps lastModifiedTime itself, so the assertions read the values back from it.
    private val meta: Metadata = Metadata.unknownRecordingMethodWithId("hc-1")

    private fun metadata(): Metadata = meta

    /** Every §4.3 key is present, so the contract is the same for all 12 types. */
    private val contractKeys = setOf(
        "id", "lastModified", "dataOrigin", "start", "end", "startOffsetSec", "endOffsetSec",
        "value", "value2", "subtype", "location", "title", "samples", "stages",
    )

    private fun assertContract(upsert: Map<String, Any?>?) {
        requireNotNull(upsert)
        assertEquals(contractKeys, upsert.keys)
        assertEquals(meta.id, upsert["id"])
        assertEquals(meta.lastModifiedTime.toString(), upsert["lastModified"])
        assertEquals(meta.dataOrigin.packageName, upsert["dataOrigin"])
    }

    @Test
    fun steps_mapToCountWithOffsetsCarriedSeparately() {
        val upsert = RecordMapper.toUpsert(
            StepsRecord(
                count = 4200L,
                startTime = start,
                startZoneOffset = amsterdam,
                endTime = end,
                endZoneOffset = amsterdam,
                metadata = metadata(),
            ),
        )
        assertContract(upsert)
        assertEquals(4200.0, upsert!!["value"])
        assertEquals("2026-12-18T06:00:00Z", upsert["start"])
        assertEquals("2026-12-18T06:01:00Z", upsert["end"])
        assertEquals(3600, upsert["startOffsetSec"])
        assertEquals(3600, upsert["endOffsetSec"])
    }

    @Test
    fun distance_isMetres() {
        val upsert = RecordMapper.toUpsert(
            DistanceRecord(
                distance = Length.meters(1250.5),
                startTime = start,
                startZoneOffset = null,
                endTime = end,
                endZoneOffset = null,
                metadata = metadata(),
            ),
        )
        assertContract(upsert)
        assertEquals(1250.5, upsert!!["value"])
    }

    @Test
    fun activeCalories_isKilocalories() {
        val upsert = RecordMapper.toUpsert(
            ActiveCaloriesBurnedRecord(
                energy = Energy.kilocalories(180.0),
                startTime = start,
                startZoneOffset = null,
                endTime = end,
                endZoneOffset = null,
                metadata = metadata(),
            ),
        )
        assertContract(upsert)
        assertEquals(180.0, upsert!!["value"])
    }

    @Test
    fun exercise_carriesTypeAndTitleAndLeavesValueForTheServer() {
        val upsert = RecordMapper.toUpsert(
            ExerciseSessionRecord(
                exerciseType = 56,
                title = "Morning run",
                startTime = start,
                startZoneOffset = null,
                endTime = end,
                endZoneOffset = null,
                metadata = metadata(),
            ),
        )
        assertContract(upsert)
        assertEquals(56L, upsert!!["subtype"])
        assertEquals("Morning run", upsert["title"])
        assertNull(upsert["value"])
    }

    @Test
    fun sleep_mapsStagesWithUtcTimes() {
        val upsert = RecordMapper.toUpsert(
            SleepSessionRecord(
                title = null,
                notes = null,
                stages = listOf(
                    SleepSessionRecord.Stage(startTime = start, endTime = end, stage = 5),
                ),
                startTime = start,
                startZoneOffset = null,
                endTime = end,
                endZoneOffset = null,
                metadata = metadata(),
            ),
        )
        assertContract(upsert)
        @Suppress("UNCHECKED_CAST")
        val stages = upsert!!["stages"] as List<Map<String, Any?>>
        assertEquals(
            listOf(mapOf("start" to "2026-12-18T06:00:00Z", "end" to "2026-12-18T06:01:00Z", "stage" to 5L)),
            stages,
        )
    }

    @Test
    fun heartRate_mapsSeriesSamplesInBpm() {
        val upsert = RecordMapper.toUpsert(
            HeartRateRecord(
                startTime = start,
                startZoneOffset = null,
                endTime = end,
                endZoneOffset = null,
                samples = listOf(HeartRateRecord.Sample(time = start.plusSeconds(15), beatsPerMinute = 71L)),
                metadata = metadata(),
            ),
        )
        assertContract(upsert)
        @Suppress("UNCHECKED_CAST")
        val samples = upsert!!["samples"] as List<Map<String, Any?>>
        assertEquals(listOf(mapOf("t" to "2026-12-18T06:00:15Z", "bpm" to 71L)), samples)
        assertNull(upsert["value"])
    }

    @Test
    fun restingHeartRate_isInstantWithStartEqualEnd() {
        val upsert = RecordMapper.toUpsert(
            RestingHeartRateRecord(
                time = start,
                zoneOffset = amsterdam,
                beatsPerMinute = 58L,
                metadata = metadata(),
            ),
        )
        assertContract(upsert)
        assertEquals(58.0, upsert!!["value"])
        assertEquals(upsert["start"], upsert["end"])
        assertEquals(3600, upsert["startOffsetSec"])
    }

    @Test
    fun hrv_isMilliseconds() {
        val upsert = RecordMapper.toUpsert(
            HeartRateVariabilityRmssdRecord(
                time = start,
                zoneOffset = null,
                heartRateVariabilityMillis = 42.5,
                metadata = metadata(),
            ),
        )
        assertContract(upsert)
        assertEquals(42.5, upsert!!["value"])
    }

    @Test
    fun oxygenSaturation_isPercent() {
        val upsert = RecordMapper.toUpsert(
            OxygenSaturationRecord(
                time = start,
                zoneOffset = null,
                percentage = Percentage(97.0),
                metadata = metadata(),
            ),
        )
        assertContract(upsert)
        assertEquals(97.0, upsert!!["value"])
    }

    @Test
    fun respiratoryRate_isBreathsPerMinute() {
        val upsert = RecordMapper.toUpsert(
            RespiratoryRateRecord(time = start, zoneOffset = null, rate = 14.0, metadata = metadata()),
        )
        assertContract(upsert)
        assertEquals(14.0, upsert!!["value"])
    }

    @Test
    fun bloodPressure_mapsSystolicToValueAndDiastolicToValue2() {
        val upsert = RecordMapper.toUpsert(
            BloodPressureRecord(
                time = start,
                zoneOffset = null,
                systolic = Pressure.millimetersOfMercury(120.0),
                diastolic = Pressure.millimetersOfMercury(80.0),
                bodyPosition = 2,
                measurementLocation = 3,
                metadata = metadata(),
            ),
        )
        assertContract(upsert)
        assertEquals(120.0, upsert!!["value"])
        assertEquals(80.0, upsert["value2"])
        assertEquals(2L, upsert["subtype"])
        assertEquals(3L, upsert["location"])
    }

    @Test
    fun bodyTemperature_isCelsiusWithLocation() {
        val upsert = RecordMapper.toUpsert(
            BodyTemperatureRecord(
                time = start,
                zoneOffset = null,
                temperature = Temperature.celsius(36.6),
                measurementLocation = 1,
                metadata = metadata(),
            ),
        )
        assertContract(upsert)
        assertEquals(36.6, upsert!!["value"])
        assertEquals(1L, upsert["location"])
    }

    @Test
    fun nullZoneOffset_mapsToNull() {
        val upsert = RecordMapper.toUpsert(
            RespiratoryRateRecord(time = start, zoneOffset = null, rate = 14.0, metadata = metadata()),
        )
        assertNull(upsert!!["startOffsetSec"])
        assertNull(upsert["endOffsetSec"])
    }

    @Test
    fun timestampsStayUtcWhileOffsetTravelsSeparately() {
        val upsert = RecordMapper.toUpsert(
            RespiratoryRateRecord(time = start, zoneOffset = amsterdam, rate = 14.0, metadata = metadata()),
        )
        assertEquals("2026-12-18T06:00:00Z", upsert!!["start"])
        assertEquals(3600, upsert["startOffsetSec"])
    }

    @Test
    fun heartRate_over20kSamples_isDownsampledToTheCap_keepingFirstAndLast() {
        val samples = (0 until 50_000).map { i ->
            HeartRateRecord.Sample(time = start.plusSeconds(i.toLong()), beatsPerMinute = 60L + (i % 90))
        }
        val upsert = RecordMapper.toUpsert(
            HeartRateRecord(
                startTime = start,
                startZoneOffset = null,
                endTime = start.plusSeconds(50_000L),
                endZoneOffset = null,
                samples = samples,
                metadata = metadata(),
            ),
        )
        @Suppress("UNCHECKED_CAST")
        val out = upsert!!["samples"] as List<Map<String, Any?>>

        assertTrue(out.size <= SampleDownsampler.MAX_SAMPLES_PER_ENVELOPE)
        assertEquals(mapOf("t" to "2026-12-18T06:00:00Z", "bpm" to 60L), out.first())
        assertEquals(mapOf("t" to samples.last().time.toString(), "bpm" to samples.last().beatsPerMinute), out.last())
        assertEquals(upsert["start"], "2026-12-18T06:00:00Z")
    }

    @Test
    fun heartRate_downsampled_keepsPeakAndTroughOffTheStep_andTheSameEnvelope() {
        val n = 50_000
        val samples = (0 until n).map { i ->
            val bpm = when (i) {
                20_002 -> 200L // peak, off the every-3rd boundary
                30_001 -> 30L // trough, off the boundary
                else -> 70L
            }
            HeartRateRecord.Sample(time = start.plusSeconds(i.toLong()), beatsPerMinute = bpm)
        }
        val upsert = RecordMapper.toUpsert(
            HeartRateRecord(
                startTime = start,
                startZoneOffset = null,
                endTime = start.plusSeconds(n.toLong()),
                endZoneOffset = null,
                samples = samples,
                metadata = metadata(),
            ),
        )
        @Suppress("UNCHECKED_CAST")
        val out = upsert!!["samples"] as List<Map<String, Any?>>
        val bpms = out.map { it["bpm"] as Long }

        assertTrue(out.size <= SampleDownsampler.MAX_SAMPLES_PER_ENVELOPE)
        assertEquals(200L, bpms.maxOrNull())
        assertEquals(30L, bpms.minOrNull())
        assertEquals(upsert["start"], "2026-12-18T06:00:00Z")
        assertEquals(upsert["end"], start.plusSeconds(n.toLong()).toString())
        assertEquals(samples.first().time.toString(), out.first()["t"])
        assertEquals(samples.last().time.toString(), out.last()["t"])
    }
}
