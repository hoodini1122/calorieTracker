#!/usr/bin/env node
/**
 * Reproducible v5 UI baseline/verification screenshot capture script.
 *
 * Captures all 34 in-scope v5 screens in BOTH day and dark themes at exact
 * 400x872 CSS pixels (DPR=1) using headless Chrome over CDP — zero extra npm
 * dependencies required (uses Node 22+ built-in WebSocket/fetch).
 *
 * Output:
 *   docs/evidence/v5-ui/day/<state>.png
 *   docs/evidence/v5-ui/dark/<state>.png
 *   docs/evidence/v5-ui/README.md   (state id -> route -> screenshot paths)
 *
 * Usage:
 *   node docs/evidence/v5-ui/capture-v5.mjs
 *
 * Optional env vars:
 *   APP_URL       Reuse an already-running dev server (default: starts Vite)
 *   CHROME_PATH   Explicit Chrome/Edge executable path
 *   ONLY          Comma-separated state ids to capture (e.g. ONLY=s41,s52)
 *   THEMES        Comma-separated themes (default: day,dark)
 */

import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const OUT_DIR = path.dirname(__filename)
const REPO_ROOT = path.resolve(OUT_DIR, '..', '..', '..')
const FRONTEND_DIR = path.join(REPO_ROOT, 'frontend')
const FIXTURES_PATH = path.join(
  REPO_ROOT,
  'front-end mockup',
  'Health-App-Handoff-v5',
  'Health-App-Handoff-v5',
  'spec',
  'fixtures.json',
)
const FOOD_ASSETS_DIR = path.join(
  REPO_ROOT,
  'front-end mockup',
  'Health-App-Handoff-v5',
  'Health-App-Handoff-v5',
  'assets',
  'food',
)

function loadFoodDataUrls() {
  const names = [
    ['greekYogurt', 'greek-yogurt.png'],
    ['yogurtBerryBowl', 'yogurt-and-berry-bowl.png'],
    ['latte', 'latte.png'],
    ['salad', 'chicken-avocado-salad.png'],
    ['banana', 'banana.png'],
    ['blueberries', 'blueberries.png'],
    ['granola', 'granola.png'],
    ['rolledOats', 'rolled-oats.png'],
    ['avocado', 'avocado.png'],
  ]
  const out = {}
  for (const [key, file] of names) {
    const full = path.join(FOOD_ASSETS_DIR, file)
    if (fs.existsSync(full)) {
      out[key] = 'data:image/png;base64,' + fs.readFileSync(full).toString('base64')
    } else {
      out[key] = null
    }
  }
  return out
}

const VIEWPORT_WIDTH = 400
const VIEWPORT_HEIGHT = 872
const APP_PORT = 5179
const FAKE_NOW_ISO = '2026-12-22T08:39:00Z' // 09:39 +01:00 Europe/Amsterdam
const TIMEZONE = 'Europe/Amsterdam'

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean)

function findChrome() {
  for (const candidate of CHROME_CANDIDATES) {
    if (fs.existsSync(candidate)) return candidate
  }
  throw new Error(
    `Could not find Chrome/Edge executable. Set CHROME_PATH env var. Tried:\n${CHROME_CANDIDATES.join('\n')}`,
  )
}

function readPngSize(buf) {
  // PNG signature (8) + IHDR len (4) + "IHDR" (4) + width (4 BE) + height (4 BE)
  if (buf.length < 24 || buf.readUInt32BE(0) !== 0x89504e47) {
    throw new Error('Not a valid PNG buffer')
  }
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  }
}

async function waitForHttp(url, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs
  let lastErr
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url)
      if (res.ok || res.status < 500) return
    } catch (err) {
      lastErr = err
    }
    await new Promise((r) => setTimeout(r, 250))
  }
  throw new Error(`Timed out waiting for ${url}: ${lastErr?.message ?? 'no response'}`)
}

function startViteServer(port) {
  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm'
  const child = spawn(
    npmCmd,
    ['run', 'dev', '--', '--port', String(port), '--strictPort', '--host', '127.0.0.1'],
    {
      cwd: FRONTEND_DIR,
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: process.platform === 'win32',
    },
  )
  let logs = ''
  child.stdout.on('data', (d) => { logs += d.toString() })
  child.stderr.on('data', (d) => { logs += d.toString() })
  return {
    child,
    getLogs: () => logs,
    stop: async () => {
      if (child.killed || child.exitCode !== null) return
      if (process.platform === 'win32') {
        spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
      } else {
        child.kill('SIGTERM')
      }
      await new Promise((r) => setTimeout(r, 400))
    },
  }
}

function launchChrome(chromePath) {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nutritrack-v5-chrome-'))
  const args = [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--disable-extensions',
    '--mute-audio',
    '--hide-scrollbars',
    `--user-data-dir=${userDataDir}`,
    `--window-size=${VIEWPORT_WIDTH},${VIEWPORT_HEIGHT}`,
    '--remote-debugging-port=0',
    'about:blank',
  ]
  const child = spawn(chromePath, args, { stdio: ['ignore', 'ignore', 'pipe'] })
  return new Promise((resolve, reject) => {
    let stderr = ''
    const timer = setTimeout(() => {
      child.kill()
      reject(new Error(`Chrome failed to expose DevTools URL in time.\n${stderr}`))
    }, 15000)
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString()
      const m = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/)
      if (m) {
        clearTimeout(timer)
        resolve({
          child,
          browserWsUrl: m[1],
          stop: async () => {
            if (!child.killed && child.exitCode === null) {
              child.kill()
              await new Promise((r) => setTimeout(r, 300))
            }
            try {
              fs.rmSync(userDataDir, { recursive: true, force: true })
            } catch {
              // ignore temp cleanup failure on Windows
            }
          },
        })
      }
    })
    child.on('exit', (code) => {
      clearTimeout(timer)
      reject(new Error(`Chrome exited prematurely with code ${code}\n${stderr}`))
    })
  })
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl)
    this.nextId = 1
    this.pending = new Map()
    this.listeners = new Map()
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true })
      this.ws.addEventListener('error', (e) => reject(new Error(`CDP WS error: ${e.message ?? e}`)), { once: true })
    })
    this.ws.addEventListener('message', (event) => {
      const msg = JSON.parse(String(event.data))
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id)
        this.pending.delete(msg.id)
        if (msg.error) reject(new Error(`CDP error: ${msg.error.message} (${JSON.stringify(msg.error)})`))
        else resolve(msg.result)
      } else if (msg.method) {
        const fns = this.listeners.get(msg.method)
        if (fns) for (const fn of fns) fn(msg.params)
      }
    })
  }
  async send(method, params = {}, sessionId) {
    await this.ready
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      const payload = sessionId ? { id, method, params, sessionId } : { id, method, params }
      this.ws.send(JSON.stringify(payload))
    })
  }
  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, [])
    this.listeners.get(method).push(fn)
  }
  close() {
    try { this.ws.close() } catch { /* ignore */ }
  }
}

/**
 * Builds the init script injected into every document before app scripts run.
 * Overrides Date offset (still ticks forward normally), sets auth tokens & theme,
 * and mocks window.fetch for all NutriTrack API endpoints using spec/fixtures.json.
 */
