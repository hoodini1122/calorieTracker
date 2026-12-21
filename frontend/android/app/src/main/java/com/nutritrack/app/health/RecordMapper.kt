package com.nutritrack.app.health

import androidx.health.connect.client.records.ActiveCaloriesBurnedRecord
import androidx.health.connect.client.records.BloodPressureRecord
import androidx.health.connect.client.records.BodyTemperatureRecord
import androidx.health.connect.client.records.DistanceRecord
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.HeartRateRecord
import androidx.health.connect.client.records.HeartRateVariabilityRmssdRecord
import androidx.health.connect.client.records.OxygenSaturationRecord
import androidx.health.connect.client.records.Record
import androidx.health.connect.client.records.RespiratoryRateRecord
import androidx.health.connect.client.records.RestingHeartRateRecord
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.records.StepsRecord
import java.time.Instant

/**
 * Health Connect record -> the plan §4.3 upsert object, in canonical units. Pure Kotlin on purpose:
 * no Android types, so it is unit-tested on the JVM.
 *
 * Timestamps are UTC instants; the zone offset travels separately in seconds (null when the record
 * has none). Instant records send start = end = time.
 */
object RecordMapper {

    /** Maps one record to the upsert object; returns null for a type the app does not sync. */
    fun toUpsert(record: Record): Map<String, Any?>? = when (record) {
        is StepsRecord -> interval(record.metadata, record.startTime, record.startZoneOffset?.totalSeconds,
            record.endTime, record.endZoneOffset?.totalSeconds,
            value = record.count.toDouble())

        is DistanceRecord -> interval(record.metadata, record.startTime, record.startZoneOffset?.totalSeconds,
            record.endTime, record.endZoneOffset?.totalSeconds,
            value = record.distance.inMeters)

        is ActiveCaloriesBurnedRecord -> interval(record.metadata, record.startTime,
            record.startZoneOffset?.totalSeconds, record.endTime, record.endZoneOffset?.totalSeconds,
            value = record.energy.inKilocalories)

        is ExerciseSessionRecord -> interval(record.metadata, record.startTime,
            record.startZoneOffset?.totalSeconds, record.endTime, record.endZoneOffset?.totalSeconds,
            subtype = record.exerciseType.toLong(), title = record.title)

        is SleepSessionRecord -> interval(record.metadata, record.startTime,
            record.startZoneOffset?.totalSeconds, record.endTime, record.endZoneOffset?.totalSeconds,
            title = record.title,
            stages = record.stages.map { stage ->
                mapOf(
                    "start" to iso(stage.startTime),
                    "end" to iso(stage.endTime),
                    "stage" to stage.stage.toLong(),
                )
            })

        is HeartRateRecord -> interval(record.metadata, record.startTime,
            record.startZoneOffset?.totalSeconds, record.endTime, record.endZoneOffset?.totalSeconds,
            samples = SampleDownsampler.downsample(record.samples) { it.beatsPerMinute }.map { sample ->
                mapOf("t" to iso(sample.time), "bpm" to sample.beatsPerMinute)
            })

        is RestingHeartRateRecord -> instant(record.metadata, record.time, record.zoneOffset?.totalSeconds,
            value = record.beatsPerMinute.toDouble())

        is HeartRateVariabilityRmssdRecord -> instant(record.metadata, record.time,
            record.zoneOffset?.totalSeconds, value = record.heartRateVariabilityMillis)

        is OxygenSaturationRecord -> instant(record.metadata, record.time, record.zoneOffset?.totalSeconds,
            value = record.percentage.value)

        is RespiratoryRateRecord -> instant(record.metadata, record.time, record.zoneOffset?.totalSeconds,
            value = record.rate)

        is BloodPressureRecord -> instant(record.metadata, record.time, record.zoneOffset?.totalSeconds,
            value = record.systolic.inMillimetersOfMercury,
            value2 = record.diastolic.inMillimetersOfMercury,
            subtype = record.bodyPosition.toLong(),
            location = record.measurementLocation.toLong())

        is BodyTemperatureRecord -> instant(record.metadata, record.time, record.zoneOffset?.totalSeconds,
            value = record.temperature.inCelsius,
            location = record.measurementLocation.toLong())

        else -> null
    }

    private fun interval(
        metadata: androidx.health.connect.client.records.metadata.Metadata,
        start: Instant,
        startOffsetSec: Int?,
        end: Instant,
        endOffsetSec: Int?,
        value: Double? = null,
        value2: Double? = null,
        subtype: Long? = null,
        location: Long? = null,
        title: String? = null,
        samples: List<Map<String, Any?>>? = null,
        stages: List<Map<String, Any?>>? = null,
    ): Map<String, Any?> = base(metadata) + mapOf(
        "start" to iso(start),
        "end" to iso(end),
        "startOffsetSec" to startOffsetSec,
        "endOffsetSec" to endOffsetSec,
        "value" to value,
        "value2" to value2,
        "subtype" to subtype,
        "location" to location,
        "title" to title,
        "samples" to samples,
        "stages" to stages,
    )

    private fun instant(
        metadata: androidx.health.connect.client.records.metadata.Metadata,
        time: Instant,
        offsetSec: Int?,
        value: Double? = null,
        value2: Double? = null,
        subtype: Long? = null,
        location: Long? = null,
    ): Map<String, Any?> = interval(
        metadata = metadata,
        start = time,
        startOffsetSec = offsetSec,
        end = time,
        endOffsetSec = offsetSec,
        value = value,
        value2 = value2,
        subtype = subtype,
        location = location,
    )

    private fun base(metadata: androidx.health.connect.client.records.metadata.Metadata): Map<String, Any?> =
        mapOf(
            "id" to metadata.id,
            "lastModified" to iso(metadata.lastModifiedTime),
            "dataOrigin" to metadata.dataOrigin.packageName,
        )

    private fun iso(instant: Instant): String = instant.toString()
}
