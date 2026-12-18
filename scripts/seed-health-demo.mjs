#!/usr/bin/env node
/**
 * Seed two days of demo health data for the dev account (dev-user@example.com, the same account as the
 * frontend "Dev login").
 *
 * It talks only to the gateway, through the real sync contract: POST /api/health/sync/{TYPE} with the dev
 * token. It does not touch the database. Dev only: it refuses any host except localhost and 127.0.0.1
 * unless that exact host is passed with --allow-host.
 *
 * Idempotent: every record has a fixed hc_record_id and a fixed lastModified, computed from the day, so a
 * re-run sends the same records and the server stores each once. Daily totals carry a fresh totalsReadAt, so
 * a re-run replaces them with equal values.
 *
 * Dates are relative to today (in --zone): yesterday and the day before, so the data does not rot.
 *
 * Prerequisite (a fresh database): the web app redirects every page, Health included, to onboarding until the
 * profile is complete. This script completes onboarding for the dev account when a profile field is missing,
 * with the same dev persona as scripts/seed-dev-data.ps1. It does not change a profile that is already complete.
 *
 * Deliberate gap: on the older day there is no ACTIVE_CALORIES record and no ACTIVE_CALORIES total, so the UI
 * shows its empty state for that metric on that day.
 *
 * Usage:
 *   node scripts/seed-health-demo.mjs                      # gateway at http://localhost:8080
 *   node scripts/seed-health-demo.mjs --dry-run            # build and count the batches, send nothing
 *   node scripts/seed-health-demo.mjs --zone Europe/Amsterdam --base http://localhost:8080
 */

const args = parseArgs(process.argv.slice(2))
const BASE = (args.base ?? 'http://localhost:8080').replace(/\/+$/, '')
const ZONE = args.zone ?? 'Europe/Amsterdam'
const DRY_RUN = args['dry-run'] === true
const DEV_CODE = 'dev'
// The dev persona used by scripts/seed-dev-data.ps1, so both scripts leave the dev account in the same state.
const DEV_PERSONA = {
  sex: 'MALE',
  birthDate: '1992-04-12',
  heightCm: 178,
  weightKg: 82.0,
  activityLevel: 'MODERATE',
  objective: 'LOSE',
}
const DATA_ORIGIN = 'com.nutritrack.demo'

function parseArgs(list) {
  const out = {}
  for (let i = 0; i < list.length; i++) {
    const key = list[i]
    if (!key.startsWith('--')) throw new Error(`unexpected argument: ${key}`)
    const name = key.slice(2)
    const next = list[i + 1]
    if (next === undefined || next.startsWith('--')) out[name] = true
    else {
      out[name] = next
      i++
    }
  }
  return out
}

/** Refuse anything that is not a local or explicitly allowed dev host. */
function assertDevHost(baseUrl) {
  const host = new URL(baseUrl).hostname
  const allowed = new Set(['localhost', '127.0.0.1', ...(args['allow-host'] ? [args['allow-host']] : [])])
  if (!allowed.has(host)) {
    throw new Error(`refusing to seed ${host}: this script is dev-only. Use --allow-host ${host} to allow it.`)
  }
}

// ---- time in a zone --------------------------------------------------------------------------------

const partsFormat = (zone) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  })

/** The UTC offset of a zone at an instant, in seconds east of UTC. */
function offsetSeconds(zone, instantMs) {
  const p = Object.fromEntries(partsFormat(zone).formatToParts(new Date(instantMs)).map((x) => [x.type, x.value]))
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second)
  return Math.round((asUtc - Math.floor(instantMs / 1000) * 1000) / 1000)
}

/** The instant of a wall-clock time (yyyy-mm-dd hh:mm) in a zone. */
function zonedInstant(date, hhmm, zone = ZONE) {
  const [y, m, d] = date.split('-').map(Number)
  const [hh, mm] = hhmm.split(':').map(Number)
  const guess = Date.UTC(y, m - 1, d, hh, mm)
  const off = offsetSeconds(zone, guess)
  return guess - off * 1000
}

function todayIn(zone) {
  const p = Object.fromEntries(partsFormat(zone).formatToParts(new Date()).map((x) => [x.type, x.value]))
  return `${p.year}-${p.month}-${p.day}`
}

function addDays(date, n) {
  const [y, m, d] = date.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d + n))
  return t.toISOString().slice(0, 10)
}

const iso = (ms) => new Date(ms).toISOString()

// ---- deterministic randomness ------------------------------------------------------------------------

