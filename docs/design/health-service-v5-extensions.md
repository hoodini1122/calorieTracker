# health-service v5 extensions

Status: accepted, 2026-12-22. Read [v5 architecture](v5-architecture.md) first.

Five new read endpoints and one new sync record type. Existing endpoints, response fields and rollups stay as they are.
No migration: record types are stored as text and everything here is computed on read.

## 1. Conventions

- All paths are under `/api/health`, use the JWT subject as the user and return the existing error shape `{"error": "..."}`.
- `date`, `from`, `to` are ISO dates. `zone` is a required IANA zone, resolved by `LocalDateAttribution.resolveZone`.
- Instants are UTC ISO-8601. Durations are whole **seconds** in fields ending in `Sec`.
- No data is `null` or an explicit status with **200**. Never a zero and never a 404.
- Vital ids are the existing record type names:

| Id | Fixture id | Unit in `unit` |
|---|---|---|
| `HEART_RATE` | `heartRate` | `bpm` |
| `OXYGEN_SATURATION` | `spo2` | `%` |
| `HRV_RMSSD` | `hrv` | `ms` |
| `RESPIRATORY_RATE` | `respiratoryRate` | `breaths/min` |
| `BODY_TEMPERATURE` | `temperature` | `°C` |

Responses always contain all five, in this order. `RESTING_HEART_RATE` is never used in place of `HEART_RATE`.

Existing endpoints that v5 keeps using: `/daily` (steps, active energy), `/heart-rate/intraday` and `/vitals` (the "latest"
plots on a day), `/sync/status` (freshness).

## 2. Which record is "the night"

For a wake date D (the existing `local_date` of a `SLEEP_SESSION`):

1. Take the user's sleep sessions with `local_date = D`.
2. Group by `data_origin`. Keep the origin with the largest total duration; on a tie, the alphabetically first. This is the
   existing rollup rule, so two apps reporting one night are not added together.
3. Sort that origin's sessions by start. Join neighbours when the next starts at most **60 minutes** after the latest end so far.
4. The **night** is the joined group with the longest span; on a tie, the later end. Other groups are naps. They are not in any
   v5 number.
5. `start` and `end` are the first start and the last end. `sessionIds` lists the records.

**Stages.** Collect the stages of the group's sessions and turn them into intervals that tile `[start, end)` exactly:

- Map codes: 4 → `LIGHT`, 5 → `DEEP`, 6 → `REM`, 1, 3 and 7 → `AWAKE`, 2 → `ASLEEP_UNSPECIFIED`, 0 and others → `UNKNOWN`.
- Clip to the window. Sort by start. When a stage overlaps the one before it, move its start to that stage's end. Drop it if
  nothing is left.
- Fill every hole with `UNKNOWN`, including the time between joined sessions.
- Join neighbours with the same stage.

**Durations.**

- `inBedSec = end - start`. `stageSec` sums each stage. The six values always add up to `inBedSec`.
- If the group has at least one stage row: `asleepBasis = STAGES`, `asleepSec = LIGHT + DEEP + REM + ASLEEP_UNSPECIFIED`.
- If it has none: `asleepBasis = SESSION`, `asleepSec = inBedSec`. The source gave no detail, and this matches how the app treats
  such nights today.

These numbers may differ from `SLEEP_MIN` in `/daily`, which includes awake time and naps. That metric does not change.

## 3. `GET /sleep/nights?from=&to=`

One item per date in the range, oldest first. At most 92 days.

```json
[
  { "wakeDate": "2026-12-21", "night": null },
  {
    "wakeDate": "2026-12-22",
    "night": {
      "sessionIds": [812],
      "start": "2026-12-21T22:06:00Z",
      "end": "2026-12-22T06:04:00Z",
      "startOffsetSec": 3600,
      "endOffsetSec": 3600,
      "dataOrigin": "com.example.ring",
      "inBedSec": 28680,
      "asleepSec": 27720,
      "asleepBasis": "STAGES",
      "stageSec": {
        "AWAKE": 960, "REM": 6300, "LIGHT": 15960, "DEEP": 5460,
        "ASLEEP_UNSPECIFIED": 0, "UNKNOWN": 0
      }
    }
  }
]
```

Offsets come from the first and last record and may be null. The client then uses the device zone.

## 4. `GET /sleep/nights/{wakeDate}`

Everything the Sleep page draws, in one response.

```json
{
  "wakeDate": "2026-12-22",
  "night": { "...": "as in section 3" },
  "stages": [
    { "start": "2026-12-21T22:06:00Z", "end": "2026-12-21T22:12:00Z", "stage": "AWAKE" }
  ],
  "vitals": [
    {
      "metric": "HEART_RATE",
      "unit": "bpm",
      "avg": 54.0, "min": 49, "max": 58, "count": 16,
      "samples": [ { "t": "2026-12-21T22:38:00Z", "v": 56 } ]
    }
  ],
  "movement": { "points": [ { "start": "...", "end": "...", "v": 22 } ] }
}
```

