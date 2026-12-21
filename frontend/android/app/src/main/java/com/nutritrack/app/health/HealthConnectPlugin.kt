package com.nutritrack.app.health

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import androidx.activity.result.ActivityResult
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.HealthConnectFeatures
import androidx.health.connect.client.PermissionController
import androidx.health.connect.client.aggregate.AggregateMetric
import androidx.health.connect.client.changes.DeletionChange
import androidx.health.connect.client.changes.UpsertionChange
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
import androidx.health.connect.client.request.AggregateGroupByPeriodRequest
import androidx.health.connect.client.request.ChangesTokenRequest
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import kotlin.reflect.KClass
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.Period
import java.time.ZoneId
import org.json.JSONObject

/**
 * Capacitor bridge to Health Connect (plan §5, §6.1). The plugin reads data and keeps change tokens;
 * uploading happens in TypeScript. It never stamps time for the caller (the batch stamp is M5's):
 * readDailyTotals takes the window and returns totals as read.
 *
 * Availability is a state, not an error: getStatus resolves one of four values, and every read
 * resolves an empty result when Health Connect is not available.
 */
@CapacitorPlugin(name = "HealthConnect")
class HealthConnectPlugin : Plugin() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    /** One committed-token store per signed-in user; the user's id is passed on every token call. */
    private val tokenRegistry by lazy { ChangeTokenRegistry { file -> SharedPreferencesStore(context, file) } }

    /** The signed-in user's id. A missing or malformed id is refused, so no call reads another user's cursor. */
    private fun subArgument(call: PluginCall): String? {
        val sub = call.getString("sub")
        if (!ChangeTokenRegistry.isValidSub(sub)) {
            call.reject("sub is required")
            return null
        }
        return sub
    }

    /**
     * Discards the pre-namespace token file on load. The owner of an unnamespaced cursor cannot be known, so it is not
     * used for anyone. The next read backfills the window, and the server accepts that replay (record ids are
     * idempotent).
     */
    override fun load() {
        context.getSharedPreferences(ChangeTokenRegistry.LEGACY_FILE, Context.MODE_PRIVATE).edit().clear().apply()
    }

    @PluginMethod
    fun getStatus(call: PluginCall) {
        val availability = currentAvailability()
        val result = JSObject()
            .put("availability", availability.wire)
            .put("backgroundReadSupported", backgroundReadSupported(availability))
        call.resolve(result)
    }

    @PluginMethod
    fun getPermissions(call: PluginCall) {
        ifAvailable(call, fallback = { call.resolve(permissionsResult(emptySet())) }) { client ->
            call.resolve(permissionsResult(client.permissionController.getGrantedPermissions()))
        }
    }

    @PluginMethod
    fun requestHealthPermissions(call: PluginCall) {
        val types = typesArgument(call)
        if (currentAvailability() != Availability.AVAILABLE) {
            call.resolve(permissionsResult(emptySet()))
            return
        }
        val contract = PermissionController.createRequestPermissionResultContract()
        val intent = contract.createIntent(context, types.map { it.permission }.toSet())
        startActivityForResult(call, intent, "permissionsCallback")
    }

    @ActivityCallback
    fun permissionsCallback(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        val granted = PermissionController.createRequestPermissionResultContract()
            .parseResult(result.resultCode, result.data)
        call.resolve(permissionsResult(granted))
    }

    /**
     * One page of incremental changes. The cursor is the caller's: pass [fromToken], the committed
     * token or the previous page's nextToken within the same sync. Null means "from the committed
     * token". The plugin never commits; the caller commits a nextToken only after its batch is
     * accepted (2xx).
     *
     * With no usable token (first sync, or cleared after expiry) the plugin returns
     * backfillRequired with a fresh token. That token is returned, not stored: the caller backfills
     * the window and commits it only when the whole backfill was accepted.
     */
    @PluginMethod
    fun readChanges(call: PluginCall) {
        val type = typeArgument(call) ?: return
        val tokens = tokenRegistry.forUser(subArgument(call) ?: return)
        val fromToken = call.getString("fromToken")?.takeIf { it.isNotEmpty() }
        ifAvailable(call, fallback = { call.resolve(changesPage(backfillRequired = false)) }) { client ->
            val token = fromToken ?: tokens.committed(type)
            if (token == null) {
                val fresh = client.getChangesToken(ChangesTokenRequest(recordTypes = setOf(recordClass(type))))
                call.resolve(changesPage(backfillRequired = true, nextToken = fresh))
                return@ifAvailable
            }
            val response = client.getChanges(token)
            if (response.changesTokenExpired) {
                tokens.clear(type)
                val fresh = client.getChangesToken(ChangesTokenRequest(recordTypes = setOf(recordClass(type))))
                call.resolve(changesPage(backfillRequired = true, tokenExpired = true, nextToken = fresh))
                return@ifAvailable
            }
            val upserts = response.changes
                .filterIsInstance<UpsertionChange>()
                .mapNotNull { RecordMapper.toUpsert(it.record) }
            val deletions = response.changes
                .filterIsInstance<DeletionChange>()
                .map { it.recordId }
            call.resolve(
                changesPage(
                    upserts = upserts,
                    deletions = deletions,
                    nextToken = response.nextChangesToken,
                    hasMore = response.hasMore,
                ),
            )
        }
    }

    /**
     * One bounded page of records in a window (backfill). Each call reads exactly one Health Connect
     * page, capped by [PagingPolicy]; done is true when there is no next page. The window is the
     * caller's; the plugin never stamps time and never commits.
     */
    @PluginMethod
    fun readRange(call: PluginCall) {
        val type = typeArgument(call) ?: return
        val from = call.getString("fromIso")?.let(Instant::parse)
        val to = call.getString("toIso")?.let(Instant::parse)
        if (from == null || to == null) {
            call.reject("fromIso and toIso are required")
            return
        }
        val pageToken = call.getString("pageToken")?.takeIf { it.isNotEmpty() }
        ifAvailable(call, fallback = { call.resolve(rangePage(emptyList(), null)) }) { client ->
            val response = readPage(
                client,
                recordClass(type),
                TimeRangeFilter.between(from, to),
                pageToken,
                PagingPolicy.pageSizeFor(type),
            )
            val records = response.records.mapNotNull { RecordMapper.toUpsert(it) }
            call.resolve(rangePage(records, response.pageToken.takeIf { !it.isNullOrEmpty() }))
        }
    }

    @PluginMethod
    fun readDailyTotals(call: PluginCall) {
        val type = typeArgument(call) ?: return
        if (type !in HcType.AGGREGATED) {
            call.reject("daily totals are only available for ${HcType.AGGREGATED.joinToString()}")
            return
        }
        val from = call.getString("fromDate")?.let(LocalDate::parse)
        val to = call.getString("toDate")?.let(LocalDate::parse)
        if (from == null || to == null || to.isBefore(from)) {
            call.reject("fromDate and toDate (inclusive, yyyy-MM-dd) are required")
            return
        }
        ifAvailable(call, fallback = { call.resolve(totalsPage(emptyList())) }) { client ->
            val start: LocalDateTime = from.atStartOfDay()
            val end: LocalDateTime = to.plusDays(1).atStartOfDay()
            val groups = client.aggregateGroupByPeriod(
                AggregateGroupByPeriodRequest(
                    metrics = setOf(aggregateMetric(type)),
                    timeRangeFilter = TimeRangeFilter.between(start, end),
                    timeRangeSlicer = Period.ofDays(1),
                ),
            )
            val valuesByDate = groups.associate { group ->
                group.startTime.toLocalDate() to toCanonical(type, group.result[aggregateMetric(type)])
            }
            val totals = DailyTotals.fill(from, to, valuesByDate).map { (date, value) ->
                mapOf("date" to date.toString(), "value" to value)
            }
            call.resolve(totalsPage(totals))
        }
    }

    @PluginMethod
    fun commit(call: PluginCall) {
        val type = typeArgument(call) ?: return
        val sub = subArgument(call) ?: return
        val token = call.getString("token")
        if (token.isNullOrEmpty()) {
            call.reject("token is required")
            return
        }
        tokenRegistry.forUser(sub).commit(type, token)
        call.resolve()
    }

    /**
     * Forgets every committed change token of one user on this device. Other users are untouched. Used by the local
     * reset on account deletion.
     */
    @PluginMethod
    fun clearChangeTokens(call: PluginCall) {
        val sub = subArgument(call) ?: return
        tokenRegistry.clearUser(sub)
        call.resolve()
    }

    /**
     * Revokes every Health Connect permission this app holds. Health Connect applies the revocation fully only after the
     * app restarts, so the screen that calls this must say so, and must offer the Health Connect settings link. The data
     * already in Health Connect is not changed.
     */
    @PluginMethod
    fun revokeAllPermissions(call: PluginCall) {
        ifAvailable(call, fallback = { call.resolve() }) { client ->
            client.permissionController.revokeAllPermissions()
            call.resolve()
        }
    }

    @PluginMethod
    fun openHealthConnectSettings(call: PluginCall) {
        activity.startActivity(Intent(HealthConnectClient.ACTION_HEALTH_CONNECT_SETTINGS))
        call.resolve()
    }

    @PluginMethod
    fun openPlayStoreForProvider(call: PluginCall) {
        val uri = Uri.parse(
            "market://details?id=$PROVIDER_PACKAGE&url=healthconnect%3A%2F%2Fonboarding",
        )
        activity.startActivity(Intent(Intent.ACTION_VIEW, uri))
        call.resolve()
    }

    // ---- helpers -----------------------------------------------------------------------------

    private fun currentAvailability(): Availability {
        val sdk = when (HealthConnectClient.getSdkStatus(context, PROVIDER_PACKAGE)) {
            HealthConnectClient.SDK_AVAILABLE -> SdkState.AVAILABLE
            HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> SdkState.PROVIDER_UPDATE_REQUIRED
            else -> SdkState.UNAVAILABLE
        }
        return mapAvailability(sdk, isProviderInstalled())
    }

    private fun isProviderInstalled(): Boolean = try {
        @Suppress("DEPRECATION")
        context.packageManager.getPackageInfo(PROVIDER_PACKAGE, 0)
        true
    } catch (_: PackageManager.NameNotFoundException) {
        false
    }

    private fun backgroundReadSupported(availability: Availability): Boolean {
        if (availability != Availability.AVAILABLE) return false
        return try {
            HealthConnectClient.getOrCreate(context).features
                .getFeatureStatus(HealthConnectFeatures.FEATURE_READ_HEALTH_DATA_IN_BACKGROUND) ==
                HealthConnectFeatures.FEATURE_STATUS_AVAILABLE
        } catch (_: Exception) {
            false
        }
    }

    /** Runs [block] on a background coroutine when Health Connect is available; otherwise [fallback]. */
    private fun ifAvailable(
        call: PluginCall,
        fallback: () -> Unit,
        block: suspend (HealthConnectClient) -> Unit,
    ) {
        if (currentAvailability() != Availability.AVAILABLE) {
            fallback()
            return
        }
        scope.launch {
            try {
                block(HealthConnectClient.getOrCreate(context))
            } catch (e: Exception) {
                call.reject("health_connect_error: ${e.message}")
            }
        }
    }

    private fun typeArgument(call: PluginCall): HcType? {
        val name = call.getString("type")
        val type = name?.let { runCatching { HcType.fromName(it) }.getOrNull() }
        if (type == null) call.reject("unknown health type: $name")
        return type
    }

    private fun typesArgument(call: PluginCall): List<HcType> {
        val array: JSArray = call.getArray("types") ?: return emptyList()
        return (0 until array.length()).map { HcType.fromName(array.getString(it)) }
    }

    private fun permissionsResult(granted: Set<String>): JSObject {
        val states = JSObject()
        permissionStates(granted).forEach { (type, state) -> states.put(type.name, state.name) }
        return JSObject().put("permissions", states)
    }

    private fun changesPage(
        upserts: List<Map<String, Any?>> = emptyList(),
        deletions: List<String> = emptyList(),
        nextToken: String? = null,
        hasMore: Boolean = false,
        tokenExpired: Boolean = false,
        backfillRequired: Boolean = false,
    ): JSObject = JSObject()
        .put("upserts", toJsArray(upserts))
        .put("deletions", JSArray().also { arr -> deletions.forEach { arr.put(it) } })
        .put("nextToken", nullable(nextToken))
        .put("hasMore", hasMore)
        .put("tokenExpired", tokenExpired)
        .put("backfillRequired", backfillRequired)

    private fun rangePage(upserts: List<Map<String, Any?>>, nextPageToken: String?): JSObject =
        JSObject()
            .put("records", toJsArray(upserts))
            .put("nextPageToken", nullable(nextPageToken))
            .put("done", nextPageToken.isNullOrEmpty())

    private fun totalsPage(totals: List<Map<String, Any?>>): JSObject =
        JSObject().put("totals", toJsArray(totals))

    @Suppress("UNCHECKED_CAST")
    private fun recordClass(type: HcType): KClass<Record> = when (type) {
        HcType.STEPS -> StepsRecord::class
        HcType.DISTANCE -> DistanceRecord::class
        HcType.ACTIVE_CALORIES -> ActiveCaloriesBurnedRecord::class
        HcType.EXERCISE_SESSION -> ExerciseSessionRecord::class
        HcType.SLEEP_SESSION -> SleepSessionRecord::class
        HcType.HEART_RATE -> HeartRateRecord::class
        HcType.RESTING_HEART_RATE -> RestingHeartRateRecord::class
        HcType.HRV_RMSSD -> HeartRateVariabilityRmssdRecord::class
        HcType.OXYGEN_SATURATION -> OxygenSaturationRecord::class
        HcType.RESPIRATORY_RATE -> RespiratoryRateRecord::class
        HcType.BLOOD_PRESSURE -> BloodPressureRecord::class
        HcType.BODY_TEMPERATURE -> BodyTemperatureRecord::class
    } as KClass<Record>

    @Suppress("UNCHECKED_CAST")
    private suspend fun readPage(
        client: HealthConnectClient,
        recordType: KClass<Record>,
        range: TimeRangeFilter,
        pageToken: String?,
        pageSize: Int,
    ) = client.readRecords(
        ReadRecordsRequest(
            recordType = recordType,
            timeRangeFilter = range,
            pageSize = pageSize,
            pageToken = pageToken,
        ),
    )

    private fun aggregateMetric(type: HcType): AggregateMetric<*> = when (type) {
        HcType.STEPS -> StepsRecord.COUNT_TOTAL
        HcType.DISTANCE -> DistanceRecord.DISTANCE_TOTAL
        HcType.ACTIVE_CALORIES -> ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL
        HcType.SLEEP_SESSION -> SleepSessionRecord.SLEEP_DURATION_TOTAL
        else -> throw IllegalArgumentException("no daily total for $type")
    }

    /** Canonical units: steps count, metres, kcal, sleep minutes. Null when the day has no data. */
    private fun toCanonical(type: HcType, value: Any?): Double? = when (value) {
        null -> null
        is Long -> value.toDouble()
        is androidx.health.connect.client.units.Length -> value.inMeters
        is androidx.health.connect.client.units.Energy -> value.inKilocalories
        is Duration -> value.toMinutes().toDouble()
        else -> throw IllegalStateException("unexpected aggregate for $type: $value")
    }

    private fun nullable(value: String?): Any = value ?: JSONObject.NULL

    private fun toJsArray(items: List<Map<String, Any?>>): JSArray {
        val array = JSArray()
        items.forEach { array.put(toJs(it)) }
        return array
    }

    /** Maps and lists to the JSON types Capacitor sends; nulls stay explicit (JSONObject.NULL). */
    private fun toJs(value: Any?): Any = when (value) {
        null -> JSONObject.NULL
        is Map<*, *> -> JSObject().also { obj ->
            value.forEach { (k, v) -> obj.put(k.toString(), toJs(v)) }
        }
        is List<*> -> JSArray().also { arr -> value.forEach { arr.put(toJs(it)) } }
        else -> value
    }

    companion object {
        const val PROVIDER_PACKAGE = "com.google.android.apps.healthdata"
    }
}
