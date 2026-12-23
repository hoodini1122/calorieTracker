import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter, MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as client from '../../api/client'
import * as hc from '../../platform/healthConnect'
import { SleepInspectionProvider, useSleepInspection } from '../../health/sleepInspectionContext'
import { THEME_STORAGE_KEY, ThemeProvider, ThemeToggleButton } from '../../theme/theme'
import HealthPage from '../HealthPage'
import SleepBreakdownPage from './SleepBreakdownPage'
import SleepDebtPage from './SleepDebtPage'
import SleepV5Page from './SleepV5Page'
import StressPage from './StressPage'
import VitalsOverviewPage from './VitalsOverviewPage'

vi.mock('../../platform/healthConnect', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../platform/healthConnect')>()
  return { ...actual, getStatus: vi.fn(), getPermissions: vi.fn() }
})

const FIXTURE_DATE = '2026-12-22'
const START_MS = Date.parse('2026-12-21T22:06:00Z') // 23:06 +01:00
const OFFSET = 3600
const isoAtMin = (min: number) => new Date(START_MS + min * 60_000).toISOString()

// Exact fixture segments from spec/fixtures.json
const SEGMENTS: client.V5SleepStageInterval[] = [
  ['AWAKE', 0, 6], ['LIGHT', 6, 24], ['DEEP', 24, 59], ['LIGHT', 59, 83], ['REM', 83, 98],
  ['LIGHT', 98, 122], ['DEEP', 122, 155], ['LIGHT', 155, 190], ['AWAKE', 190, 193], ['LIGHT', 193, 218],
  ['REM', 218, 237], ['LIGHT', 237, 268], ['DEEP', 268, 283], ['LIGHT', 283, 313], ['REM', 313, 344],
  ['AWAKE', 344, 346], ['LIGHT', 346, 378], ['DEEP', 378, 386], ['LIGHT', 386, 413], ['REM', 413, 453],
  ['LIGHT', 453, 473], ['AWAKE', 473, 478],
].map(([stage, a, b]) => ({
  stage: stage as client.V5SleepStageCode,
  start: isoAtMin(a as number),
  end: isoAtMin(b as number),
}))

// Exact 5 probe points × 5 metrics = 25 probe combos from spec/fixtures.json sleep.probes
const PROBES = [
  { offsetMin: 32, localTime: '23:38', stage: 'Deep', HEART_RATE: 56, OXYGEN_SATURATION: 97, HRV_RMSSD: 64, RESPIRATORY_RATE: 14.3, BODY_TEMPERATURE: 36.4 },
  { offsetMin: 127, localTime: '01:13', stage: 'Deep', HEART_RATE: 54, OXYGEN_SATURATION: 97, HRV_RMSSD: 63, RESPIRATORY_RATE: 13.1, BODY_TEMPERATURE: 36.2 },
  { offsetMin: 255, localTime: '03:21', stage: 'Light', HEART_RATE: 56, OXYGEN_SATURATION: 95, HRV_RMSSD: 58, RESPIRATORY_RATE: 13.4, BODY_TEMPERATURE: 36.2 },
  { offsetMin: 319, localTime: '04:25', stage: 'REM', HEART_RATE: 54, OXYGEN_SATURATION: 98, HRV_RMSSD: 65, RESPIRATORY_RATE: 13.7, BODY_TEMPERATURE: 36.4 },
  { offsetMin: 414, localTime: '06:00', stage: 'REM', HEART_RATE: 54, OXYGEN_SATURATION: 98, HRV_RMSSD: 66, RESPIRATORY_RATE: 13.4, BODY_TEMPERATURE: 36.4 },
] as const

const FIXTURE_NIGHT: client.V5SleepNight = {
  sessionIds: [812],
  start: isoAtMin(0),
  end: isoAtMin(478),
  startOffsetSec: OFFSET,
  endOffsetSec: OFFSET,
  dataOrigin: 'com.example.ring',
  inBedSec: 478 * 60,
  asleepSec: 462 * 60,
  asleepBasis: 'STAGES',
  stageSec: { AWAKE: 16 * 60, REM: 105 * 60, LIGHT: 266 * 60, DEEP: 91 * 60, ASLEEP_UNSPECIFIED: 0, UNKNOWN: 0 },
}

