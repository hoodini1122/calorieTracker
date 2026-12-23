#!/usr/bin/env node
/**
 * Seed generated health data for the dev account (dev-user@example.com, the same account as the
 * frontend "Dev login"). Dev only.
 *
 * It covers the eight nights before today, so the v5 screens have a full seven-night sleep-debt window and
 * enough history for the stress baseline (three days of slots). For each night it writes sleep stages,
 * MOVEMENT intervals and steps; for each calendar day it writes heart rate; and for every type that a
 * wearable reports overnight and in the daytime (HRV, SpO2, respiratory rate, body temperature) it writes one
 * reading every 30 minutes. Nothing here is a production fixture: production code never reads this file.
 *
 * It talks only to the gateway, through the real sync contract: POST /api/health/sync/{TYPE} with the dev
 * token. It does not touch the database. Dev only: it refuses any host except localhost and 127.0.0.1
 * unless that exact host is passed with --allow-host.
 *
 * Idempotent: every record has a fixed id and a fixed lastModified, computed from its own time, so a re-run
 * sends the same records and the server stores each once. Daily totals carry a fresh totalsReadAt, so a
 * re-run replaces them with equal values.
 *
 * Dates are relative to today (in --zone): the eight nights ending yesterday, so the data does not rot.
 *
 * Prerequisite (a fresh database): the web app redirects every page, Health included, to onboarding until the
 * profile is complete. This script completes onboarding for the dev account when a profile field is missing,
 * with the same dev persona as scripts/seed-dev-data.ps1. It does not change a profile that is already complete.
 *
 * Deliberate gap: on the oldest of the eight days there is no ACTIVE_CALORIES record and no ACTIVE_CALORIES
 * total, so the UI shows its empty state for that metric on that day. Every other type is complete.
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

/** Nights (wake dates) generated: at least 8 for v5 (seven-night debt window plus stress baseline). */
const NIGHTS = 8
const STEP_BUCKET_MIN = 15
/** Overnight and daytime readings are at most 30 minutes apart (v5 architecture, section 5). */
const READING_EVERY_MIN = 30
const HEART_RATE_EVERY_MIN = 5
const MOVEMENT_EVERY_MIN = 15
const ACTIVE_KCAL_PER_STEP = 0.045
const METERS_PER_STEP = 0.72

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

/** Minutes after local midnight in a zone, for an instant. */
function localMinuteOfDay(ms, zone = ZONE) {
  const shifted = new Date(ms + offsetSeconds(zone, ms) * 1000)
  return shifted.getUTCHours() * 60 + shifted.getUTCMinutes()
}