function buildMockInitScript(theme, fixtures, options = {}) {
  const payload = JSON.stringify({
    theme,
    fakeNowMs: Date.parse(FAKE_NOW_ISO),
    fixtures,
    foodImages: options.foodImages || {},
    addedYogurt: Boolean(options.addedYogurt),
    seedActiveSession: Boolean(options.seedActiveSession),
    seedPlanDraft: Boolean(options.seedPlanDraft),
    s6PreviewOrder: Boolean(options.s6PreviewOrder),
  })
  return `(() => {
    const CFG = ${payload};
    const F = CFG.fixtures;
    const IMG = CFG.foodImages || {};

    // 1. Offset Date so local "today" is 2026-12-22 09:39 CET while still ticking normally.
    const REAL_DATE = Date;
    const BASE_REAL = REAL_DATE.now();
    const BASE_FAKE = CFG.fakeNowMs;
    const nowOffset = () => BASE_FAKE + (REAL_DATE.now() - BASE_REAL);
    function FakeDate(...args) {
      if (!(this instanceof FakeDate)) {
        return new REAL_DATE(nowOffset()).toString();
      }
      if (args.length === 0) return new REAL_DATE(nowOffset());
      return new REAL_DATE(...args);
    }
    FakeDate.prototype = REAL_DATE.prototype;
    FakeDate.now = nowOffset;
    FakeDate.parse = REAL_DATE.parse;
    FakeDate.UTC = REAL_DATE.UTC;
    globalThis.Date = FakeDate;

    // 2. Auth + Theme in localStorage (clean workout state unless page fetches active session).
    try {
      const fakeJwt = 'eyJhbGciOiJub25lIiwidHlwIjoiSldUIn0.' + btoa(JSON.stringify({ sub: 'u1' })).replace(/=+$/, '').replace(/\\+/g, '-').replace(/\\//g, '_') + '.sig';
      window.localStorage.clear();
      window.localStorage.setItem('nutritrack.accessToken', fakeJwt);
      window.localStorage.setItem('nutritrack.refreshToken', 'mock-v5-refresh-token');
      window.localStorage.setItem('nutritrack.theme', CFG.theme);
      document.documentElement.setAttribute('data-theme', CFG.theme);
      document.documentElement.style.colorScheme = CFG.theme;
    } catch (e) { console.error('init storage error', e); }

    // Mutable mock state (e.g. s32 snack added flow).
    const mockState = { addedYogurt: CFG.addedYogurt };
    window.__v5MockState = mockState;

    // --- Shared synthetic fixtures from spec/fixtures.json ---
    const DATE = F.date; // 2026-12-22
    const START_MS = Date.parse('2026-12-21T22:06:00Z'); // 23:06 +01:00
    const OFFSET_SEC = 3600;
    const isoAtMin = (min) => new REAL_DATE(START_MS + min * 60000).toISOString();
    const WEEK_DATES = ['2026-12-16','2026-12-17','2026-12-18','2026-12-19','2026-12-20','2026-12-21','2026-12-22'];

    const SLEEP_NIGHT = {
      sessionIds: [812],
      start: isoAtMin(0),
      end: isoAtMin(F.sleep.windowMin),
      startOffsetSec: OFFSET_SEC,
      endOffsetSec: OFFSET_SEC,
      dataOrigin: 'com.example.ring',
      inBedSec: F.sleep.windowMin * 60,
      asleepSec: F.sleep.asleepMin * 60,
      asleepBasis: 'STAGES',
      stageSec: {
        AWAKE: F.sleep.byStageMin.Awake * 60,
        REM: F.sleep.byStageMin.REM * 60,
        LIGHT: F.sleep.byStageMin.Light * 60,
        DEEP: F.sleep.byStageMin.Deep * 60,
        ASLEEP_UNSPECIFIED: 0,
        UNKNOWN: 0,
      },
    };

    const SLEEP_STAGES = F.sleep.segments.map((seg) => ({
      stage: seg.stage.toUpperCase(),
      start: isoAtMin(seg.fromMinute),
      end: isoAtMin(seg.toMinute),
    }));

    const VITAL_ID_MAP = {
      heartRate: 'HEART_RATE',
      spo2: 'OXYGEN_SATURATION',
      hrv: 'HRV_RMSSD',
      respiratoryRate: 'RESPIRATORY_RATE',
      temperature: 'BODY_TEMPERATURE',
    };

    const SLEEP_VITALS = F.vitals.map((v) => {
      const samples = F.sleep.sampleOffsetsMin.map((off, i) => ({
        t: isoAtMin(off),
        v: v.overnightPlot[i],
      }));
      const vals = v.overnightPlot;
      return {
        metric: VITAL_ID_MAP[v.id],
        unit: v.unit,
        avg: v.overnightDisplayAverage,
        min: Math.min(...vals),
        max: Math.max(...vals),
        count: samples.length,
        samples,
      };
    });

    const MOVEMENT_POINTS = F.sleep.movementRelative.map((val, i) => {
      const segMin = F.sleep.windowMin / F.sleep.movementRelative.length;
      return {
        start: isoAtMin(i * segMin),
        end: isoAtMin((i + 1) * segMin),
        v: val,
      };
    });

    const SLEEP_DETAIL = {
      wakeDate: DATE,
      night: SLEEP_NIGHT,
      stages: SLEEP_STAGES,
      vitals: SLEEP_VITALS,
      movement: { points: MOVEMENT_POINTS },
    };

    const SLEEP_NIGHTS = WEEK_DATES.map((d, i) => ({
      wakeDate: d,
      night: {
        ...SLEEP_NIGHT,
        start: new REAL_DATE(Date.parse(d + 'T07:04:00+01:00') - (F.sleep.weekAsleepMin[i] + 16) * 60000).toISOString(),
        end: d + 'T06:04:00Z',
        asleepSec: F.sleep.weekAsleepMin[i] * 60,
        inBedSec: (F.sleep.weekAsleepMin[i] + 16) * 60,
      },
    }));

    // Previous week nights (for breakdown markers: Awake 5%, REM 21%, Light 54%, Deep 20%)
    const PREV_WEEK_NIGHTS = ['2026-12-15','2026-12-16','2026-12-17','2026-12-18','2026-12-19','2026-12-20','2026-12-21'].map((d) => ({
      wakeDate: d,
      night: {
        ...SLEEP_NIGHT,
        inBedSec: 480 * 60,
        asleepSec: 456 * 60,
        stageSec: {
          AWAKE: 24 * 60,
          REM: Math.round(480 * 0.21) * 60,
          LIGHT: Math.round(480 * 0.54) * 60,
          DEEP: Math.round(480 * 0.20) * 60,
          ASLEEP_UNSPECIFIED: 0,
          UNKNOWN: 0,
        },
      },
    }));

    const LATEST_TIME_TO_UTC = (hhmm) => {
      const [h, m] = hhmm.split(':').map(Number);
      return '2026-12-22T' + String(h - 1).padStart(2, '0') + ':' + String(m).padStart(2, '0') + ':00Z';
    };

    const VITALS_OVERVIEW = {
      date: DATE,
      restingHeartRate: { t: '2026-12-22T06:00:00Z', v: 58, dataOrigin: 'com.example.ring' },
      metrics: F.vitals.map((v) => ({
        metric: VITAL_ID_MAP[v.id],
        unit: v.unit,
        latest: { t: LATEST_TIME_TO_UTC(v.latestTime), v: v.latest, dataOrigin: 'com.example.ring' },
        days: WEEK_DATES.map((d, i) => ({
          date: d,
          morning: { t: d + 'T08:30:00Z', v: v.weeklyMorning[i] },
          sleep: { avg: v.weeklySleep[i], min: v.weeklySleep[i] - 2, max: v.weeklySleep[i] + 2, count: 16 },
        })),
      })),
    };

    const buildStressSlots = (bars, startIso, endIso) => {
      const sMs = Date.parse(startIso);
      const eMs = Date.parse(endIso);
      const step = (eMs - sMs) / bars.length;
      return bars.map((score, i) => ({
        start: new REAL_DATE(sMs + i * step).toISOString(),
        end: new REAL_DATE(sMs + (i + 1) * step).toISOString(),
        score,
      }));
    };

    const STRESS_RESPONSE = {
      date: DATE,
      method: 'hrv-hr-v1',
      bands: { low: [0, 33], moderate: [34, 66], high: [67, 100] },
      awake: {
        status: 'OK',
        start: '2026-12-22T06:04:00Z',
        end: '2026-12-22T08:38:00Z',
        startBasis: 'WAKE',
        latest: { t: '2026-12-22T08:38:00Z', score: F.stress.awake.latest },
        average: F.stress.awake.average,
        lowest: Math.min(...F.stress.awake.bars),
        highest: Math.max(...F.stress.awake.bars),
        levelSec: {
          low: F.stress.awake.minutesByLevel[0] * 60,
          moderate: F.stress.awake.minutesByLevel[1] * 60,
          high: F.stress.awake.minutesByLevel[2] * 60,
        },
        unmeasuredSec: 0,
        excludedSec: 0,
        slots: buildStressSlots(F.stress.awake.bars, '2026-12-22T06:04:00Z', '2026-12-22T08:38:00Z'),
      },
      duringSleep: {
        status: 'OK',
        start: isoAtMin(0),
        end: isoAtMin(F.sleep.windowMin),
        latest: null,
        average: F.stress.duringSleep.average,
        lowest: Math.min(...F.stress.duringSleep.bars),
        highest: Math.max(...F.stress.duringSleep.bars),
        levelSec: {
          low: F.stress.duringSleep.minutesByLevel[0] * 60,
          moderate: F.stress.duringSleep.minutesByLevel[1] * 60,
          high: F.stress.duringSleep.minutesByLevel[2] * 60,
        },
        unmeasuredSec: 0,
        excludedSec: 0,
        slots: buildStressSlots(F.stress.duringSleep.bars, isoAtMin(0), isoAtMin(F.sleep.windowMin)),
      },
    };

    const GREEK_YOGURT = {
      id: 'prod-greek-yogurt',
      submissionId: null,
      barcode: '8712345678901',
      source: 'OFF',
      name: 'Greek yogurt',
      brand: 'Plain',
      quantityLabel: '100 g',
      servingSizeG: null,
      densityGPerMl: null,
      imageUrl: IMG.greekYogurt || null,
      nutriScore: 'A',
      ingredientsText: 'Pasteurized milk, live yogurt cultures.',
      allergenTags: ['en:milk'],
      offLastSyncedAt: null,
      nutrients: [
        { code: 'energy_kcal', amountPer100g: 80, unit: 'kcal', estimated: false },
        { code: 'protein', amountPer100g: 10, unit: 'g', estimated: false },
        { code: 'carbohydrates', amountPer100g: 4, unit: 'g', estimated: false },
        { code: 'fat', amountPer100g: 2.6667, unit: 'g', estimated: false },
        { code: 'fiber', amountPer100g: 0, unit: 'g', estimated: false },
        { code: 'sugars', amountPer100g: 3.6, unit: 'g', estimated: false },
        { code: 'calcium', amountPer100g: 110, unit: 'mg', estimated: false },
      ],
    };

    const SEARCH_PRODUCTS = [
      GREEK_YOGURT,
      {
        ...GREEK_YOGURT,
        id: 'prod-yogurt-bowl',
        name: 'Yogurt & berry bowl',
        brand: '1 bowl',
        quantityLabel: '320 g',
        imageUrl: IMG.yogurtBerryBowl || null,
        nutrients: [
          { code: 'energy_kcal', amountPer100g: 384, unit: 'kcal', estimated: false },
          { code: 'protein', amountPer100g: 6.5, unit: 'g', estimated: false },
          { code: 'carbohydrates', amountPer100g: 16, unit: 'g', estimated: false },
          { code: 'fat', amountPer100g: 3.2, unit: 'g', estimated: false },
        ],
      },
      {
        ...GREEK_YOGURT,
        id: 'prod-natural-yogurt',
        name: 'Natural yogurt',
        brand: 'Plain',
        quantityLabel: '100 g',
        imageUrl: IMG.greekYogurt || null,
        nutrients: [
          { code: 'energy_kcal', amountPer100g: 65, unit: 'kcal', estimated: false },
          { code: 'protein', amountPer100g: 5.5, unit: 'g', estimated: false },
          { code: 'carbohydrates', amountPer100g: 4.7, unit: 'g', estimated: false },
          { code: 'fat', amountPer100g: 2.5, unit: 'g', estimated: false },
        ],
      },
      {
        ...GREEK_YOGURT,
        id: 'prod-greek-lowfat',
        name: 'Greek yogurt',
        brand: 'Low fat',
        quantityLabel: '100 g',
        imageUrl: IMG.greekYogurt || null,
        nutrients: [
          { code: 'energy_kcal', amountPer100g: 73, unit: 'kcal', estimated: false },
          { code: 'protein', amountPer100g: 9.8, unit: 'g', estimated: false },
          { code: 'carbohydrates', amountPer100g: 3.8, unit: 'g', estimated: false },
          { code: 'fat', amountPer100g: 2.0, unit: 'g', estimated: false },
        ],
      },
      {
        ...GREEK_YOGURT,
        id: 'prod-yogurt-berries',
        name: 'Yogurt with berries',
        brand: '1 pot',
        quantityLabel: '150 g',
        imageUrl: IMG.yogurtBerryBowl || null,
        nutrients: [
          { code: 'energy_kcal', amountPer100g: 128, unit: 'kcal', estimated: false },
          { code: 'protein', amountPer100g: 7.2, unit: 'g', estimated: false },
          { code: 'carbohydrates', amountPer100g: 14.0, unit: 'g', estimated: false },
          { code: 'fat', amountPer100g: 2.9, unit: 'g', estimated: false },
        ],
      },
      {
        ...GREEK_YOGURT,
        id: 'prod-rolled-oats',
        name: 'Rolled oats',
        brand: 'Grain Mill',
        quantityLabel: '50 g',
        imageUrl: IMG.rolledOats || null,
        nutrients: [
          { code: 'energy_kcal', amountPer100g: 379, unit: 'kcal', estimated: false },
          { code: 'protein', amountPer100g: 13.2, unit: 'g', estimated: false },
          { code: 'carbohydrates', amountPer100g: 67.7, unit: 'g', estimated: false },
          { code: 'fat', amountPer100g: 6.5, unit: 'g', estimated: false },
        ],
      },
      {
        ...GREEK_YOGURT,
        id: 'prod-banana',
        name: 'Banana',
        brand: null,
        quantityLabel: '1 medium',
        imageUrl: IMG.banana || null,
        nutrients: [
          { code: 'energy_kcal', amountPer100g: 89, unit: 'kcal', estimated: false },
          { code: 'protein', amountPer100g: 1.1, unit: 'g', estimated: false },
          { code: 'carbohydrates', amountPer100g: 22.8, unit: 'g', estimated: false },
          { code: 'fat', amountPer100g: 0.3, unit: 'g', estimated: false },
        ],
      },
    ];

    const BASE_ENTRIES = [
      {
        id: 'e-bowl', productId: 'prod-yogurt-bowl', submissionId: null,
        productName: 'Yogurt & berry bowl', brand: '1 bowl',
        weightG: 320, mealType: 'BREAKFAST',
        imageUrl: IMG.yogurtBerryBowl || null,
        consumedAt: '2026-12-22T07:30:00Z', createdAt: '2026-12-22T07:30:00Z',
        nutrients: [
          { code: 'energy_kcal', amount: 384, amountPer100g: 120, unit: 'kcal' },
          { code: 'protein', amount: 21, amountPer100g: 6.5, unit: 'g' },
          { code: 'carbohydrates', amount: 51, amountPer100g: 16, unit: 'g' },
          { code: 'fat', amount: 10, amountPer100g: 3.2, unit: 'g' },
        ],
      },
      {
        id: 'e-latte', productId: 'p-latte', submissionId: null,
        productName: 'Latte', brand: '1 cup · 250 ml',
        weightG: 250, mealType: 'BREAKFAST',
        imageUrl: IMG.latte || null,
        consumedAt: '2026-12-22T07:45:00Z', createdAt: '2026-12-22T07:45:00Z',
        nutrients: [
          { code: 'energy_kcal', amount: 130, amountPer100g: 52, unit: 'kcal' },
          { code: 'protein', amount: 8, amountPer100g: 3.2, unit: 'g' },
          { code: 'carbohydrates', amount: 12, amountPer100g: 4.8, unit: 'g' },
          { code: 'fat', amount: 5, amountPer100g: 2.0, unit: 'g' },
        ],
      },
      {
        id: 'e-salad', productId: 'p-salad', submissionId: null,
        productName: 'Chicken avocado salad', brand: '1 bowl',
        weightG: 420, mealType: 'LUNCH',
        imageUrl: IMG.salad || null,
        consumedAt: '2026-12-22T12:15:00Z', createdAt: '2026-12-22T12:15:00Z',
        nutrients: [
          { code: 'energy_kcal', amount: 615, amountPer100g: 146.4, unit: 'kcal' },
          { code: 'protein', amount: 59, amountPer100g: 14.0, unit: 'g' },
          { code: 'carbohydrates', amount: 44, amountPer100g: 10.5, unit: 'g' },
          { code: 'fat', amount: 23, amountPer100g: 5.5, unit: 'g' },
        ],
      },
      {
        id: 'e-banana', productId: 'prod-banana', submissionId: null,
        productName: 'Banana', brand: '1 medium',
        weightG: 118, mealType: 'SNACK',
        imageUrl: IMG.banana || null,
        consumedAt: '2026-12-22T14:30:00Z', createdAt: '2026-12-22T14:30:00Z',
        nutrients: [
          { code: 'energy_kcal', amount: 105, amountPer100g: 89, unit: 'kcal' },
          { code: 'protein', amount: 1, amountPer100g: 1.1, unit: 'g' },
          { code: 'carbohydrates', amount: 27, amountPer100g: 22.8, unit: 'g' },
          { code: 'fat', amount: 0, amountPer100g: 0.3, unit: 'g' },
        ],
      },
    ];

    const ADDED_YOGURT = {
      id: 'e-new-yogurt', productId: GREEK_YOGURT.id, submissionId: null,
      productName: 'Greek yogurt', brand: null,
      weightG: 150, mealType: 'SNACK',
      imageUrl: IMG.greekYogurt || null,
      consumedAt: '2026-12-22T08:30:00Z', createdAt: '2026-12-22T08:30:00Z',
      nutrients: [
        { code: 'energy_kcal', amount: 120, amountPer100g: 80, unit: 'kcal' },
        { code: 'protein', amount: 15, amountPer100g: 10, unit: 'g' },
        { code: 'carbohydrates', amount: 6, amountPer100g: 4, unit: 'g' },
        { code: 'fat', amount: 4, amountPer100g: 2.6667, unit: 'g' },
      ],
    };

    const makeDiarySummary = (date) => {
      const added = mockState.addedYogurt;
      return {
        date,
        totals: [
          { code: 'energy_kcal', amount: added ? F.nutrition.afterKcal : F.nutrition.beforeKcal, unit: 'kcal', target: F.nutrition.goalKcal },
          { code: 'protein', amount: added ? F.nutrition.afterGrams[0] : F.nutrition.consumedGrams[0], unit: 'g', target: F.nutrition.targetGrams[0] },
          { code: 'carbohydrates', amount: added ? F.nutrition.afterGrams[1] : F.nutrition.consumedGrams[1], unit: 'g', target: F.nutrition.targetGrams[1] },
          { code: 'fat', amount: added ? F.nutrition.afterGrams[2] : F.nutrition.consumedGrams[2], unit: 'g', target: F.nutrition.targetGrams[2] },
          { code: 'vitamin_a', amount: 525, unit: 'ug', target: 750 },
          { code: 'vitamin_c', amount: 68, unit: 'mg', target: 80 },
          { code: 'vitamin_d', amount: 6, unit: 'ug', target: 10 },
          { code: 'vitamin_b12', amount: 2, unit: 'ug', target: 2.5 },
          { code: 'calcium', amount: 615, unit: 'mg', target: 1000 },
          { code: 'iron', amount: 9, unit: 'mg', target: 14 },
          { code: 'potassium', amount: 2100, unit: 'mg', target: 3500 },
          { code: 'zinc', amount: 7, unit: 'mg', target: 10 },
        ],
        water: { amountMl: 1200, targetMl: 2500 },
      };
    };

    const EXERCISES = [
      { id: 'bench-press', name: 'Bench press', equipment: 'BARBELL', loadMode: 'TOTAL', primary: { group: 'CHEST', label: 'Chest', mapKeys: ['chest'] }, secondary: [{ group: 'SHOULDERS', label: 'Shoulders', mapKeys: ['shoulder'] }, { group: 'TRICEPS', label: 'Triceps', mapKeys: ['tricep'] }], defaults: { sets: 3, reps: 8, restSec: 90 } },
      { id: 'incline-dumbbell-press', name: 'Incline dumbbell press', equipment: 'DUMBBELLS', loadMode: 'PER_HAND', primary: { group: 'CHEST', label: 'Chest', mapKeys: ['chest'] }, secondary: [{ group: 'SHOULDERS', label: 'Shoulders', mapKeys: ['shoulder'] }, { group: 'TRICEPS', label: 'Triceps', mapKeys: ['tricep'] }], defaults: { sets: 3, reps: 10, restSec: 90 } },
      { id: 'push-up', name: 'Push-up', equipment: 'BODYWEIGHT', loadMode: 'BODYWEIGHT', primary: { group: 'CHEST', label: 'Chest', mapKeys: ['chest'] }, secondary: [{ group: 'TRICEPS', label: 'Triceps', mapKeys: ['tricep'] }, { group: 'CORE', label: 'Core', mapKeys: ['abs'] }], defaults: { sets: 3, reps: 15, restSec: 60 } },
      { id: 'shoulder-press', name: 'Shoulder press', equipment: 'DUMBBELLS', loadMode: 'PER_HAND', primary: { group: 'SHOULDERS', label: 'Shoulders', mapKeys: ['shoulder'] }, secondary: [{ group: 'TRICEPS', label: 'Triceps', mapKeys: ['tricep'] }], defaults: { sets: 3, reps: 10, restSec: 90 } },
      { id: 'lateral-raise', name: 'Lateral raise', equipment: 'DUMBBELLS', loadMode: 'PER_HAND', primary: { group: 'SHOULDERS', label: 'Shoulders', mapKeys: ['shoulder'] }, secondary: [], defaults: { sets: 3, reps: 12, restSec: 60 } },
      { id: 'triceps-pushdown', name: 'Triceps pushdown', equipment: 'CABLE', loadMode: 'TOTAL', primary: { group: 'TRICEPS', label: 'Triceps', mapKeys: ['tricep'] }, secondary: [{ group: 'FOREARMS', label: 'Forearms', mapKeys: ['arm'] }], defaults: { sets: 3, reps: 12, restSec: 60 } },
      { id: 'dumbbell-row', name: 'Dumbbell row', equipment: 'DUMBBELLS', loadMode: 'PER_HAND', primary: { group: 'BACK', label: 'Back', mapKeys: ['lats', 'upper'] }, secondary: [{ group: 'BICEPS', label: 'Biceps', mapKeys: ['bicep'] }], defaults: { sets: 3, reps: 10, restSec: 90 } },
      { id: 'biceps-curl', name: 'Biceps curl', equipment: 'DUMBBELLS', loadMode: 'PER_HAND', primary: { group: 'BICEPS', label: 'Biceps', mapKeys: ['bicep'] }, secondary: [{ group: 'FOREARMS', label: 'Forearms', mapKeys: ['arm'] }], defaults: { sets: 3, reps: 12, restSec: 60 } },
      { id: 'barbell-squat', name: 'Barbell squat', equipment: 'BARBELL', loadMode: 'TOTAL', primary: { group: 'QUADS', label: 'Quads', mapKeys: ['quad'] }, secondary: [{ group: 'GLUTES', label: 'Glutes', mapKeys: ['glute'] }, { group: 'HAMSTRINGS', label: 'Hamstrings', mapKeys: ['ham'] }], defaults: { sets: 3, reps: 8, restSec: 120 } },
    ];

    const ACTIVE_PLAN = {
      id: 'plan-1',
      name: 'Strength split',
      startDate: '2026-12-07',
      durationWeeks: 6,
      active: true,
      version: 2,
      workouts: [
        {
          id: 'w-legs-mon', dayOfWeek: 1, name: 'Legs', estimatedMin: 50, setCount: 12,
          exercises: [
            { id: 'pl-1', exerciseId: 'barbell-squat', sets: 4, reps: 8, restSec: 150, targetKg: 80 },
            { id: 'pl-2', exerciseId: 'dumbbell-row', sets: 4, reps: 10, restSec: 120, targetKg: 22 },
            { id: 'pl-3', exerciseId: 'lateral-raise', sets: 4, reps: 12, restSec: 60, targetKg: 6 },
            { id: 'pl-4', exerciseId: 'biceps-curl', sets: 3, reps: 12, restSec: 60, targetKg: 12 },
          ],
        },
        {
          id: 'w-push', dayOfWeek: 2, name: 'Push day', estimatedMin: 45, setCount: 15,
          exercises: [
            { id: 'pe-1', exerciseId: 'bench-press', sets: 3, reps: 8, restSec: 90, targetKg: 60 },
            { id: 'pe-2', exerciseId: 'incline-dumbbell-press', sets: 3, reps: 10, restSec: 90, targetKg: 18 },
            { id: 'pe-3', exerciseId: 'shoulder-press', sets: 3, reps: 10, restSec: 90, targetKg: 14 },
            { id: 'pe-4', exerciseId: 'lateral-raise', sets: 3, reps: 12, restSec: 60, targetKg: 6 },
            { id: 'pe-5', exerciseId: 'triceps-pushdown', sets: 3, reps: 12, restSec: 60, targetKg: 20 },
          ],
        },
        {
          id: 'w-pull', dayOfWeek: 4, name: 'Pull day', estimatedMin: 45, setCount: 15,
          exercises: [
            { id: 'pe-6', exerciseId: 'dumbbell-row', sets: 3, reps: 10, restSec: 90, targetKg: 22 },
            { id: 'pe-7', exerciseId: 'biceps-curl', sets: 3, reps: 12, restSec: 60, targetKg: 12 },
            { id: 'pe-7b', exerciseId: 'push-up', sets: 3, reps: 15, restSec: 60, targetKg: null },
            { id: 'pe-7c', exerciseId: 'lateral-raise', sets: 3, reps: 12, restSec: 60, targetKg: 6 },
            { id: 'pe-7d', exerciseId: 'shoulder-press', sets: 3, reps: 10, restSec: 90, targetKg: 14 },
          ],
        },
        {
          id: 'w-full', dayOfWeek: 6, name: 'Full body', estimatedMin: 55, setCount: 18,
          exercises: [
            { id: 'pe-8', exerciseId: 'barbell-squat', sets: 3, reps: 8, restSec: 120, targetKg: 80 },
            { id: 'pe-9', exerciseId: 'bench-press', sets: 3, reps: 8, restSec: 90, targetKg: 60 },
            { id: 'pe-10', exerciseId: 'dumbbell-row', sets: 3, reps: 10, restSec: 90, targetKg: 22 },
            { id: 'pe-11', exerciseId: 'shoulder-press', sets: 3, reps: 10, restSec: 90, targetKg: 14 },
            { id: 'pe-12', exerciseId: 'biceps-curl', sets: 3, reps: 12, restSec: 60, targetKg: 12 },
            { id: 'pe-13', exerciseId: 'triceps-pushdown', sets: 3, reps: 12, restSec: 60, targetKg: 20 },
          ],
        },
      ],
      summary: {
        daysPerWeek: 4,
        exerciseCount: 20,
        setCount: 60,
        endDate: '2027-01-17',
        plannedSetsByGroup: [
          { group: 'BACK', sets: 12 }, { group: 'CHEST', sets: 9 }, { group: 'SHOULDERS', sets: 9 },
          { group: 'QUADS', sets: 9 }, { group: 'BICEPS', sets: 6 }, { group: 'HAMSTRINGS', sets: 6 },
          { group: 'GLUTES', sets: 3 }, { group: 'TRICEPS', sets: 3 }, { group: 'CORE', sets: 3 },
        ],
      },
    };

    const SECONDARY_PLAN = {
      id: 'plan-2',
      name: 'Full body',
      startDate: '2026-12-21',
      durationWeeks: 4,
      active: false,
      version: 1,
      workouts: [],
      summary: {
        daysPerWeek: 3,
        exerciseCount: 15,
        setCount: 45,
        endDate: '2027-01-17',
        plannedSetsByGroup: [],
      },
    };

    const ACTIVE_SESSION = {
      id: 'sess-active-1',
      status: 'IN_PROGRESS',
      revision: 3,
      planId: 'plan-1',
      planWorkoutId: 'w-push',
      planName: 'Strength split',
      name: 'Push day',
      localDate: DATE,
      startedAt: '2026-12-22T08:12:00Z',
      finishedAt: null,
      exercises: [
        {
          id: 'se-bench', exerciseId: 'bench-press', loadMode: 'TOTAL', primaryGroup: 'CHEST',
          plannedSets: 3, plannedReps: 8, restSec: 90,
          previousSets: [{ kg: 57.5, reps: 8 }, { kg: 57.5, reps: 8 }, { kg: 57.5, reps: 8 }],
          sets: [
            { id: 'sb-1', kg: 60, reps: 8, completedAt: '2026-12-22T08:16:00Z' },
            { id: 'sb-2', kg: 60, reps: 8, completedAt: '2026-12-22T08:19:00Z' },
            { id: 'sb-3', kg: 60, reps: 8, completedAt: null },
          ],
        },
        {
          id: 'se-incline', exerciseId: 'incline-dumbbell-press', loadMode: 'PER_HAND', primaryGroup: 'CHEST',
          plannedSets: 3, plannedReps: 10, restSec: 90,
          previousSets: [{ kg: 18, reps: 10 }, { kg: 18, reps: 10 }, { kg: 18, reps: 10 }],
          sets: [
            { id: 'si-1', kg: 18, reps: 10, completedAt: null },
            { id: 'si-2', kg: 18, reps: 10, completedAt: null },
            { id: 'si-3', kg: 18, reps: 10, completedAt: null },
          ],
        },
        {
          id: 'se-shoulder', exerciseId: 'shoulder-press', loadMode: 'PER_HAND', primaryGroup: 'SHOULDERS',
          plannedSets: 3, plannedReps: 10, restSec: 90,
          sets: [
            { id: 'ss-1', kg: 14, reps: 10, completedAt: null },
            { id: 'ss-2', kg: 14, reps: 10, completedAt: null },
            { id: 'ss-3', kg: 14, reps: 10, completedAt: null },
          ],
        },
        {
          id: 'se-lateral', exerciseId: 'lateral-raise', loadMode: 'PER_HAND', primaryGroup: 'SHOULDERS',
          plannedSets: 3, plannedReps: 12, restSec: 60,
          sets: [
            { id: 'sl-1', kg: 6, reps: 12, completedAt: null },
            { id: 'sl-2', kg: 6, reps: 12, completedAt: null },
            { id: 'sl-3', kg: 6, reps: 12, completedAt: null },
          ],
        },
        {
          id: 'se-triceps', exerciseId: 'triceps-pushdown', loadMode: 'TOTAL', primaryGroup: 'TRICEPS',
          plannedSets: 3, plannedReps: 12, restSec: 60,
          sets: [
            { id: 'st-1', kg: 20, reps: 12, completedAt: null },
            { id: 'st-2', kg: 20, reps: 12, completedAt: null },
            { id: 'st-3', kg: 20, reps: 12, completedAt: null },
          ],
        },
      ],
      summary: null,
    };

    // Pre-seed rest timer & active session only when state requests it (s3),
    // and pre-seed a populated plan draft for s4 ("New plan").
    if (CFG.seedActiveSession) {
      window.localStorage.setItem(
        'nutritrack.activeWorkout.u1',
        JSON.stringify({
          session: {
            ...ACTIVE_SESSION,
            startedAt: new REAL_DATE(nowOffset() - (8 * 60 + 24) * 1000).toISOString(),
          },
          restTimer: {
            endsAt: Date.now() + 48 * 1000,
            durationSec: 90,
            sessionExerciseId: 'se-bench',
          },
        }),
      );
    }
    if (CFG.seedPlanDraft) {
      window.sessionStorage.setItem(
        'nutritrack.planDraft.new',
        JSON.stringify({
          planId: 'draft-plan-1',
          name: 'Strength split',
          startDate: '2026-12-07',
          durationWeeks: 6,
          workouts: ACTIVE_PLAN.workouts,
          selectedWorkoutIdx: 1,
          saveId: 'draft-save-1',
          contentHash: 'draft',
        }),
      );
    }

    const FINISHED_SESSION = {
      ...ACTIVE_SESSION,
      id: 'sess-push-1',
      status: 'FINISHED',
      startedAt: '2026-12-22T07:00:00Z',
      finishedAt: '2026-12-22T07:44:12Z',
      exercises: ACTIVE_SESSION.exercises.map((ex) => ({
        ...ex,
        sets: ex.sets.map((s) => ({ ...s, completedAt: '2026-12-22T07:30:00Z' })),
      })),
      summary: {
        durationSec: 2652,
        completedSets: 15,
        plannedSets: 15,
        volumeKg: 4512,
        setsByGroup: [
          { group: 'CHEST', completedSets: 6 },
          { group: 'SHOULDERS', completedSets: 6 },
          { group: 'TRICEPS', completedSets: 3 },
        ],
        personalBests: [
          { exerciseId: 'bench-press', kg: 60, reps: 8, previousKg: 57.5, previousReps: 8 },
        ],
      },
    };

    const json = (data, status = 200) =>
      new Response(JSON.stringify(data), {
        status,
        headers: { 'Content-Type': 'application/json' },
      });

    const origFetch = globalThis.fetch.bind(globalThis);
    globalThis.fetch = async (input, init) => {
      const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      let u;
      try { u = new URL(urlStr, window.location.origin); } catch { return origFetch(input, init); }
      const p = u.pathname;
      const method = (init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();

      if (!p.startsWith('/api/')) return origFetch(input, init);

      // Users / profile / onboarding
      if (p === '/api/users/me') {
        return json({
          id: 'u1', email: 'alex@nutritrack.local', displayName: 'Alex',
          avatarUrl: null, role: 'USER', sex: 'MALE', birthDate: '1993-05-14',
          heightCm: 178, activityLevel: 'MODERATE', objective: 'MAINTAIN',
        });
      }
      if (p === '/api/users/me/weight') {
        return json([
          { id: 'w1', weightKg: 76.8, measuredAt: '2026-11-24T07:30:00Z' },
          { id: 'w2', weightKg: 76.5, measuredAt: '2026-12-01T07:30:00Z' },
          { id: 'w3', weightKg: 76.2, measuredAt: '2026-12-08T07:30:00Z' },
          { id: 'w4', weightKg: 75.9, measuredAt: '2026-12-15T07:30:00Z' },
          { id: 'w5', weightKg: 75.6, measuredAt: '2026-12-22T07:30:00Z' },
        ]);
      }
      if (p === '/api/users/me/goals') {
        return json([
          { id: 'g1', nutrientCode: 'energy_kcal', targetValue: F.nutrition.goalKcal, unit: 'kcal' },
          { id: 'g2', nutrientCode: 'protein', targetValue: F.nutrition.targetGrams[0], unit: 'g' },
          { id: 'g3', nutrientCode: 'carbohydrates', targetValue: F.nutrition.targetGrams[1], unit: 'g' },
          { id: 'g4', nutrientCode: 'fat', targetValue: F.nutrition.targetGrams[2], unit: 'g' },
        ]);
      }
      if (p.startsWith('/api/users/me/update-messages')) {
        return new Response(null, { status: 204 });
      }

      // Products
      if (p === '/api/products/search') {
        const q = (u.searchParams.get('q') || '').trim().toLowerCase();
        const items = q
          ? SEARCH_PRODUCTS.filter((item) => item.name.toLowerCase().includes(q) || (item.brand || '').toLowerCase().includes(q))
          : SEARCH_PRODUCTS;
        return json({ query: q, page: 1, pageSize: 10, items: items.length ? items : SEARCH_PRODUCTS });
      }
      if (p.startsWith('/api/products/barcode/')) {
        return json(GREEK_YOGURT);
      }
      if (p.startsWith('/api/products/')) {
        const pid = decodeURIComponent(p.split('/').pop());
        return json(SEARCH_PRODUCTS.find((x) => x.id === pid) || GREEK_YOGURT);
      }

      // Diary
      if (p === '/api/diary/summary') {
        return json(makeDiarySummary(u.searchParams.get('date') || DATE));
      }
      if (p === '/api/diary/entries' && method === 'GET') {
        return json(mockState.addedYogurt ? [...BASE_ENTRIES, ADDED_YOGURT] : BASE_ENTRIES);
      }
      if (p === '/api/diary/entries' && method === 'POST') {
        mockState.addedYogurt = true;
        return json(ADDED_YOGURT, 201);
      }
      if (p.startsWith('/api/diary/entries/') && method === 'DELETE') {
        mockState.addedYogurt = false;
        return new Response(null, { status: 204 });
      }
      if (p === '/api/diary/frequent') {
        return json([
          { productId: GREEK_YOGURT.id, submissionId: null, productName: 'Greek yogurt', brand: null, usualWeightG: 150, kcal: 120, lastMealType: 'SNACK', logCount: 9, imageUrl: IMG.greekYogurt || null },
          { productId: 'prod-banana', submissionId: null, productName: 'Banana', brand: '1 medium', usualWeightG: 118, kcal: 105, lastMealType: 'SNACK', logCount: 14, imageUrl: IMG.banana || null },
          { productId: 'prod-blueberries', submissionId: null, productName: 'Blueberries', brand: null, usualWeightG: 80, kcal: 46, lastMealType: 'BREAKFAST', logCount: 8, imageUrl: IMG.blueberries || null },
          { productId: 'prod-granola', submissionId: null, productName: 'Granola', brand: null, usualWeightG: 40, kcal: 184, lastMealType: 'BREAKFAST', logCount: 6, imageUrl: IMG.granola || null },
          { productId: 'prod-rolled-oats', submissionId: null, productName: 'Rolled oats', brand: null, usualWeightG: 50, kcal: 190, lastMealType: 'BREAKFAST', logCount: 7, imageUrl: IMG.rolledOats || null },
          { productId: 'p-latte', submissionId: null, productName: 'Latte', brand: '1 cup · 250 ml', usualWeightG: 250, kcal: 130, lastMealType: 'BREAKFAST', logCount: 11, imageUrl: IMG.latte || null },
          { productId: 'prod-avocado', submissionId: null, productName: 'Avocado', brand: '½ avocado', usualWeightG: 75, kcal: 120, lastMealType: 'LUNCH', logCount: 5, imageUrl: IMG.avocado || null },
        ]);
      }
      if (p === '/api/diary/water') {
        return json([{ id: 'wat-1', amountMl: 1200, loggedAt: '2026-12-22T08:00:00Z', localDate: DATE }]);
      }
      if (p === '/api/diary/sleep') {
        return json([]);
      }
      if (p === '/api/diary/mood') {
        return json([{ id: 'm1', score: 4, label: 'Good', note: null, loggedAt: '2026-12-22T08:10:00Z', localDate: DATE }]);
      }
      if (p === '/api/diary/activity') {
        return json([{ id: 'a1', activityType: 'WALK', activeMinutes: 34, caloriesBurned: 210, loggedAt: '2026-12-22T08:00:00Z', localDate: DATE }]);
      }
      if (p === '/api/diary/wellness/summary') {
        return json({
          date: u.searchParams.get('date') || DATE,
          targets: { steps: F.activity.stepGoal, activeMinutes: 45, activeKcal: F.activity.activeGoalKcal, sleepMin: F.sleep.targetMin },
          sleep: { durationMinutes: F.sleep.asleepMin, source: 'HEALTH_CONNECT' },
          activity: { activeMinutes: 34, source: 'DIARY' },
          mood: { score: 4, label: 'Good' },
        });
      }

      // Health & v5 Health
      if (p === '/api/health/sync/status') {
        return json([
          { recordType: 'STEPS', lastBatchAt: '2026-12-22T08:39:00Z', latestEndTime: '2026-12-22T08:38:00Z', recordCount: 42 },
          { recordType: 'HEART_RATE', lastBatchAt: '2026-12-22T08:39:00Z', latestEndTime: '2026-12-22T08:38:00Z', recordCount: 160 },
          { recordType: 'HRV_RMSSD', lastBatchAt: '2026-12-22T08:39:00Z', latestEndTime: '2026-12-22T08:30:00Z', recordCount: 48 },
          { recordType: 'MOVEMENT', lastBatchAt: '2026-12-22T08:39:00Z', latestEndTime: '2026-12-22T06:04:00Z', recordCount: 60 },
        ]);
      }
      if (p === '/api/health/daily') {
        const metricsParam = u.searchParams.get('metrics') || '';
        const stepsArr = [7420, 8110, 6890, 9450, 7820, 8640, F.activity.steps];
        return json({
          from: u.searchParams.get('from') || DATE,
          to: u.searchParams.get('to') || DATE,
          days: WEEK_DATES.map((d, i) => ({
            date: d,
            metrics: {
              STEPS: metricsParam.includes('STEPS') ? { sum: stepsArr[i], min: 0, max: 0, avg: 0, count: 1 } : null,
              ACTIVE_CALORIES: metricsParam.includes('ACTIVE_CALORIES') ? { sum: F.activity.activeKcal, min: 0, max: 0, avg: 0, count: 1 } : null,
              TOTAL_CALORIES: metricsParam.includes('ACTIVE_CALORIES') ? { sum: F.activity.totalBurnedKcal, min: 0, max: 0, avg: 0, count: 1 } : null,
            },
          })),
        });
      }
      if (p === '/api/health/sleep/nights') {
        const from = u.searchParams.get('from') || '';
        if (from === '2026-12-15') return json(PREV_WEEK_NIGHTS);
        return json(SLEEP_NIGHTS);
      }
      if (p.startsWith('/api/health/sleep/nights/')) {
        return json(SLEEP_DETAIL);
      }
      if (p === '/api/health/sleep') {
        return json([{
          id: 812, hcRecordId: 'hc-812', startTime: SLEEP_NIGHT.start, endTime: SLEEP_NIGHT.end,
          localDate: DATE, durationMinutes: F.sleep.asleepMin, dataOrigin: 'com.example.ring', title: null,
          deepMinutes: F.sleep.byStageMin.Deep, remMinutes: F.sleep.byStageMin.REM,
          lightMinutes: F.sleep.byStageMin.Light, awakeMinutes: F.sleep.byStageMin.Awake,
        }]);
      }
      if (p === '/api/health/vitals/overview') {
        return json(VITALS_OVERVIEW);
      }
      if (p === '/api/health/vitals/latest') {
        return json([
          { recordType: 'HEART_RATE', time: '2026-12-22T08:38:00Z', value: 72, value2: null, subtype: null, location: null, dataOrigin: 'com.example.ring' },
          { recordType: 'RESTING_HEART_RATE', time: '2026-12-22T06:00:00Z', value: 58, value2: null, subtype: null, location: null, dataOrigin: 'com.example.ring' },
          { recordType: 'HRV_RMSSD', time: '2026-12-22T08:30:00Z', value: 58, value2: null, subtype: null, location: null, dataOrigin: 'com.example.ring' },
          { recordType: 'OXYGEN_SATURATION', time: '2026-12-22T08:34:00Z', value: 98, value2: null, subtype: null, location: null, dataOrigin: 'com.example.ring' },
          { recordType: 'RESPIRATORY_RATE', time: '2026-12-22T08:32:00Z', value: 14.8, value2: null, subtype: null, location: null, dataOrigin: 'com.example.ring' },
          { recordType: 'BODY_TEMPERATURE', time: '2026-12-22T08:20:00Z', value: 36.6, value2: null, subtype: null, location: null, dataOrigin: 'com.example.ring' },
        ]);
      }
      if (p === '/api/health/vitals') {
        const typeParam = u.searchParams.get('type') || 'RESTING_HEART_RATE';
        const fromParam = u.searchParams.get('from') || '';
        const toParam = u.searchParams.get('to') || '';
        // Single-day intraday trace for s46 (07:04 - 09:38 CET = 06:04 - 08:38 UTC)
        if (fromParam === toParam && fromParam === DATE) {
          const idByType = {
            HEART_RATE: 'heartRate',
            OXYGEN_SATURATION: 'spo2',
            HRV_RMSSD: 'hrv',
            RESPIRATORY_RATE: 'respiratoryRate',
            BODY_TEMPERATURE: 'temperature',
          };
          const vDef = F.vitals.find((v) => VITAL_ID_MAP[v.id] === typeParam || v.id === idByType[typeParam]) || F.vitals[0];
          const sMs = Date.parse('2026-12-22T06:04:00Z');
          const eMs = Date.parse('2026-12-22T08:38:00Z');
          const step = (eMs - sMs) / Math.max(1, vDef.latestPlot.length - 1);
          return json(vDef.latestPlot.map((val, i) => {
            const t = new REAL_DATE(sMs + i * step).toISOString();
            return { id: i + 1, hcRecordId: 'iv-' + i, recordType: typeParam, startTime: t, endTime: t, localDate: DATE, value: val, value2: null, subtype: null, location: null, dataOrigin: 'com.example.ring' };
          }));
        }
        const vals = [59, 60, 58, 57, 58, 59, 58];
        return json(WEEK_DATES.map((d, i) => ({
          id: i + 1, hcRecordId: 'v-' + i, recordType: typeParam,
          startTime: d + 'T06:00:00Z', endTime: d + 'T06:00:00Z', localDate: d,
          value: vals[i], value2: null, subtype: null, location: null, dataOrigin: 'com.example.ring',
        })));
      }
      if (p === '/api/health/stress') {
        return json(STRESS_RESPONSE);
      }
      if (p === '/api/health/activity/window') {
        return json({
          from: u.searchParams.get('from') || '2026-12-22T07:00:00Z',
          to: u.searchParams.get('to') || '2026-12-22T07:44:12Z',
          heartRate: { avg: 132, min: 98, max: 156, count: 44 },
          activeKcal: 286,
          exerciseSessions: [],
        });
      }

      // Training
      if (p === '/api/training/exercises') {
        if (CFG.s6PreviewOrder) {
          const order = [
            'bench-press',
            'incline-dumbbell-press',
            'shoulder-press',
            'lateral-raise',
            'triceps-pushdown',
            'push-up',
            'dumbbell-row',
          ];
          return json(order.map((id) => EXERCISES.find((e) => e.id === id)).filter(Boolean));
        }
        return json(EXERCISES);
      }
      if (p.startsWith('/api/training/exercises/') && p.endsWith('/history')) {
        const eid = decodeURIComponent(p.split('/')[4]);
        return json({
          exerciseId: eid,
          best: { kg: 60, reps: 8, date: DATE, sessionId: 'sess-push-1' },
          changeKg: 10,
          sessions: [
            { sessionId: 'sess-push-1', date: '2026-12-22', topSet: { kg: 60, reps: 8 }, completedSets: 3, volumeKg: 1440, best: true },
            { sessionId: 'sess-prev-1', date: '2026-12-15', topSet: { kg: 57.5, reps: 8 }, completedSets: 3, volumeKg: 1380, best: false },
            { sessionId: 'sess-prev-2', date: '2026-12-08', topSet: { kg: 55, reps: 8 }, completedSets: 3, volumeKg: 1320, best: false },
            { sessionId: 'sess-prev-3', date: '2026-12-01', topSet: { kg: 52.5, reps: 8 }, completedSets: 3, volumeKg: 1260, best: false },
            { sessionId: 'sess-prev-4', date: '2026-11-24', topSet: { kg: 52.5, reps: 8 }, completedSets: 3, volumeKg: 1260, best: false },
            { sessionId: 'sess-prev-5', date: '2026-11-17', topSet: { kg: 50, reps: 8 }, completedSets: 3, volumeKg: 1200, best: false },
          ],
        });
      }
      if (p.startsWith('/api/training/exercises/')) {
        const eid = decodeURIComponent(p.split('/').pop());
        return json(EXERCISES.find((e) => e.id === eid) || EXERCISES[0]);
      }
      if (p === '/api/training/plans') {
        return json([ACTIVE_PLAN, SECONDARY_PLAN]);
      }
      if (p.startsWith('/api/training/plans/')) {
        return json(ACTIVE_PLAN);
      }
      if (p === '/api/training/sessions/active') {
        return json({ session: CFG.seedActiveSession ? ACTIVE_SESSION : null });
      }
      if (p === '/api/training/sessions' && method === 'GET') {
        return json({
          items: [
            { id: 'sess-push-1', name: 'Push day', planName: 'Strength split', planWorkoutId: 'w-push', localDate: '2026-12-22', startedAt: '2026-12-22T07:00:00Z', durationSec: 2652, completedSets: 15, volumeKg: 4512, firstExerciseId: 'bench-press' },
            { id: 'sess-legs-1', name: 'Legs', planName: 'Strength split', planWorkoutId: 'w-legs-mon', localDate: '2026-12-21', startedAt: '2026-12-21T08:00:00Z', durationSec: 3120, completedSets: 15, volumeKg: 4680, firstExerciseId: 'barbell-squat' },
            { id: 'sess-full-1', name: 'Full body', planName: 'Strength split', planWorkoutId: 'w-full', localDate: '2026-12-19', startedAt: '2026-12-19T09:00:00Z', durationSec: 3300, completedSets: 18, volumeKg: 5080, firstExerciseId: 'push-up' },
            { id: 'sess-pull-1', name: 'Pull day', planName: 'Strength split', planWorkoutId: 'w-pull', localDate: '2026-12-17', startedAt: '2026-12-17T17:30:00Z', durationSec: 2760, completedSets: 15, volumeKg: 3940, firstExerciseId: 'dumbbell-row' },
          ],
          nextBefore: null,
        });
      }
      if (p.startsWith('/api/training/sessions/')) {
        return json(FINISHED_SESSION);
      }
      if (p === '/api/training/weeks') {
        const count = Number(u.searchParams.get('count') || 1);
        const allWeeks = [
          { weekStart: '2026-11-16', weekEnd: '2026-11-22', completedWorkouts: 3, completedPlannedWorkouts: 3, plannedWorkouts: 4, durationSec: 8100, completedSets: 45, volumeKg: 10800, completedDates: ['2026-11-17','2026-11-19','2026-11-21'] },
          { weekStart: '2026-11-23', weekEnd: '2026-11-29', completedWorkouts: 4, completedPlannedWorkouts: 4, plannedWorkouts: 4, durationSec: 10200, completedSets: 56, volumeKg: 14200, completedDates: ['2026-11-23','2026-11-24','2026-11-26','2026-11-28'] },
          { weekStart: '2026-11-30', weekEnd: '2026-12-06', completedWorkouts: 3, completedPlannedWorkouts: 3, plannedWorkouts: 4, durationSec: 9000, completedSets: 48, volumeKg: 12900, completedDates: ['2026-12-01','2026-12-03','2026-12-05'] },
          { weekStart: '2026-12-07', weekEnd: '2026-12-13', completedWorkouts: 4, completedPlannedWorkouts: 4, plannedWorkouts: 4, durationSec: 10800, completedSets: 60, volumeKg: 16200, completedDates: ['2026-12-07','2026-12-08','2026-12-10','2026-12-12'] },
          { weekStart: '2026-12-14', weekEnd: '2026-12-20', completedWorkouts: 4, completedPlannedWorkouts: 4, plannedWorkouts: 4, durationSec: 11200, completedSets: 62, volumeKg: 18400, completedDates: ['2026-12-14','2026-12-15','2026-12-17','2026-12-19'] },
          { weekStart: '2026-12-21', weekEnd: '2026-12-27', completedWorkouts: 1, completedPlannedWorkouts: 1, plannedWorkouts: 4, durationSec: 3120, completedSets: 15, volumeKg: count > 1 ? 9192 : 4680, completedDates: ['2026-12-21'] },
        ];
        return json(allWeeks.slice(-count));
      }
      if (p === '/api/training/coverage') {
        return json({
          weekStart: '2026-12-21',
          planId: 'plan-1',
          plannedTotal: 60,
          completedTotal: 15,
          groups: [
            { group: 'BACK', plannedSets: 12, completedSets: 0 },
            { group: 'CHEST', plannedSets: 9, completedSets: 6 },
            { group: 'SHOULDERS', plannedSets: 9, completedSets: 6 },
            { group: 'QUADS', plannedSets: 9, completedSets: 0 },
            { group: 'BICEPS', plannedSets: 6, completedSets: 0 },
            { group: 'HAMSTRINGS', plannedSets: 6, completedSets: 0 },
            { group: 'GLUTES', plannedSets: 3, completedSets: 0 },
            { group: 'TRICEPS', plannedSets: 3, completedSets: 3 },
            { group: 'CORE', plannedSets: 3, completedSets: 0 },
          ],
        });
      }

      return json({}, 200);
    };
  })();`
}