const FIXTURE_DETAIL: client.V5SleepNightDetail = {
  wakeDate: FIXTURE_DATE,
  night: FIXTURE_NIGHT,
  stages: SEGMENTS,
  vitals: [
    { metric: 'HEART_RATE', unit: 'bpm', avg: 54, min: 51, max: 58, count: 5, samples: PROBES.map((p) => ({ t: isoAtMin(p.offsetMin), v: p.HEART_RATE })) },
    { metric: 'OXYGEN_SATURATION', unit: '%', avg: 97, min: 95, max: 98, count: 5, samples: PROBES.map((p) => ({ t: isoAtMin(p.offsetMin), v: p.OXYGEN_SATURATION })) },
    { metric: 'HRV_RMSSD', unit: 'ms', avg: 64, min: 58, max: 66, count: 5, samples: PROBES.map((p) => ({ t: isoAtMin(p.offsetMin), v: p.HRV_RMSSD })) },
    { metric: 'RESPIRATORY_RATE', unit: 'breaths/min', avg: 13.6, min: 13.1, max: 14.3, count: 5, samples: PROBES.map((p) => ({ t: isoAtMin(p.offsetMin), v: p.RESPIRATORY_RATE })) },
    { metric: 'BODY_TEMPERATURE', unit: '°C', avg: 36.3, min: 36.2, max: 36.4, count: 5, samples: PROBES.map((p) => ({ t: isoAtMin(p.offsetMin), v: p.BODY_TEMPERATURE })) },
  ],
  movement: { points: [{ start: isoAtMin(0), end: isoAtMin(8), v: 22 }, { start: isoAtMin(190), end: isoAtMin(198), v: 96 }] },
}

const WEEK_DATES = ['2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22']
const WEEK_ASLEEP = [451, 470, 493, 458, 444, 491, 462]
const FIXTURE_NIGHTS: client.V5SleepNightDay[] = WEEK_DATES.map((d, i) => ({
  wakeDate: d,
  night: { ...FIXTURE_NIGHT, asleepSec: WEEK_ASLEEP[i] * 60, inBedSec: (WEEK_ASLEEP[i] + 16) * 60 },
}))

const FIXTURE_OVERVIEW: client.V5VitalsOverviewResponse = {
  date: FIXTURE_DATE,
  restingHeartRate: { t: '2026-12-22T06:00:00Z', v: 58 },
  metrics: [
    { metric: 'HEART_RATE', unit: 'bpm', latest: { t: '2026-12-22T08:38:00Z', v: 72 }, days: [{ date: FIXTURE_DATE, morning: { t: '2026-12-22T08:38:00Z', v: 72 }, sleep: { avg: 54, min: 49, max: 58, count: 16 } }] },
    { metric: 'OXYGEN_SATURATION', unit: '%', latest: { t: '2026-12-22T08:38:00Z', v: 98 }, days: [{ date: FIXTURE_DATE, morning: { t: '2026-12-22T08:38:00Z', v: 98 }, sleep: { avg: 97, min: 95, max: 98, count: 16 } }] },
    { metric: 'HRV_RMSSD', unit: 'ms', latest: { t: '2026-12-22T08:38:00Z', v: 58 }, days: [{ date: FIXTURE_DATE, morning: { t: '2026-12-22T08:38:00Z', v: 58 }, sleep: { avg: 64, min: 58, max: 66, count: 16 } }] },
    { metric: 'RESPIRATORY_RATE', unit: 'breaths/min', latest: { t: '2026-12-22T08:38:00Z', v: 14.8 }, days: [{ date: FIXTURE_DATE, morning: { t: '2026-12-22T08:38:00Z', v: 14.8 }, sleep: { avg: 13.6, min: 13.1, max: 14.3, count: 16 } }] },
    { metric: 'BODY_TEMPERATURE', unit: '°C', latest: { t: '2026-12-22T08:38:00Z', v: 36.6 }, days: [{ date: FIXTURE_DATE, morning: { t: '2026-12-22T08:38:00Z', v: 36.6 }, sleep: { avg: 36.3, min: 36.2, max: 36.4, count: 16 } }] },
  ],
}