function hhmmOf(totalMinutes) {
  return `${String(Math.floor(totalMinutes / 60)).padStart(2, '0')}:${String(totalMinutes % 60).padStart(2, '0')}`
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
const secs = (ms) => Math.floor(ms / 1000)
const round2 = (x) => Math.round(x * 100) / 100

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

// ---- the plan --------------------------------------------------------------------------------------

/** Wake dates of the generated nights, oldest first, ending yesterday. */
function nightDates(today) {
  const dates = []
  for (let n = NIGHTS; n >= 1; n--) dates.push(addDays(today, -n))
  return dates
}

/** One 15-minute step bucket per slot from 07:00 to 23:00 local, summing exactly to the day target. */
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
    const start = zonedInstant(date, hhmmOf(minute))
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

/** Shared envelope fields for a record that covers [startMs, endMs]. */
function envelope(id, startMs, endMs, lastModifiedMs) {
  return {
    id,
    lastModified: iso(lastModifiedMs),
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
    samples: null,
    stages: null,
  }
}

/** A single reading: an instant record, start = end. */
function instantRecord(type, t, value) {
  return { ...envelope(`demo-${slug(type)}-${secs(t)}`, t, t, t + 60_000), value }
}

const slug = (type) => type.toLowerCase().replace(/_/g, '-')

function buildPlan(today) {
  const wakeDates = nightDates(today)
  const oldest = wakeDates[0]
  const newest = wakeDates[wakeDates.length - 1]
  // Heart rate and readings run from the evening before the oldest night to the end of the newest wake date.
  const calendarDays = []
  for (let d = addDays(oldest, -1); d <= newest; d = addDays(d, 1)) calendarDays.push(d)

  const batches = {}
  const totals = { STEPS: [], DISTANCE: [], ACTIVE_CALORIES: [], SLEEP_SESSION: [] }
  const readAt = new Date().toISOString()
  const add = (type, rows) => {
    batches[type] = [...(batches[type] ?? []), ...rows]
  }

  // Steps, distance and active energy per wake date (the deliberate gap is ACTIVE_CALORIES on the oldest day).
  wakeDates.forEach((date, index) => {
    const target = 6000 + Math.floor(prng(`target:${date}`)() * 3001)
    const buckets = stepBuckets(date, target)
    const stepRows = buckets.map((b) => ({
      ...envelope(`demo-steps-${secs(b.start)}`, b.start, b.end, b.start + 60_000),
      value: b.steps,
    }))
    const distanceRows = buckets.map((b) => ({
      ...envelope(`demo-distance-${secs(b.start)}`, b.start, b.end, b.start + 60_000),
      value: round2(b.steps * METERS_PER_STEP),
    }))
    add('STEPS', stepRows)
    add('DISTANCE', distanceRows)
    totals.STEPS.push({ date, value: buckets.reduce((s, b) => s + b.steps, 0) })
    totals.DISTANCE.push({ date, value: round2(distanceRows.reduce((s, r) => s + r.value, 0)) })

    if (index > 0) {
      const calRows = buckets.map((b) => ({
        ...envelope(`demo-active-kcal-${secs(b.start)}`, b.start, b.end, b.start + 60_000),
        value: round2(b.steps * ACTIVE_KCAL_PER_STEP),
      }))
      add('ACTIVE_CALORIES', calRows)
      totals.ACTIVE_CALORIES.push({ date, value: round2(calRows.reduce((s, r) => s + r.value, 0)) })
    }
  })

  // Nights: sleep session with stages covering it exactly, plus MOVEMENT intervals and a resting heart rate.
  for (const wake of wakeDates) {
    const rnd = prng(`night:${wake}`)
    const bed = addDays(wake, -1)
    const bedMs = zonedInstant(bed, hhmmOf(22 * 60 + 30 + Math.floor(rnd() * 80)))
    const wakeMs = zonedInstant(wake, hhmmOf(6 * 60 + 20 + Math.floor(rnd() * 70)))
    const minutes = Math.round((wakeMs - bedMs) / 60_000)
    const stages = sleepStages(bedMs, wakeMs, wake)
    add('SLEEP_SESSION', [
      {
        ...envelope(`demo-sleep-${wake}`, bedMs, wakeMs, wakeMs + 60_000),
        stages,
      },
    ])
    totals.SLEEP_SESSION.push({ date: wake, value: minutes })

    const moveRnd = prng(`movement:${wake}`)
    const movement = []
    for (let t = bedMs; t < wakeMs; t += MOVEMENT_EVERY_MIN * 60_000) {
      const end = Math.min(wakeMs, t + MOVEMENT_EVERY_MIN * 60_000)
      const spike = moveRnd() < 0.15
      const value = spike ? 40 + Math.round(moveRnd() * 40) : Math.round(moveRnd() * 25)
      movement.push({ ...envelope(`demo-movement-${secs(t)}`, t, end, end + 60_000), value })
    }
    add('MOVEMENT', movement)

    add('RESTING_HEART_RATE', [instantRecord('RESTING_HEART_RATE', zonedInstant(wake, '07:00'), 56 + Math.round(rnd() * 5))])
  }

  // Heart rate: one envelope per calendar day, a sample every 5 minutes, with two elevated stretches a day.
  for (const day of calendarDays) {
    const rnd = prng(`hr:${day}`)
    const startMs = zonedInstant(day, '00:00')
    const endMs = zonedInstant(addDays(day, 1), '00:00') - 1000
    const samples = []
    for (let t = startMs; t <= endMs; t += HEART_RATE_EVERY_MIN * 60_000) {
      const minuteOfDay = (t - startMs) / 60_000
      let bpm = 54 + Math.round(rnd() * 6) + (minuteOfDay > 7 * 60 && minuteOfDay < 23 * 60 ? 8 : 0)
      const elevated =
        (minuteOfDay >= 8 * 60 + 15 && minuteOfDay <= 8 * 60 + 35) || (minuteOfDay >= 18 * 60 + 10 && minuteOfDay <= 18 * 60 + 40)
      if (elevated) bpm = 118 + Math.round(rnd() * 22)
      samples.push({ t: iso(t), bpm })
    }
    add('HEART_RATE', [{ ...envelope(`demo-hr-${day}`, startMs, endMs, endMs + 1000), samples }])
  }

  // Overnight and daytime readings: one every 30 minutes across the whole span, so no gap exceeds 30 minutes.
  const spanStart = zonedInstant(addDays(oldest, -1), '00:00')
  const spanEnd = zonedInstant(newest, '23:30')
  const readingRnd = {
    HRV_RMSSD: prng('hrv'),
    OXYGEN_SATURATION: prng('spo2'),
    RESPIRATORY_RATE: prng('rr'),
    BODY_TEMPERATURE: prng('temp'),
  }
  const readingRows = { HRV_RMSSD: [], OXYGEN_SATURATION: [], RESPIRATORY_RATE: [], BODY_TEMPERATURE: [] }
  for (let t = spanStart; t <= spanEnd; t += READING_EVERY_MIN * 60_000) {
    const night = localMinuteOfDay(t) < 6 * 60 + 30 || localMinuteOfDay(t) >= 23 * 60
    readingRows.HRV_RMSSD.push(instantRecord('HRV_RMSSD', t, Math.round((night ? 52 : 38) + readingRnd.HRV_RMSSD() * (night ? 18 : 14))))
    readingRows.OXYGEN_SATURATION.push(instantRecord('OXYGEN_SATURATION', t, 95 + Math.round(readingRnd.OXYGEN_SATURATION() * 3)))
    readingRows.RESPIRATORY_RATE.push(
      instantRecord('RESPIRATORY_RATE', t, Math.round((night ? 13 : 14) + readingRnd.RESPIRATORY_RATE() * (night ? 2 : 3))),
    )
    readingRows.BODY_TEMPERATURE.push(
      instantRecord('BODY_TEMPERATURE', t, round2((night ? 36.2 : 36.4) + readingRnd.BODY_TEMPERATURE() * 0.4)),
    )
  }
  for (const [type, rows] of Object.entries(readingRows)) add(type, rows)

  // One blood pressure reading, as before.
  add('BLOOD_PRESSURE', [{ ...instantRecord('BLOOD_PRESSURE', zonedInstant(newest, '09:30'), 118), value2: 76 }])

  return { wakeDates, batches, totals, readAt, newest, oldest }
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

  console.log(`zone ${ZONE}; today ${today}; nights ${plan.wakeDates[0]} to ${plan.newest} (${plan.wakeDates.length})`)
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
  const daily = await call(
    'GET',
    `/api/health/daily?from=${plan.oldest}&to=${plan.newest}&metrics=STEPS,DISTANCE_M,ACTIVE_KCAL,SLEEP_MIN`,
    { token },
  )
  console.log(JSON.stringify(daily.json, null, 2))
  const sleep = await call('GET', `/api/health/sleep?from=${plan.oldest}&to=${plan.newest}`, { token })
  console.log(JSON.stringify(sleep.json, null, 2))
  const vitals = await call('GET', `/api/health/vitals/latest`, { token })
  console.log(JSON.stringify(vitals.json, null, 2))
  const status = await call('GET', `/api/health/sync/status`, { token })
  console.log(JSON.stringify(status.json, null, 2))

  // The newest day's stress must be OK: the awake window is the one the Health summary shows.
  const stress = await call('GET', `/api/health/stress?date=${plan.newest}&zone=${encodeURIComponent(ZONE)}`, { token })
  const awake = stress.json?.awake?.status
  const duringSleep = stress.json?.duringSleep?.status
  console.log(`stress ${plan.newest}: awake ${awake ?? `HTTP ${stress.status}`}, duringSleep ${duringSleep ?? 'n/a'}`)
  if (awake !== 'OK') {
    console.error(`stress for ${plan.newest} is not OK (awake status ${awake ?? 'missing'})`)
    process.exitCode = 1
  }
}

main().catch((err) => {
  console.error(err.message)
  process.exit(1)
})