No night: `{"wakeDate": "...", "night": null, "stages": [], "vitals": [], "movement": null}`.

**Samples**

- Window: `start <= t <= end`. The end is included because a reading at the moment of waking belongs to the night.
- Heart rate comes from `hc_heart_rate_sample`. The others come from `hc_record.value_a` at `start_time`. Query by time, not by
  `local_date`: evening readings carry the previous date.
- Average duplicates that share a timestamp into one sample first.
- `avg`, `min`, `max` and `count` use all samples after that step. `avg` is a plain mean with 2 decimals, awake minutes included.
- A metric with no samples has `avg`, `min`, `max` null, `count` 0 and an empty list.
- Thin only what is returned: keep the first sample in each 30-second bin counted from `start`, with its own timestamp. Do not
  bucket or average here, or the readout would show a time and value that were never measured.

**Movement** comes from `MOVEMENT` records overlapping the window, clipped to it, ordered by start. If there are none,
`movement` is null.

## 5. `GET /vitals/overview?date=&zone=&days=7`

Serves the Health summary, latest and overnight vitals, and the 7-day trend. `days` is 1–31, ending on `date`.

```json
{
  "date": "2026-12-22",
  "restingHeartRate": { "t": "2026-12-22T06:00:00Z", "v": 58, "dataOrigin": "..." },
  "metrics": [
    {
      "metric": "HEART_RATE",
      "unit": "bpm",
      "latest": { "t": "2026-12-22T08:38:00Z", "v": 72, "dataOrigin": null },
      "days": [
        {
          "date": "2026-12-22",
          "morning": { "t": "2026-12-22T08:38:00Z", "v": 72 },
          "sleep": { "avg": 54.0, "min": 49, "max": 58, "count": 16 }
        }
      ]
    }
  ]
}
```

- `latest`: the newest reading before the end of `date` in `zone`, however old. The client shows its real time. Same for
  `restingHeartRate`.
- `morning`: the **last** reading from the end of that date's night up to, but not including, 12:00 local. Without a night the
  window starts at 04:00 local. If the night ends at or after noon, it is null.
- `sleep`: the section 4 statistics for that wake date, or null.
- Every date in the range is present. Missing values are null.

## 6. Stress

### `GET /stress?date=&zone=`

```json
{
  "date": "2026-12-22",
  "method": "hrv-hr-v1",
  "bands": { "low": [0, 33], "moderate": [34, 66], "high": [67, 100] },
  "awake": {
    "status": "OK",
    "start": "2026-12-22T06:04:00Z", "end": "2026-12-22T08:38:00Z", "startBasis": "WAKE",
    "latest": { "t": "2026-12-22T08:38:00Z", "score": 36 },
    "average": 41, "lowest": 18, "highest": 78,
    "levelSec": { "low": 2880, "moderate": 5580, "high": 780 },
    "unmeasuredSec": 0, "excludedSec": 0,
    "slots": [ { "start": "...", "end": "...", "score": 20 } ]
  },
  "duringSleep": { "status": "OK", "latest": null, "average": 18, "...": "same shape" }
}
```

When `status` is not `OK`, every score, average and duration is null and `slots` is empty. `start`, `end` stay when known.
`baselineDays` and `requiredDays` are present only for `CALIBRATING`.

| Status, first match wins | Meaning |
|---|---|
| `NO_NIGHT` | `duringSleep` only: no night for this date |
| `NO_HRV` | No HRV reading usable in the window |
| `NO_HEART_RATE` | No heart-rate sample in the window |
| `CALIBRATING` | Not enough history for a personal baseline |
| `NO_OVERLAP` | Both signals exist, but never close enough together, or only in excluded time |
| `OK` | At least one slot has a score |

### Derivation rule `hrv-hr-v1`

This is a wellness estimate relative to the user's own recent normal. It is not a medical measure. HRV falls and heart rate rises
with arousal, so the score rises with a high heart rate and a low HRV.

**Windows**

- *During sleep*: the night of section 2. Only `LIGHT`, `DEEP`, `REM` and `ASLEEP_UNSPECIFIED` time counts. With
  `asleepBasis = SESSION` the whole night counts.
- *Awake*: from the end of that night until the earliest of now, the start of the next night, and the end of `date` in `zone`. With
  no night, start at local midnight with `startBasis = DAY_START`; the client must then label it "Since midnight", not "Awake".

**Slots.** Split the window into 15-minute slots from its start. The last may be shorter. For each slot:

1. `HR` = mean of heart-rate samples in the slot.
2. `H` = mean of `ln(RMSSD)` for readings in the slot. If there are none, use the single reading nearest to the slot's midpoint
   when it is at most 30 minutes away. Ignore readings that are not above 0.
3. If the slot overlaps an `EXERCISE_SESSION`, or the 15 minutes after one, it is **excluded** and has no score.
4. If `HR` or `H` is missing, it is **unmeasured** and has no score. Never reuse a score or a heart rate from another slot.