/**
 * All 34 in-scope v5 screens (1 Today, 6 Nutrition/Diary, 12 Training, 15 Health/Sleep).
 * Filenames match front-end mockup/.../reference/{day,dark}/ 1-to-1 where present.
 */
const SCREENS = [
  // Today (1)
  { id: 's10', domain: 'Today', title: 'Today', file: 's10-today.png', route: '/today', interaction: 'None' },

  // Nutrition / Diary (6)
  { id: 's11', domain: 'Nutrition', title: 'Nutrition', file: 's11-nutrition.png', route: '/diary?date=2026-12-22', interaction: 'None' },
  { id: 's13', domain: 'Nutrition', title: 'Add food', file: 's13-add-food.png', route: '/lookup?meal=SNACK', interaction: 'Default barcode/add-food mode' },
  { id: 's58', domain: 'Nutrition', title: 'Food search', file: 's58-food-search.png', route: '/lookup?mode=search&meal=SNACK', interaction: 'Search "Yogurt" and submit', action: 'foodSearch' },
  { id: 's14', domain: 'Nutrition', title: 'Food details', file: 's14-food-details.png', route: '/products/prod-greek-yogurt?meal=SNACK', interaction: 'Set serving 150 g', action: 'foodDetails150' },
  { id: 's32', domain: 'Nutrition', title: 'Snack added', file: 's32-snack-added.png', route: '/products/prod-greek-yogurt?meal=SNACK -> /diary', interaction: 'Add 150 g Greek yogurt to Snacks (shows undo banner + 1354 kcal)', action: 'snackAdded' },
  { id: 's15', domain: 'Nutrition', title: 'Daily nutrients', file: 's15-daily-nutrients.png', route: '/nutrition/nutrients?date=2026-12-22', interaction: 'None' },

  // Training (12)
  { id: 's1', domain: 'Training', title: 'Training', file: 's01-training.png', route: '/training', interaction: 'Pre-start state (no active session)' },
  { id: 's2', domain: 'Training', title: 'Push day', file: 's02-push-day.png', route: '/training/plans/plan-1/workouts/w-push', interaction: 'Pre-session workout overview' },
  { id: 's3', domain: 'Training', title: 'Log bench press', file: 's03-log-bench-press.png', route: '/training/session', interaction: 'Active workout with live rest timer', seedActiveSession: true },
  { id: 's4', domain: 'Training', title: 'New plan', file: 's04-new-plan.png', route: '/training/plans/new', interaction: 'Populated Strength split draft', seedPlanDraft: true },
  { id: 's5', domain: 'Training', title: 'Edit workout', file: 's05-edit-workout.png', route: '/training/plans/plan-1/workouts/w-push/edit', interaction: 'Workout-level exercise editor' },
  { id: 's6', domain: 'Training', title: 'Add exercises', file: 's06-add-exercises.png', route: '/training/exercises?selected=bench-press,incline-dumbbell-press,shoulder-press,lateral-raise,triceps-pushdown', interaction: '5 selected exercises', s6PreviewOrder: true },
  { id: 's16', domain: 'Training', title: 'Filter by muscle', file: 's16-filter-by-muscle.png', route: '/training/exercises?filter=muscle&muscle=CHEST&selected=bench-press,incline-dumbbell-press', interaction: 'Dedicated muscle group filter view (Chest highlighted, 2 selected)' },
  { id: 's7', domain: 'Training', title: 'Bench press details', file: 's07-bench-press-details.png', route: '/training/exercises/bench-press', interaction: 'Artwork, muscle map, sets/reps/rest steppers' },
  { id: 's18', domain: 'Training', title: 'Bench press history', file: 's18-bench-press-history.png', route: '/training/exercises/bench-press/history', interaction: 'Dedicated exercise history & 6-point trend chart' },
  { id: 's8', domain: 'Training', title: 'Workout summary', file: 's08-workout-summary.png', route: '/training/summary/sess-push-1', interaction: 'None' },
  { id: 's9', domain: 'Training', title: 'Workout history', file: 's09-workout-history.png', route: '/training/history', interaction: 'None' },
  { id: 's17', domain: 'Training', title: 'Weekly muscle coverage', file: 's17-weekly-muscle-coverage.png', route: '/training/coverage?weekStart=2026-12-21', interaction: 'None' },

  // Health / Sleep (15)
  { id: 's12', domain: 'Health', title: 'Health summary', file: 's12-health-summary.png', route: '/health?date=2026-12-22', interaction: 'None' },
  { id: 's41', domain: 'Sleep', title: 'Sleep', file: 's41-sleep.png', route: '/health/sleep?date=2026-12-22', interaction: 'None' },
  { id: 's52', domain: 'Sleep', title: 'Heart rate overlay at 03:21', file: 's52-heart-rate-overlay-at-03-21.png', route: '/health/sleep?date=2026-12-22', interaction: 'Select Heart tile and click chart at 03:21 (offset 255/478 min)', action: 'hrOverlay0321' },
  { id: 's59', domain: 'Sleep', title: 'Movement during sleep', file: 's59-movement-during-sleep.png', route: '/health/sleep?date=2026-12-22', interaction: 'Toggle Movement button ON', action: 'movementOn' },
  { id: 's57', domain: 'Sleep', title: 'Sleep-stage breakdown', file: 's57-sleep-stage-breakdown.png', route: '/health/sleep/breakdown?date=2026-12-22', interaction: 'None' },
  { id: 's43', domain: 'Sleep', title: 'Sleep debt', file: 's43-sleep-debt.png', route: '/health/sleep/debt?date=2026-12-22', interaction: 'None' },
  { id: 's42', domain: 'Health', title: 'Stress while awake', file: 's42-stress-while-awake.png', route: '/health/stress?mode=awake&date=2026-12-22', interaction: 'None' },
  { id: 's44', domain: 'Sleep', title: 'Sleep stress', file: 's44-sleep-stress.png', route: '/health/stress?mode=sleep&date=2026-12-22', interaction: 'None' },
  { id: 's45', domain: 'Sleep', title: 'Overnight vitals', file: 's45-overnight-vitals.png', route: '/health/vitals/overview?mode=overnight&date=2026-12-22', interaction: 'None' },
  { id: 's46', domain: 'Health', title: 'Vitals (latest)', file: 's46-vitals.png', route: '/health/vitals/overview?mode=latest&date=2026-12-22', interaction: 'None' },
  { id: 's47', domain: 'Health', title: 'Heart rate', file: 's47-heart-rate.png', route: '/health/vitals/heart-rate?date=2026-12-22', interaction: 'None' },
  { id: 's48', domain: 'Health', title: 'Heart rate variability', file: 's48-heart-rate-variability.png', route: '/health/vitals/hrv?date=2026-12-22', interaction: 'None' },
  { id: 's49', domain: 'Health', title: 'Blood oxygen', file: 's49-blood-oxygen.png', route: '/health/vitals/spo2?date=2026-12-22', interaction: 'None' },
  { id: 's50', domain: 'Health', title: 'Respiratory rate', file: 's50-respiratory-rate.png', route: '/health/vitals/respiratory-rate?date=2026-12-22', interaction: 'None' },
  { id: 's51', domain: 'Health', title: 'Temperature', file: 's51-temperature.png', route: '/health/vitals/temperature?date=2026-12-22', interaction: 'None' },
]