function prng(seedText) {
  let h = 2166136261
  for (const ch of seedText) h = Math.imul(h ^ ch.charCodeAt(0), 16777619)
  let a = h >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// ---- the day plan --------------------------------------------------------------------------------------

const STEP_TARGET = { older: 6625, newer: 8240 } // total steps per day, both within 6,000–9,000
const STEP_BUCKET_MIN = 15
const ACTIVE_KCAL_PER_STEP = 0.045
const METERS_PER_STEP = 0.72

/** 15-minute step buckets, 07:00–23:00 local, summing exactly to the day target. */
function stepBuckets(date, target) {
  const rnd = prng(`steps:${date}`)
  const slots = []
  for (let t = 7 * 60; t < 23 * 60; t += STEP_BUCKET_MIN) slots.push(t)
  const weights = slots.map(() => 0.2 + rnd() * 1.6)
  const sum = weights.reduce((a, b) => a + b, 0)
  let running = 0
  return slots.map((minute, i) => {
    const value = i === slots.length - 1 ? target - running : Math.round((target * weights[i]) / sum)
    running += value
    const start = zonedInstant(date, `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`)
    return { start, end: start + STEP_BUCKET_MIN * 60_000, steps: value }
  })
}

/** Sleep stages covering [start, end) with light, deep, REM and brief awake periods. */
function sleepStages(startMs, endMs, seed) {
  const rnd = prng(`sleep:${seed}`)
  const pattern = [1, 4, 5, 4, 6, 4, 5, 6, 4, 1, 4, 6]
  const stages = []
  let t = startMs
  let i = 0
  while (t < endMs) {
    const minutes = 15 + Math.round(rnd() * 35)
    const stage = pattern[i % pattern.length]
    const end = Math.min(endMs, t + minutes * 60_000)
    stages.push({ start: iso(t), end: iso(end), stage })
    t = end
    i++
  }
  return stages
}

function buildPlan(today) {
  const newer = addDays(today, -1)
  const older = addDays(today, -2)
  const days = [
    { key: 'older', date: older, steps: STEP_TARGET.older, sleep: { bed: addDays(older, -1), bedTime: '23:30', wake: older, wakeTime: '05:45' } },
    { key: 'newer', date: newer, steps: STEP_TARGET.newer, sleep: { bed: addDays(newer, -1), bedTime: '23:00', wake: newer, wakeTime: '07:00' } },
  ]
  // Fixed lastModified per record (the record's own time + 1 minute): the same input on a re-run, so the
  // server's "newer wins" rule keeps one copy.
  const batches = {}
  const totals = { STEPS: [], DISTANCE: [], ACTIVE_CALORIES: [], SLEEP_SESSION: [] }
  const readAt = new Date().toISOString()

  for (const day of days) {
    const buckets = stepBuckets(day.date, day.steps)
    const stepRows = buckets.map((b) => ({
      id: `demo-steps-${b.start}`,
      lastModified: iso(b.start + 60_000),
      dataOrigin: DATA_ORIGIN,
      start: iso(b.start),
      end: iso(b.end),
      startOffsetSec: offsetSeconds(ZONE, b.start),
      endOffsetSec: offsetSeconds(ZONE, b.end),
      value: b.steps,
      value2: null,
      subtype: null,
      location: null,
      title: null,
      samples: null,
      stages: null,
    }))
    const distanceRows = buckets.map((b) => ({
      ...stepRows[buckets.indexOf(b)],
      id: `demo-distance-${b.start}`,
      value: Math.round(b.steps * METERS_PER_STEP * 100) / 100,
    }))
    const stepTotal = buckets.reduce((s, b) => s + b.steps, 0)
    const distanceTotal = Math.round(distanceRows.reduce((s, r) => s + r.value, 0) * 100) / 100
    batches.STEPS = [...(batches.STEPS ?? []), ...stepRows]
    batches.DISTANCE = [...(batches.DISTANCE ?? []), ...distanceRows]
    totals.STEPS.push({ date: day.date, value: stepTotal })
    totals.DISTANCE.push({ date: day.date, value: distanceTotal })

    // The deliberate gap: no ACTIVE_CALORIES on the older day, neither records nor totals.
    if (day.key === 'newer') {
      const calRows = buckets.map((b, i) => ({
        ...stepRows[i],
        id: `demo-active-kcal-${b.start}`,
        value: Math.round(b.steps * ACTIVE_KCAL_PER_STEP * 100) / 100,
      }))
      const calTotal = Math.round(calRows.reduce((s, r) => s + r.value, 0) * 100) / 100
      batches.ACTIVE_CALORIES = calRows
      totals.ACTIVE_CALORIES.push({ date: day.date, value: calTotal })
    }

    // Sleep: one session per night, with stages covering it exactly.
    const bedMs = zonedInstant(day.sleep.bed, day.sleep.bedTime)
    const wakeMs = zonedInstant(day.sleep.wake, day.sleep.wakeTime)
    const minutes = Math.round((wakeMs - bedMs) / 60_000)
    batches.SLEEP_SESSION = [
      ...(batches.SLEEP_SESSION ?? []),
      {
        id: `demo-sleep-${day.sleep.wake}`,
        lastModified: iso(wakeMs + 60_000),
        dataOrigin: DATA_ORIGIN,
        start: iso(bedMs),
        end: iso(wakeMs),
        startOffsetSec: offsetSeconds(ZONE, bedMs),
        endOffsetSec: offsetSeconds(ZONE, wakeMs),
        value: null,
        value2: null,
        subtype: null,
        location: null,
        title: null,
        samples: null,
        stages: sleepStages(bedMs, wakeMs, day.sleep.wake),
      },
    ]
    totals.SLEEP_SESSION.push({ date: day.sleep.wake, value: minutes })
    day.sleepMinutes = minutes
    day.stepTotal = stepTotal
    day.distanceTotal = distanceTotal
  }

  // Heart rate: one envelope per day, a sample every 5 minutes, with two elevated stretches.
  for (const day of days) {
    const startMs = zonedInstant(day.date, '00:00')
    const endMs = zonedInstant(addDays(day.date, 1), '00:00') - 1000
    const rnd = prng(`hr:${day.date}`)
    const samples = []
    for (let t = startMs; t <= endMs; t += 5 * 60_000) {
      const hhmm = new Date(t).toISOString()
      const minuteOfDay = (t - startMs) / 60_000
      let bpm = 54 + Math.round(rnd() * 6) + (minuteOfDay > 7 * 60 && minuteOfDay < 23 * 60 ? 8 : 0)
      const elevated = (minuteOfDay >= 8 * 60 + 15 && minuteOfDay <= 8 * 60 + 35) || (minuteOfDay >= 18 * 60 + 10 && minuteOfDay <= 18 * 60 + 40)
      if (elevated) bpm = 118 + Math.round(rnd() * 22)
      samples.push({ t: hhmm, bpm })
    }
    batches.HEART_RATE = [
      ...(batches.HEART_RATE ?? []),
      {
        id: `demo-hr-${day.date}`,
        lastModified: iso(endMs + 1000),
        dataOrigin: DATA_ORIGIN,
        start: iso(startMs),
        end: iso(endMs),
        startOffsetSec: offsetSeconds(ZONE, startMs),
        endOffsetSec: offsetSeconds(ZONE, endMs),
        value: null,
        value2: null,
        subtype: null,
        location: null,
        title: null,
        samples,
        stages: null,
      },
    ]
  }

  // Single readings per day. Each is an instant record: start = end.
  const instant = (type, date, hhmm, value, value2 = null, location = null) => {
    const t = zonedInstant(date, hhmm)
    return {
      id: `demo-${type.toLowerCase().replace(/_/g, '-')}-${date}`,
      lastModified: iso(t + 60_000),
      dataOrigin: DATA_ORIGIN,
      start: iso(t),
      end: iso(t),
      startOffsetSec: offsetSeconds(ZONE, t),
      endOffsetSec: offsetSeconds(ZONE, t),
      value,
      value2,
      subtype: null,
      location,
      title: null,
      samples: null,
      stages: null,
    }
  }
  const readings = {
    RESTING_HEART_RATE: [instant('RESTING_HEART_RATE', days[0].date, '07:00', 59), instant('RESTING_HEART_RATE', days[1].date, '07:00', 58)],
    HRV_RMSSD: [instant('HRV_RMSSD', days[0].date, '07:05', 47), instant('HRV_RMSSD', days[1].date, '07:05', 52)],
    OXYGEN_SATURATION: [instant('OXYGEN_SATURATION', days[0].date, '07:10', 96), instant('OXYGEN_SATURATION', days[1].date, '07:10', 97)],
    RESPIRATORY_RATE: [instant('RESPIRATORY_RATE', days[0].date, '07:15', 15), instant('RESPIRATORY_RATE', days[1].date, '07:15', 14)],
    BLOOD_PRESSURE: [instant('BLOOD_PRESSURE', days[1].date, '09:30', 118, 76)],
    BODY_TEMPERATURE: [instant('BODY_TEMPERATURE', days[1].date, '07:20', 36.6)],
  }
  for (const [type, rows] of Object.entries(readings)) batches[type] = rows

  // Only the totals the server accepts go with a batch. Day order in the totals is oldest first.
  return { days, batches, totals, readAt }
}

// ---- HTTP -------------------------------------------------------------------------------------------------

async function call(method, path, { token, body } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const text = await res.text()
  let json = null
  try {
    json = text ? JSON.parse(text) : null
  } catch {
    json = text
  }
  return { status: res.status, json }
}

/** The app needs a complete profile before any page works. Completes it with the dev persona if it is missing. */
async function ensureOnboarded(token) {
  const me = await call('GET', '/api/users/me', { token })
  if (me.status !== 200) throw new Error(`GET /api/users/me: HTTP ${me.status}`)
  const p = me.json
  const complete = ['sex', 'birthDate', 'heightCm', 'activityLevel', 'objective'].every((k) => p[k] != null)
  if (complete) {
    console.log('onboarding: profile already complete, left as it is')
    return
  }
  const done = await call('POST', '/api/users/me/onboarding', { token, body: DEV_PERSONA })
  if (done.status !== 200) throw new Error(`POST /api/users/me/onboarding: HTTP ${done.status}`)
  console.log('onboarding: completed for the dev account with the dev persona')
}

function subjectOf(token) {
  const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'))
  return payload.sub
}

async function login() {
  const { status, json } = await call('POST', '/api/auth/google/callback', { body: { code: DEV_CODE } })
  if (status !== 200 || !json?.accessToken) {
    throw new Error(`dev login failed (HTTP ${status}). Is AUTH_MODE=dev on auth-service?`)
  }
  return json.accessToken
}

// ---- main -------------------------------------------------------------------------------------------------

async function main() {
  assertDevHost(BASE)
  const today = todayIn(ZONE)
  const plan = buildPlan(today)

  const types = Object.keys(plan.batches)
  const counts = types.map((t) => ({
    type: t,
    items: plan.batches[t].length,
    samples: plan.batches[t].reduce((s, u) => s + (u.samples?.length ?? 0), 0),
    stages: plan.batches[t].reduce((s, u) => s + (u.stages?.length ?? 0), 0),
    dailyTotals: plan.totals[t]?.length ?? 0,
  }))
  for (const c of counts) {
    if (c.items > 1000 || c.samples > 20000) throw new Error(`${c.type} exceeds a batch cap`)
  }

  console.log(`zone ${ZONE}; today ${today}; days ${plan.days.map((d) => d.date).join(', ')}`)
  console.table(counts)

  if (DRY_RUN) {
    console.log('dry run: nothing sent')
    return
  }

  const token = await login()
  console.log(`dev user subject: ${subjectOf(token)} (dev-user@example.com)`)
  await ensureOnboarded(token)

  for (const type of types) {
    const body = {
      batchId: crypto.randomUUID(),
      zone: ZONE,
      upserts: plan.batches[type],
      deletions: [],
    }
    if (plan.totals[type]) {
      body.dailyTotals = plan.totals[type]
      body.totalsReadAt = plan.readAt
    }
    const { status, json } = await call('POST', `/api/health/sync/${type}`, { token, body })
    if (status !== 200) {
      throw new Error(`${type}: HTTP ${status} ${JSON.stringify(json)}`)
    }
    console.log(`${type}: inserted ${json.inserted}, updated ${json.updated}, rejected ${json.rejected?.length ?? 0}`)
    if (json.rejected?.length) throw new Error(`${type}: rejected items ${JSON.stringify(json.rejected.slice(0, 3))}`)
  }

  console.log('verify (read API):')
  const from = plan.days[0].date
  const to = plan.days[1].date
  const daily = await call('GET', `/api/health/daily?from=${from}&to=${to}&metrics=STEPS,DISTANCE_M,ACTIVE_KCAL,SLEEP_MIN`, { token })
  console.log(JSON.stringify(daily.json, null, 2))
  const sleep = await call('GET', `/api/health/sleep?from=${from}&to=${to}`, { token })
  console.log(JSON.stringify(sleep.json, null, 2))
  const vitals = await call('GET', `/api/health/vitals/latest`, { token })
  console.log(JSON.stringify(vitals.json, null, 2))
  const status = await call('GET', `/api/health/sync/status`, { token })
  console.log(JSON.stringify(status.json, null, 2))
}

main().catch((err) => {
  console.error(err.message)
  process.exit(1)
})