const FIXTURE_STRESS: client.V5StressResponse = {
  date: FIXTURE_DATE,
  method: 'hrv-hr-v1',
  bands: { low: [0, 33], moderate: [34, 66], high: [67, 100] },
  awake: {
    status: 'OK',
    start: '2026-12-22T06:04:00Z',
    end: '2026-12-22T08:38:00Z',
    startBasis: 'WAKE',
    latest: { t: '2026-12-22T08:38:00Z', score: 36 },
    average: 41,
    lowest: 18,
    highest: 78,
    levelSec: { low: 48 * 60, moderate: 93 * 60, high: 13 * 60 },
    unmeasuredSec: 0,
    excludedSec: 0,
    slots: [{ start: '2026-12-22T06:04:00Z', end: '2026-12-22T06:19:00Z', score: 36 }],
  },
  duringSleep: {
    status: 'OK',
    start: isoAtMin(0),
    end: isoAtMin(478),
    latest: null,
    average: 18,
    lowest: 7,
    highest: 39,
    levelSec: { low: 432 * 60, moderate: 30 * 60, high: 0 },
    unmeasuredSec: 0,
    excludedSec: 0,
    slots: [{ start: isoAtMin(0), end: isoAtMin(15), score: 18 }],
  },
}

function ProbeControl() {
  const { setInspectedAt } = useSleepInspection()
  return (
    <div aria-label="Test probes">
      {PROBES.map((p) => (
        <button key={p.offsetMin} type="button" onClick={() => setInspectedAt(isoAtMin(p.offsetMin))}>
          probe-{p.offsetMin}
        </button>
      ))}
    </div>
  )
}

function renderHealthRoutes(initialPath: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <ThemeProvider>
        <SleepInspectionProvider>
          <ProbeControl />
          <ThemeToggleButton />
          <MemoryRouter initialEntries={[initialPath]}>
            <Routes>
              <Route path="/health" element={<HealthPage />} />
              <Route path="/health/sleep" element={<SleepV5Page />} />
              <Route path="/health/sleep/breakdown" element={<SleepBreakdownPage />} />
              <Route path="/health/sleep/debt" element={<SleepDebtPage />} />
              <Route path="/health/stress" element={<StressPage />} />
              <Route path="/health/vitals/overview" element={<VitalsOverviewPage />} />
              <Route path="/health/vitals/:metric" element={<VitalsOverviewPage />} />
            </Routes>
          </MemoryRouter>
        </SleepInspectionProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  )
}