async function evalInPage(cdp, sessionId, expression) {
  const res = await cdp.send(
    'Runtime.evaluate',
    { expression, awaitPromise: true, returnByValue: true },
    sessionId,
  )
  if (res.exceptionDetails) {
    throw new Error(`Page eval error: ${res.exceptionDetails.text} ${JSON.stringify(res.exceptionDetails.exception)}`)
  }
  return res.result?.value
}

async function waitForSettle(cdp, sessionId, ms = 650) {
  await evalInPage(
    cdp,
    sessionId,
    `new Promise((resolve) => {
      const done = () => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, ${ms})));
      if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(done).catch(done);
      } else {
        done();
      }
    })`,
  )
}

async function runAction(cdp, sessionId, action) {
  if (!action) return
  if (action === 'foodSearch') {
    await evalInPage(
      cdp,
      sessionId,
      `(async () => {
        const input = document.querySelector('input[type="search"], input[placeholder*="Search" i], form input[type="text"]');
        if (!input) return 'no-input';
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
        setter.call(input, 'Yogurt');
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
        const form = input.closest('form');
        if (form) form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        await new Promise((r) => setTimeout(r, 450));
        window.scrollTo(0, 0);
        return 'ok';
      })()`,
    )
  } else if (action === 'foodDetails150') {
    await evalInPage(
      cdp,
      sessionId,
      `(() => {
        const input = document.querySelector('input[type="number"], input[inputmode="decimal"], input[aria-label*="amount" i]');
        if (!input) return 'no-input';
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
        setter.call(input, '150');
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
        return 'ok';
      })()`,
    )
  } else if (action === 'snackAdded') {
    await evalInPage(
      cdp,
      sessionId,
      `(async () => {
        const input = document.querySelector('input[type="number"], input[inputmode="decimal"], input[aria-label*="amount" i]');
        if (input) {
          const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
          setter.call(input, '150');
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.dispatchEvent(new Event('change', { bubbles: true }));
        }
        const btn = Array.from(document.querySelectorAll('button')).find((b) => /add to snacks|add to diary|save|log/i.test(b.textContent || '') && b.type === 'submit')
          || Array.from(document.querySelectorAll('button')).find((b) => /add to snacks|add to diary/i.test(b.textContent || ''));
        if (btn) btn.click();
        await new Promise((r) => setTimeout(r, 600));
        return window.location.pathname;
      })()`,
    )
  } else if (action === 'scrollBenchSet') {
    await evalInPage(
      cdp,
      sessionId,
      `(() => {
        const el = Array.from(document.querySelectorAll('h2, h3, strong, a, section')).find((n) => /bench press/i.test(n.textContent || ''));
        if (el) el.scrollIntoView({ behavior: 'instant', block: 'start' });
        else window.scrollTo(0, 140);
        return 'ok';
      })()`,
    )
  } else if (action === 'filterChest') {
    await evalInPage(
      cdp,
      sessionId,
      `(() => {
        const btn = Array.from(document.querySelectorAll('button.v5-filter-chip')).find((b) => b.textContent?.trim() === 'Chest');
        if (btn) btn.click();
        return btn ? 'clicked' : 'missing';
      })()`,
    )
  } else if (action === 'scrollExerciseHistory') {
    await evalInPage(
      cdp,
      sessionId,
      `(() => {
        const el = Array.from(document.querySelectorAll('h2')).find((n) => /personal best|history/i.test(n.textContent || ''));
        if (el) el.scrollIntoView({ behavior: 'instant', block: 'start' });
        else window.scrollTo(0, 480);
        return 'ok';
      })()`,
    )
  } else if (action === 'hrOverlay0321') {
    await evalInPage(
      cdp,
      sessionId,
      `(async () => {
        // Click Heart tile to enable HR overlay.
        const heartTile = Array.from(document.querySelectorAll('button.v5-vital-tile')).find((b) => /heart/i.test(b.getAttribute('aria-label') || b.textContent || ''));
        if (heartTile) heartTile.click();
        await new Promise((r) => setTimeout(r, 300));
        // Dispatch pointerdown at 03:21 (offset 255 / 478 min) inside the SVG plot area (PLOT_W=326, PLOT_LEFT=46, PLOT_RIGHT=293).
        const svg = document.querySelector('svg.v5-sleep-svg');
        if (!svg) return 'no-svg';
        const rect = svg.getBoundingClientRect();
        const plotW = 326;
        const plotLeft = 46;
        const plotRight = 293;
        const ratio = 255 / 478;
        const viewX = plotLeft + ratio * (plotRight - plotLeft);
        const clientX = rect.left + (viewX / plotW) * rect.width;
        const clientY = rect.top + rect.height * 0.5;
        svg.dispatchEvent(new PointerEvent('pointerdown', { clientX, clientY, bubbles: true, pointerId: 1 }));
        svg.dispatchEvent(new PointerEvent('pointerup', { clientX, clientY, bubbles: true, pointerId: 1 }));
        await new Promise((r) => setTimeout(r, 250));
        window.scrollTo(0, 0);
        return 'ok';
      })()`,
    )
  } else if (action === 'movementOn') {
    await evalInPage(
      cdp,
      sessionId,
      `(async () => {
        const btn = document.querySelector('button.v5-movement-toggle');
        if (btn && !btn.disabled) btn.click();
        await new Promise((r) => setTimeout(r, 250));
        window.scrollTo(0, 0);
        return btn ? (btn.disabled ? 'disabled' : 'clicked') : 'missing';
      })()`,
    )
  }
}