**Baseline.** Build slots the same way for the 14 days before the start of `date` in `zone`, on 15-minute slots from the first
instant of that period, without the asleep filter. Over slots that have both values, take the mean and population standard deviation
of `HR` (`muHR`, `sdHR`) and of `H` (`muH`, `sdH`). A day counts when it has at least 8 such slots. **Three days** are required;
otherwise `CALIBRATING`. Today's data is never part of its own baseline.

**Score**

```
zHR  = clamp((HR - muHR) / max(sdHR, 4),    -3, 3)
zH   = clamp((H  - muH)  / max(sdH,  0.15), -3, 3)
raw  = 0.4 * zHR - 0.6 * zH
s    = 100 / (1 + exp(0.6 - raw))
score = round half up(s)
```

HRV has the larger weight because heart rate also reacts to posture and movement. The constant 0.6 puts a completely normal slot
at 35, the bottom of Moderate, so ordinary sleep lands in Low. The floors (4 bpm, 0.15) prevent division by zero and stop tiny
changes from looking large.

**Aggregates**

- A slot's weight is its counted seconds: asleep seconds for sleep, all seconds for awake.
- `average` = weighted mean of unrounded `s`, then rounded half up. `lowest`, `highest` and `latest` use slot scores.
- `latest` is the newest scored awake slot. Its `t` is the time of the last heart-rate sample in that slot.
- `levelSec` puts each slot's counted seconds in the band of its **rounded** score.
- `low + moderate + high + unmeasuredSec + excludedSec` equals the counted window.

**Test vectors** with `muHR = 60`, `sdHR = 8`, `muH = ln(50)`, `sdH = 0.30`:

| HR | RMSSD | raw | Score | Band |
|---|---|---|---|---|
| 60 | 50 | 0.000 | 35 | Moderate |
| 52 | 64 | -0.894 | 18 | Low |
| 50 | 80 | -1.440 | 12 | Low |
| 66 | 45 | 0.511 | 48 | Moderate |
| 72 | 48 | 0.682 | 52 | Moderate |
| 78 | 38 | 1.449 | 70 | High |
| 84 | 30 | 2.222 | 84 | High |
| 95 | 22 | 2.842 | 90 | High (heart rate clamped) |

With `sdHR = 0` and `sdH = 0`, HR 62 and RMSSD 52 give 36.

The fixture's stress bars are display data. They do not follow from the fixture's heart rate and HRV, so test them by giving the
response to the UI, not by trying to derive them.

Changing any constant means a new `method` value and an update here.

## 7. `GET /activity/window?from=&to=`

For the workout summary. `from` and `to` are instants, `from < to`, at most 24 hours apart.

```json
{
  "from": "...", "to": "...",
  "heartRate": { "avg": 132.4, "min": 88, "max": 164, "count": 44 },
  "activeKcal": 286.0,
  "exerciseSessions": [ { "id": 991, "startTime": "...", "endTime": "...", "subtype": 70, "title": null, "dataOrigin": "..." } ]
}
```

- `heartRate` is null without samples. Use `from <= t < to`.
- `activeKcal`: for each origin, sum `ACTIVE_CALORIES` records, each multiplied by the share of its duration inside the window.
  Return the highest origin, as the daily rollup does. Null without overlapping records. A zero-length record counts in full when
  its time is inside.
- `exerciseSessions` are those overlapping the window. They are for information only.

## 8. New record type `MOVEMENT`

- Added to `HealthRecordType` and accepted by the existing `POST /sync/MOVEMENT`.
- Interval record, `end > start`, `value` from 0 up in the source's own unit. No samples, stages or daily totals.
- No `HealthMetric`: `forRecordType` returns an empty list and the rollup does nothing.
- Not added to the Android plugin or to the app's `HC_TYPES`, because Health Connect has no such type. Check any test that
  assumes both lists are equal.
- Do not derive movement from steps, heart rate or sleep stages.

HRV and temperature need no server change to be stored. Their Health Connect mapping, permission and rollup already exist.

## 9. Required tests

Extend the existing Testcontainers style.

1. **Fixture night.** Load the fixture segments and all five series (16 samples each). Expect 28680 s in bed, 27720 s asleep, the four
   stage totals, averages 54 / 97 / 64 / 13.6 / 36.3, and all 25 probe values at the exact probe instants.
2. Stages with an overlap, a hole and an unknown code still tile the window and sum to `inBedSec`.
3. Two origins for one night are not added. Two fragments 40 minutes apart join; 70 minutes apart do not.
4. A night across a clock change has the elapsed duration, not the clock difference.
5. A night with no stages gives `SESSION`. A date with no session gives `night: null`.
6. Overview: morning is the last reading before noon, `latest` keeps an older timestamp, and `sleep` differs from both.
7. Stress: every vector, every status, exclusion around exercise, asleep-only seconds, the sum of seconds, and no score with HRV only
   or heart rate only.
8. Activity window: prorated energy, highest origin, null results.
9. One user cannot read another user's data through any new endpoint.
10. The existing suite passes without edits to its expectations.