describe.each(['day', 'dark'] as const)('Health & Sleep acceptance checks (H1–H8) [%s theme]', (theme) => {
  beforeEach(() => {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme)
    vi.mocked(hc.getStatus).mockResolvedValue({ availability: 'not_native', backgroundReadSupported: false })
    vi.mocked(hc.getPermissions).mockResolvedValue({} as hc.HcPermissions)
    vi.spyOn(client, 'fetchHealthDaily').mockResolvedValue({ from: FIXTURE_DATE, to: FIXTURE_DATE, days: [{ date: FIXTURE_DATE, metrics: { STEPS: { sum: 8420, min: 0, max: 0, avg: 0, count: 1 }, ACTIVE_CALORIES: { sum: 410, min: 0, max: 0, avg: 0, count: 1 } } }] })
    vi.spyOn(client, 'fetchSleep').mockResolvedValue([{ id: 1, hcRecordId: 'x', startTime: isoAtMin(0), endTime: isoAtMin(478), localDate: FIXTURE_DATE, durationMinutes: 462, dataOrigin: 'com.example', title: null, deepMinutes: 91, remMinutes: 105, lightMinutes: 266, awakeMinutes: 16 }])
    vi.spyOn(client, 'fetchLatestVitals').mockResolvedValue([])
    vi.spyOn(client, 'fetchVitals').mockResolvedValue([])
    vi.spyOn(client, 'fetchHealthSyncStatus').mockResolvedValue([{ recordType: 'STEPS', lastBatchAt: '2026-12-22T09:39:00Z', latestEndTime: null, recordCount: 10 }])
    vi.spyOn(client, 'fetchWellnessSummary').mockResolvedValue({ date: FIXTURE_DATE, targets: { steps: 10000, activeMinutes: 45, sleepMin: 480 }, sleep: null, activity: null, mood: null })
    vi.spyOn(client, 'fetchWater').mockResolvedValue([])
    vi.spyOn(client, 'fetchMood').mockResolvedValue([])
    vi.spyOn(client, 'fetchWeightHistory').mockResolvedValue([])
    vi.spyOn(client, 'fetchMe').mockResolvedValue({ id: 'u1', email: 'a@b.c', displayName: 'Alex', avatarUrl: null, role: 'USER', sex: null, birthDate: null, heightCm: 175, activityLevel: null, objective: 'MAINTAIN' })
    vi.spyOn(client, 'fetchSleepNightDetail').mockResolvedValue(FIXTURE_DETAIL)
    vi.spyOn(client, 'fetchSleepNights').mockResolvedValue(FIXTURE_NIGHTS)
    vi.spyOn(client, 'fetchDiarySleep').mockResolvedValue([])
    vi.spyOn(client, 'fetchVitalsOverview').mockResolvedValue(FIXTURE_OVERVIEW)
    vi.spyOn(client, 'fetchStress').mockResolvedValue(FIXTURE_STRESS)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    window.localStorage.removeItem(THEME_STORAGE_KEY)
    document.documentElement.removeAttribute('data-theme')
  })

  it('H1: Health summary renders sync freshness, stress, sleep, all 5 latest vitals, and activity keeping total energy Not available', async () => {
    renderHealthRoutes(`/health?date=${FIXTURE_DATE}`)
    expect(document.documentElement.getAttribute('data-theme')).toBe(theme)
    expect(await screen.findByTestId('health-stress-card')).toHaveTextContent('36')
    await waitFor(() => {
      expect(screen.getByTestId('health-sleep-summary-link')).toHaveTextContent('7h 42m')
    })
    expect(await screen.findByTestId('health-latest-vitals-row')).toHaveTextContent('72')
    expect(screen.getByTestId('health-latest-vitals-row')).toHaveTextContent('98')
    expect(screen.getByTestId('health-latest-vitals-row')).toHaveTextContent('58')
    expect(screen.getByTestId('health-latest-vitals-row')).toHaveTextContent('14.8')
    expect(screen.getByTestId('health-latest-vitals-row')).toHaveTextContent('36.6')
    expect(screen.getByTestId('health-activity-triple')).toHaveTextContent('Not available')
  })

  it('H2–H6: fixture summary, Heart@03:21, HRV across theme switch, all 25 probes, deselect and movement toggle', async () => {
    renderHealthRoutes(`/health/sleep?date=${FIXTURE_DATE}`)
    expect(document.documentElement.getAttribute('data-theme')).toBe(theme)

    // H2: 7h 42m asleep, 7h 58m in bed, 96.7% eff, 96.25% progress bar, 1h 31m debt
    expect(await screen.findByTestId('sleep-asleep-duration')).toHaveTextContent('7h 42m')
    expect(screen.getByTestId('sleep-in-bed')).toHaveTextContent('7h 58m in bed')
    expect(screen.getByTestId('sleep-efficiency')).toHaveTextContent('96.7%')
    expect(screen.getByRole('progressbar', { name: 'Sleep goal progress' })).toHaveAttribute('aria-valuetext', '96.25%')
    expect(screen.getByTestId('sleep-debt-summary')).toHaveTextContent('1h 31m')

    // H3: Select Heart and inspect 03:21 -> Light + 56 bpm, HR tile still 54
    const vitalsGroup = screen.getByRole('group', { name: 'Overnight vitals' })
    fireEvent.click(within(vitalsGroup).getByRole('button', { name: /Heart: 54 bpm/i }))
    fireEvent.click(screen.getByRole('button', { name: 'probe-255' }))
    expect(await screen.findByTestId('sleep-readout')).toHaveTextContent('03:21')
    expect(screen.getByTestId('sleep-readout')).toHaveTextContent('Light')
    expect(screen.getByTestId('sleep-readout')).toHaveTextContent('56 bpm')
    expect(within(vitalsGroup).getByRole('button', { name: /Heart: 54 bpm, selected/i })).toBeInTheDocument()

    // H4: Switch to HRV and toggle to the opposite theme -> 03:21 Light 58 ms persists; tile reads 64
    const otherTheme = theme === 'dark' ? 'day' : 'dark'
    fireEvent.click(within(vitalsGroup).getByRole('button', { name: /HRV: 64 ms/i }))
    expect(screen.getByTestId('sleep-readout')).toHaveTextContent('58 ms')
    fireEvent.click(screen.getAllByTestId('theme-toggle')[0])
    expect(document.documentElement.getAttribute('data-theme')).toBe(otherTheme)
    expect(screen.getByTestId('sleep-readout')).toHaveTextContent('03:21')
    expect(screen.getByTestId('sleep-readout')).toHaveTextContent('Light')
    expect(screen.getByTestId('sleep-readout')).toHaveTextContent('58 ms')
    expect(within(vitalsGroup).getByRole('button', { name: /HRV: 64 ms, selected/i })).toBeInTheDocument()

    // H5: All 25 probe combos (5 instants × 5 metrics)
    const metricDefs: Array<{ key: client.V5VitalMetricId; match: RegExp; unit: string }> = [
      { key: 'HEART_RATE', match: /Heart:/i, unit: 'bpm' },
      { key: 'OXYGEN_SATURATION', match: /SpO₂:/i, unit: '%' },
      { key: 'HRV_RMSSD', match: /HRV:/i, unit: 'ms' },
      { key: 'RESPIRATORY_RATE', match: /Resp\.:/i, unit: 'breaths/min' },
      { key: 'BODY_TEMPERATURE', match: /Temp\.:/i, unit: '°C' },
    ]
    for (const def of metricDefs) {
      const btn = within(vitalsGroup).getByRole('button', { name: def.match })
      if (btn.getAttribute('aria-pressed') !== 'true') fireEvent.click(btn)
      for (const probe of PROBES) {
        fireEvent.click(screen.getByRole('button', { name: `probe-${probe.offsetMin}` }))
        const readout = screen.getByTestId('sleep-readout')
        expect(readout).toHaveTextContent(probe.localTime)
        expect(readout).toHaveTextContent(probe.stage)
        expect(readout).toHaveTextContent(`${probe[def.key]} ${def.unit}`)
      }
    }

    // H6: Deselect active tile clears overlay, then toggle movement on and off
    fireEvent.click(within(vitalsGroup).getByRole('button', { name: /Temp\.:/i }))
    expect(screen.queryByTestId('vital-overlay-path')).not.toBeInTheDocument()
    const moveBtn = screen.getByRole('button', { name: 'Movement' })
    fireEvent.click(moveBtn)
    expect(screen.getAllByTestId('movement-bar').length).toBeGreaterThan(0)
    fireEvent.click(moveBtn)
    expect(screen.queryByTestId('movement-bar')).not.toBeInTheDocument()
    expect(screen.getByTestId('sleep-asleep-duration')).toHaveTextContent('7h 42m')
  })

  it('H7: breakdown totals 478 min, debt subtracts 24 from 115 = 91 min, sleep stress 18 (432 low / 30 mod) vs awake latest 36', async () => {
    const b = renderHealthRoutes(`/health/sleep/breakdown?date=${FIXTURE_DATE}`)
    expect(document.documentElement.getAttribute('data-theme')).toBe(theme)
    expect(await screen.findByTestId('breakdown-total-min')).toHaveTextContent('478 min')
    b.unmount()

    const d = renderHealthRoutes(`/health/sleep/debt?date=${FIXTURE_DATE}`)
    expect(await screen.findByTestId('debt-net-value')).toHaveTextContent('1h 31m')
    expect(screen.getByText('115')).toBeInTheDocument()
    expect(screen.getByText('24')).toBeInTheDocument()
    d.unmount()

    const s = renderHealthRoutes(`/health/stress?mode=sleep&date=${FIXTURE_DATE}`)
    expect(await screen.findByTestId('stress-primary-score')).toHaveTextContent('18')
    expect(screen.getByTestId('stress-band-low')).toHaveTextContent('432 min')
    expect(screen.getByTestId('stress-band-moderate')).toHaveTextContent('30 min')
    fireEvent.click(screen.getByRole('tab', { name: 'Awake' }))
    expect(screen.getByTestId('stress-primary-score')).toHaveTextContent('36')
    s.unmount()
  })

  it('H7b: shows truthful unavailable stress state with no score/bands when status !== OK', async () => {
    vi.spyOn(client, 'fetchStress').mockResolvedValueOnce({
      date: FIXTURE_DATE,
      method: 'hrv-hr-v1',
      bands: { low: [0, 33], moderate: [34, 66], high: [67, 100] },
      awake: { status: 'NO_HRV', start: null, end: null, latest: null, average: null, lowest: null, highest: null, levelSec: null, unmeasuredSec: null, excludedSec: null, slots: [] },
      duringSleep: { status: 'NO_HRV', start: null, end: null, latest: null, average: null, lowest: null, highest: null, levelSec: null, unmeasuredSec: null, excludedSec: null, slots: [] },
    })
    renderHealthRoutes(`/health/stress?mode=awake&date=${FIXTURE_DATE}`)
    expect(document.documentElement.getAttribute('data-theme')).toBe(theme)
    expect(await screen.findByTestId('stress-unavailable')).toHaveTextContent(/no HRV readings/i)
    expect(screen.queryByTestId('stress-primary-score')).not.toBeInTheDocument()
  })

  it('H8: switches Latest vs Sleep averages preserving metric and opens matching sleep overlay', async () => {
    renderHealthRoutes(`/health/vitals/overview?metric=hrv&date=${FIXTURE_DATE}`)
    expect(document.documentElement.getAttribute('data-theme')).toBe(theme)
    expect(await screen.findByTestId('vitals-selected-value')).toHaveTextContent('58ms')
    fireEvent.click(screen.getByRole('tab', { name: 'Sleep averages' }))
    expect(screen.getByTestId('vitals-selected-value')).toHaveTextContent('64ms')
    fireEvent.click(screen.getByText('Overlay on sleep stages'))
    expect(await screen.findByTestId('sleep-asleep-duration')).toHaveTextContent('7h 42m')
    expect(screen.getByRole('button', { name: /HRV: 64 ms, selected/i })).toBeInTheDocument()
  })

  it('H8b: dedicated vital detail route renders latest, 7-day dual trend and last night trace without selector', async () => {
    renderHealthRoutes(`/health/vitals/hrv?date=${FIXTURE_DATE}`)
    expect(document.documentElement.getAttribute('data-theme')).toBe(theme)
    expect(await screen.findByTestId('vitals-selected-value')).toHaveTextContent('58')
    expect(screen.getByTestId('trend-morning-line')).toBeInTheDocument()
    expect(screen.getByTestId('trend-sleep-line')).toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'Sleep averages' })).not.toBeInTheDocument()
  })

  it('H1b (BrowserRouter): Back from Sleep restores the date chosen on Health via URL search params', async () => {
    window.history.pushState({ idx: 0 }, '', '/health')
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={qc}>
        <ThemeProvider>
          <SleepInspectionProvider>
            <BrowserRouter>
              <Routes>
                <Route path="/health" element={<HealthPage />} />
                <Route path="/health/sleep" element={<SleepV5Page />} />
              </Routes>
            </BrowserRouter>
          </SleepInspectionProvider>
        </ThemeProvider>
      </QueryClientProvider>,
    )
    expect(document.documentElement.getAttribute('data-theme')).toBe(theme)

    const days = await screen.findAllByRole('button', { pressed: false })
    const dayBtn = days.find((b) => /\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun)\b/i.test((b.getAttribute('aria-label') ?? '') + b.textContent))!
    fireEvent.click(dayBtn)
    const chosenLabel = await waitFor(() => {
      const txt = document.querySelector('.screen-header p')?.textContent ?? ''
      expect(txt).not.toMatch(/^Today/)
      return txt
    })
    const sleepLink = document.querySelector('[data-testid="health-sleep-summary-link"] a')!
    fireEvent.click(sleepLink)
    fireEvent.click(await screen.findByRole('button', { name: 'Back' }))
    await waitFor(() => {
      expect(document.querySelector('.screen-header p')?.textContent).toBe(chosenLabel)
    })
  })
})