function writeIndex(themes, results) {
  let existingCount = 0
  for (const s of SCREENS) {
    if (fs.existsSync(path.join(OUT_DIR, `day/${s.file}`))) existingCount++
    if (fs.existsSync(path.join(OUT_DIR, `dark/${s.file}`))) existingCount++
  }
  const lines = [
    '# NutriTrack v5 UI Screenshot Evidence',
    '',
    `- Viewport: \`${VIEWPORT_WIDTH}×${VIEWPORT_HEIGHT}\` px (DPR 1, mobile emulation, timezone \`${TIMEZONE}\`, mock clock \`${FAKE_NOW_ISO}\`).`,
    `- Data: synthetic fixtures loaded from \`spec/fixtures.json\` via browser \`window.fetch\` interception inside [capture-v5.mjs](capture-v5.mjs). Zero mock data shipped inside \`frontend/dist\`.`,
    `- Reproduce: \`node docs/evidence/v5-ui/capture-v5.mjs\` (uses existing \`APP_URL\` if set, otherwise starts Vite dev server automatically).`,
    `- Themes captured: ${themes.join(', ')}.`,
    `- Total screens in index: ${SCREENS.length} (${existingCount} PNGs on disk).`,
    '',
    '## Screen index (state → route → screenshots)',
    '',
    '| State | Domain | Title | Route | Interaction / Notes | Day (400×872) | Dark (400×872) |',
    '|---|---|---|---|---|---|---|',
  ]
  for (const s of SCREENS) {
    const dayRel = `day/${s.file}`
    const darkRel = `dark/${s.file}`
    const dayCell = fs.existsSync(path.join(OUT_DIR, dayRel)) ? `[${s.file}](${dayRel})` : '—'
    const darkCell = fs.existsSync(path.join(OUT_DIR, darkRel)) ? `[${s.file}](${darkRel})` : '—'
    lines.push(`| \`${s.id}\` | ${s.domain} | ${s.title} | \`${s.route}\` | ${s.interaction} | ${dayCell} | ${darkCell} |`)
  }
  lines.push('')
  lines.push('## Notes')
  lines.push('')
  lines.push('- Every one of the 34 in-scope v5 screens now has a dedicated route or state (including `s2` pre-session overview vs `s3` active logger, `s5` workout editor, `s16` muscle group filter view, and `s18` exercise history).')
  lines.push('- `s59` ("Movement during sleep") has no standalone PNG in `reference/day/` or `reference/dark/`, only in `spec/screens.json` and `walkthrough.pdf` (dark p. 17 / day p. 104).')
  lines.push('- Food cutouts for `s11`, `s13`, `s14`, `s32`, and `s58` are served strictly inside `capture-v5.mjs` as data URLs; zero mockup food PNGs are bundled in `frontend/dist`.')
  lines.push('- Production screens keep real API wiring and honest empty states.')
  lines.push('')
  fs.writeFileSync(path.join(OUT_DIR, 'README.md'), lines.join('\n'), 'utf8')
}

async function main() {
  const onlySet = process.env.ONLY
    ? new Set(process.env.ONLY.split(',').map((s) => s.trim()).filter(Boolean))
    : null
  const themes = (process.env.THEMES || 'day,dark').split(',').map((s) => s.trim()).filter(Boolean)
  const screens = onlySet ? SCREENS.filter((s) => onlySet.has(s.id)) : SCREENS

  const fixtures = JSON.parse(fs.readFileSync(FIXTURES_PATH, 'utf8'))
  const foodImages = loadFoodDataUrls()
  const chromePath = findChrome()

  let vite = null
  let appUrl = process.env.APP_URL
  if (!appUrl) {
    appUrl = `http://127.0.0.1:${APP_PORT}`
    console.log(`Starting Vite dev server at ${appUrl} ...`)
    vite = startViteServer(APP_PORT)
    await waitForHttp(appUrl, 30000)
  } else {
    console.log(`Using existing APP_URL=${appUrl}`)
  }

  console.log(`Launching Chrome (${chromePath}) ...`)
  const chrome = await launchChrome(chromePath)
  const cdp = new CdpClient(chrome.browserWsUrl)
  const results = []
  let activeLogCtx = ''
  cdp.on('Runtime.exceptionThrown', (params) => {
    if (params?.exceptionDetails) {
      console.error(`  [page-err ${activeLogCtx}]`, params.exceptionDetails.text, params.exceptionDetails.exception?.description || '')
    }
  })

  try {
    for (const theme of themes) {
      const themeDir = path.join(OUT_DIR, theme)
      fs.mkdirSync(themeDir, { recursive: true })
      console.log(`\n=== Capturing ${screens.length} screens [${theme}] ===`)

      for (const s of screens) {
        const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' })
        const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true })
        try {
          activeLogCtx = `${theme}/${s.id}`
          await cdp.send('Page.enable', {}, sessionId)
          await cdp.send('Runtime.enable', {}, sessionId)
          await cdp.send('Emulation.setDeviceMetricsOverride', {
            width: VIEWPORT_WIDTH,
            height: VIEWPORT_HEIGHT,
            deviceScaleFactor: 1,
            mobile: true,
          }, sessionId)
          await cdp.send('Emulation.setTimezoneOverride', { timezoneId: TIMEZONE }, sessionId)
          await cdp.send('Emulation.setEmulatedMedia', {
            features: [{ name: 'prefers-color-scheme', value: theme === 'dark' ? 'dark' : 'light' }],
          }, sessionId)

          const navRoute = s.route.includes(' -> ') ? s.route.split(' -> ')[0] : s.route
          const initScript = buildMockInitScript(theme, fixtures, {
            addedYogurt: false,
            foodImages,
            seedActiveSession: Boolean(s.seedActiveSession),
            seedPlanDraft: Boolean(s.seedPlanDraft),
            s6PreviewOrder: Boolean(s.s6PreviewOrder),
          })
          await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: initScript }, sessionId)

          const loaded = new Promise((resolve) => {
            const onMsg = (event) => {
              const msg = JSON.parse(String(event.data))
              if (msg.sessionId === sessionId && msg.method === 'Page.loadEventFired') {
                cdp.ws.removeEventListener('message', onMsg)
                resolve()
              }
            }
            cdp.ws.addEventListener('message', onMsg)
          })

          await cdp.send('Page.navigate', { url: `${appUrl}${navRoute}` }, sessionId)
          await Promise.race([loaded, new Promise((r) => setTimeout(r, 8000))])
          await waitForSettle(cdp, sessionId, 600)

          if (s.action) {
            await runAction(cdp, sessionId, s.action)
            await waitForSettle(cdp, sessionId, 450)
          }

          const finalPath = await evalInPage(cdp, sessionId, 'window.location.pathname')
          if (finalPath === '/' && !s.route.startsWith('/?')) {
            console.warn(`  [warn] ${theme}/${s.file} redirected to '/'!`)
          }
          const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId)
          const buf = Buffer.from(data, 'base64')
          const { width, height } = readPngSize(buf)
          if (width !== VIEWPORT_WIDTH || height !== VIEWPORT_HEIGHT) {
            throw new Error(`Unexpected PNG size for ${theme}/${s.file}: ${width}x${height} (expected ${VIEWPORT_WIDTH}x${VIEWPORT_HEIGHT})`)
          }
          const outPath = path.join(themeDir, s.file)
          fs.writeFileSync(outPath, buf)
          results.push({ theme, id: s.id, file: s.file, width, height, bytes: buf.length })
          console.log(`  [ok] ${theme}/${s.file} (${width}x${height}, ${Math.round(buf.length / 1024)} KB)`)
        } finally {
          await cdp.send('Target.closeTarget', { targetId }).catch(() => {})
        }
      }
    }

    writeIndex(themes, results)
    console.log(`\nDone! Captured ${results.length} screenshots under ${OUT_DIR}`)
  } finally {
    cdp.close()
    await chrome.stop()
    if (vite) await vite.stop()
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
