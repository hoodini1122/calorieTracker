import {
  clearTokens,
  getAccessToken,
  getRefreshToken,
  saveTokens,
  type TokenBundle,
} from '../auth/tokenStorage'
import { formatHttpError, resolveApiBase } from './apiBase'

const apiBase = resolveApiBase(import.meta.env.VITE_API_BASE_URL)

export type Sex = 'MALE' | 'FEMALE'
export type ActivityLevel = 'SEDENTARY' | 'LIGHT' | 'MODERATE' | 'ACTIVE' | 'VERY_ACTIVE'
export type Objective = 'LOSE' | 'MAINTAIN' | 'GAIN' | 'CUT' | 'MUSCLE_GAIN' | 'BULK'
export type GoalOrigin = 'COMPUTED' | 'USER_OVERRIDE'

export type UserProfile = {
  id: string
  email: string
  displayName: string
  avatarUrl: string | null
  role: string
  sex: Sex | null
  birthDate: string | null
  heightCm: number | null
  activityLevel: ActivityLevel | null
  objective: Objective
}

export type UpdateMeInput = {
  displayName?: string
  sex?: Sex
  birthDate?: string
  heightCm?: number
  activityLevel?: ActivityLevel
  objective?: Objective
}

export type WeightLog = {
  id: string
  weightKg: number
  measuredAt: string
}

export type Goal = {
  nutrientCode: string
  dailyTarget: number
  unit: string
  origin: GoalOrigin
  computedAt: string | null
}

export type GoalOverride = {
  nutrientCode: string
  dailyTarget: number
  unit: string
}

export type RecalculateGoalsResult = {
  needsProfile: boolean
  suggested: Goal[]
  current: Goal[]
}

export type OnboardingInput = {
  sex: Sex
  birthDate: string
  heightCm: number
  weightKg: number
  activityLevel: ActivityLevel
  objective: Objective
}

export type OnboardingResult = {
  profile: UserProfile
  weight: WeightLog
  needsProfile: boolean
  goals: Goal[]
}

export type ProductNutrient = {
  code: string
  amountPer100g: number
  unit: string
  estimated?: boolean
}

export type Product = {
  id: string
  submissionId: string | null
  barcode: string | null
  source: string
  name: string
  brand: string | null
  quantityLabel: string | null
  servingSizeG: number | null
  densityGPerMl: number | null
  imageUrl: string | null
  nutriScore: string | null
  ingredientsText: string | null
  allergenTags: string[]
  offLastSyncedAt: string | null
  nevoCode?: string | null
  foodGroup?: string | null
  nutrients: ProductNutrient[]
}

export type ProductSearchResult = {
  query: string
  page: number
  pageSize: number
  items: Product[]
}

export type NevoFood = {
  matched: boolean
  nevoCode: string
  foodName: string
  foodGroup: string | null
  nevoVersion: string | null
  confidence: string
  score: number
  reasons: string[]
  nutrients: ProductNutrient[]
}

export type SubmissionStatus = 'PENDING' | 'APPROVED' | 'REJECTED'

export type FeedbackStatus = 'PENDING' | 'ACCEPTED' | 'COMPLETED'

export type UserFeedback = {
  id: string
  message: string
  status: FeedbackStatus
  appVersion: string | null
  createdAt: string
  updatedAt: string
}

export type ProductSubmission = {
  id: string
  submitterUserId: string
  status: SubmissionStatus
  barcode: string | null
  name: string
  brand: string | null
  servingSizeG: number | null
  nutrients: ProductNutrient[]
  submittedAt: string
  reviewedBy: string | null
  reviewedAt: string | null
  reviewNote: string | null
  publishedProductId: string | null
  duplicateWarnings: string[]
}

export type Nutrient = {
  code: string
  displayName: string
  category: string
  defaultUnit: string
  description: string | null
  bodyEffects: string | null
  deficiencyEffects: string | null
  excessEffects: string | null
  commonSources: string | null
  contentSource: string | null
}

export type MealType = 'BREAKFAST' | 'LUNCH' | 'DINNER' | 'SNACK'

export type DiaryNutrient = {
  code: string
  amount: number
  amountPer100g: number
  unit: string
}

export type DiaryEntry = {
  id: string
  productId: string | null
  submissionId: string | null
  productName: string
  brand: string | null
  weightG: number
  mealType: MealType
  consumedAt: string
  createdAt: string
  imageUrl?: string | null
  nutrients: DiaryNutrient[]
}

export type WaterLog = {
  id: string
  amountMl: number
  loggedAt: string
}

export type NutrientTotal = {
  code: string
  amount: number
  unit: string
  target: number | null
}

export type DaySummary = {
  date: string
  totals: NutrientTotal[]
  water: {
    amountMl: number
    targetMl: number | null
  }
}

export type WellnessSource = 'MANUAL' | 'HEALTH_CONNECT'

export type SleepLog = {
  id: string
  startedAt: string
  endedAt: string
  durationMin: number
  qualityScore: number | null
  source?: WellnessSource
  sourceId?: string | null
  date: string
  createdAt: string
}

export type ActivityLog = {
  id: string
  steps: number
  activeMinutes: number | null
  source?: WellnessSource
  sourceId?: string | null
  date: string
  loggedAt: string
  createdAt: string
}

export type MoodLog = {
  id: string
  score: number
  label: string | null
  date: string
  loggedAt: string
  createdAt: string
}

export type WellnessTargets = {
  steps: number
  activeMinutes: number
  sleepMin: number
}

export type WellnessSummary = {
  date: string
  targets: WellnessTargets
  sleep: {
    sleepId: string
    durationMin: number
    qualityScore: number | null
    qualityLabel: string | null
    bedtime: string
    wakeTime: string
  } | null
  sleepDebtMin?: number | null
  scheduleScore?: number | null
  activity: {
    activityId: string
    steps: number
    activeMinutes: number | null
  } | null
  mood: {
    moodId: string
    score: number
    label: string | null
  } | null
}

export type UpdateMessage = {
  id: string
  title: string
  body: string
  imageUrl: string | null
  actionLabel: string | null
  actionUrl: string | null
  pushedAt: string
}


async function parseJson<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const text = await response.text()
    throw new Error(formatHttpError(response.status, text))
  }
  return response.json() as Promise<T>
}

async function parseNoContent(response: Response): Promise<void> {
  if (!response.ok) {
    const text = await response.text()
    throw new Error(formatHttpError(response.status, text))
  }
}

function authHeaders(): Record<string, string> {
  const token = getAccessToken()
  if (!token) {
    throw new Error('Not authenticated')
  }
  return { Authorization: `Bearer ${token}` }
}

let refreshInFlight: Promise<boolean> | null = null

async function refreshAccessToken(): Promise<boolean> {
  const refreshToken = getRefreshToken()
  if (!refreshToken) {
    return false
  }
  const response = await fetch(`${apiBase}/api/auth/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken }),
  })
  if (!response.ok) {
    await clearTokens()
    return false
  }
  const tokens = (await response.json()) as TokenBundle
  await saveTokens(tokens)
  return true
}

/** Single-flight refresh so parallel 401s only hit /api/auth/refresh once. */
function refreshAccessTokenShared(): Promise<boolean> {
  if (!refreshInFlight) {
    refreshInFlight = refreshAccessToken().finally(() => {
      refreshInFlight = null
    })
  }
  return refreshInFlight
}

export async function authenticatedFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const withAuth = {
    ...init,
    headers: { ...authHeaders(), ...(init.headers as Record<string, string> | undefined) },
  }
  const response = await fetch(input, withAuth)
  if (response.status !== 401) {
    return response
  }
  const refreshed = await refreshAccessTokenShared()
  if (!refreshed) {
    return response
  }
  return fetch(input, {
    ...init,
    headers: { ...authHeaders(), ...(init.headers as Record<string, string> | undefined) },
  })
}

/** Sign-in refused because the account is being deleted. No tokens were issued. */
export const ACCOUNT_DELETION_PENDING_MESSAGE =
  'This account is being deleted. You can sign up again once that has finished.'

export class AccountDeletionPendingError extends Error {
  constructor() {
    super(ACCOUNT_DELETION_PENDING_MESSAGE)
    this.name = 'AccountDeletionPendingError'
  }
}

export async function exchangeGoogleCode(input: {
  code: string
  codeVerifier?: string
  /** Required for web PKCE; omit for native Google server-auth-code exchange. */
  redirectUri?: string
}): Promise<TokenBundle> {
  const response = await fetch(`${apiBase}/api/auth/google/callback`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  if (response.status === 409) {
    // Only the code is read: the body carries nothing else about the account.
    const text = await response.text()
    if (text.includes('ACCOUNT_DELETION_PENDING')) throw new AccountDeletionPendingError()
    throw new Error(formatHttpError(response.status, text))
  }
  return parseJson<TokenBundle>(response)
}

/**
 * Requests deletion of the signed-in account. 202 means it is recorded and the account is locked; the request is
 * idempotent, so a retry after a network error is safe. Any other outcome throws and nothing has been deleted.
 */
export async function requestAccountDeletion(): Promise<void> {
  const response = await authenticatedFetch(`${apiBase}/api/users/me`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ confirm: 'DELETE' }),
  })
  if (response.status !== 202) {
    const text = await response.text()
    // A 4xx is a definitive refusal: the server did not accept the request. Anything else (5xx, network) is unknown.
    if (response.status >= 400 && response.status < 500) throw new AccountDeletionRefused(response.status)
    throw new Error(formatHttpError(response.status, text))
  }
  await response.text()
}

/** The server refused the deletion with a 4xx. Nothing was deleted, and the device may clear its intent marker. */
export class AccountDeletionRefused extends Error {
  readonly status: number
  constructor(status: number) {
    super(`deletion refused (${status})`)
    this.name = 'AccountDeletionRefused'
    this.status = status
  }
}

export async function fetchMe(): Promise<UserProfile> {
  const response = await authenticatedFetch(`${apiBase}/api/users/me`)
  return parseJson<UserProfile>(response)
}

export async function updateMe(input: UpdateMeInput): Promise<UserProfile> {
  const response = await authenticatedFetch(`${apiBase}/api/users/me`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  return parseJson<UserProfile>(response)
}

export async function logWeight(input: { weightKg: number; measuredAt?: string }): Promise<WeightLog> {
  const response = await authenticatedFetch(`${apiBase}/api/users/me/weight`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  return parseJson<WeightLog>(response)
}

export async function fetchWeightHistory(input: { from?: string; to?: string } = {}): Promise<WeightLog[]> {
  const params = new URLSearchParams()
  if (input.from) {
    params.set('from', toInstantQueryParam(input.from, 'start'))
  }
  if (input.to) {
    params.set('to', toInstantQueryParam(input.to, 'end'))
  }
  const query = params.toString()
  const response = await authenticatedFetch(
    `${apiBase}/api/users/me/weight${query ? `?${query}` : ''}`,
  )
  return parseJson<WeightLog[]>(response)
}

export async function deleteWeight(id: string): Promise<void> {
  const response = await authenticatedFetch(
    `${apiBase}/api/users/me/weight/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  )
  return parseNoContent(response)
}

/** Weight range API expects Instant; Analytics uses LocalDate (YYYY-MM-DD). */
export function toInstantQueryParam(value: string, bound: 'start' | 'end'): string {
  if (value.includes('T')) {
    return value
  }
  return bound === 'end' ? `${value}T23:59:59.999Z` : `${value}T00:00:00Z`
}

export async function fetchGoals(): Promise<Goal[]> {
  const response = await authenticatedFetch(`${apiBase}/api/users/me/goals`)
  return parseJson<Goal[]>(response)
}

export async function overrideGoals(input: { goals: GoalOverride[] }): Promise<Goal[]> {
  const response = await authenticatedFetch(`${apiBase}/api/users/me/goals`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  return parseJson<Goal[]>(response)
}

export async function recalculateGoals(apply: boolean): Promise<RecalculateGoalsResult> {
  const params = new URLSearchParams({ apply: String(apply) })
  const response = await authenticatedFetch(
    `${apiBase}/api/users/me/goals/recalculate?${params}`,
    { method: 'POST' },
  )
  return parseJson<RecalculateGoalsResult>(response)
}

export async function completeOnboarding(input: OnboardingInput): Promise<OnboardingResult> {
  const response = await authenticatedFetch(`${apiBase}/api/users/me/onboarding`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  return parseJson<OnboardingResult>(response)
}

export async function fetchMyFeedback(): Promise<UserFeedback[]> {
  const response = await authenticatedFetch(`${apiBase}/api/users/me/feedback`)
  return parseJson<UserFeedback[]>(response)
}

export async function submitFeedback(input: {
  message: string
  appVersion?: string
}): Promise<UserFeedback> {
  const response = await authenticatedFetch(`${apiBase}/api/users/me/feedback`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  return parseJson<UserFeedback>(response)
}

export async function fetchProductByBarcode(ean: string): Promise<Product> {
  const response = await authenticatedFetch(
    `${apiBase}/api/products/barcode/${encodeURIComponent(ean)}`,
  )
  return parseJson<Product>(response)
}

export async function fetchProductById(id: string): Promise<Product> {
  const response = await authenticatedFetch(`${apiBase}/api/products/${encodeURIComponent(id)}`)
  return parseJson<Product>(response)
}

export async function searchProducts(q: string, page = 1): Promise<ProductSearchResult> {
  const params = new URLSearchParams({ q, page: String(page) })
  const response = await authenticatedFetch(`${apiBase}/api/products/search?${params}`)
  return parseJson<ProductSearchResult>(response)
}

export async function fetchNevoFood(nevoCode: string): Promise<NevoFood> {
  const response = await authenticatedFetch(
    `${apiBase}/api/nevo/foods/${encodeURIComponent(nevoCode)}`,
  )
  return parseJson<NevoFood>(response)
}

export async function createProductSubmission(input: {
  name: string
  brand?: string
  barcode?: string
  servingSizeG?: number
  nutrients: ProductNutrient[]
  force?: boolean
}): Promise<ProductSubmission> {
  const response = await authenticatedFetch(`${apiBase}/api/products/submissions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  return parseJson<ProductSubmission>(response)
}

export async function fetchMySubmissions(): Promise<ProductSubmission[]> {
  const response = await authenticatedFetch(`${apiBase}/api/products/submissions/mine`)
  return parseJson<ProductSubmission[]>(response)
}

export async function fetchSubmissionQueue(
  status: SubmissionStatus = 'PENDING',
): Promise<ProductSubmission[]> {
  const params = new URLSearchParams({ status })
  const response = await authenticatedFetch(`${apiBase}/api/products/submissions?${params}`)
  return parseJson<ProductSubmission[]>(response)
}

export async function approveSubmission(id: string): Promise<ProductSubmission> {
  const response = await authenticatedFetch(
    `${apiBase}/api/products/submissions/${encodeURIComponent(id)}/approve`,
    { method: 'POST' },
  )
  return parseJson<ProductSubmission>(response)
}

export async function rejectSubmission(id: string, note?: string): Promise<ProductSubmission> {
  const response = await authenticatedFetch(
    `${apiBase}/api/products/submissions/${encodeURIComponent(id)}/reject`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ note: note ?? null }),
    },
  )
  return parseJson<ProductSubmission>(response)
}

export async function fetchNutrient(code: string): Promise<Nutrient> {
  const response = await authenticatedFetch(
    `${apiBase}/api/nutrients/${encodeURIComponent(code)}`,
  )
  return parseJson<Nutrient>(response)
}

export async function fetchNutrients(): Promise<Nutrient[]> {
  const response = await authenticatedFetch(`${apiBase}/api/nutrients`)
  return parseJson<Nutrient[]>(response)
}

export function browserTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
}

function withDateAndZone(date: string): URLSearchParams {
  return new URLSearchParams({ date, zone: browserTimeZone() })
}

export async function fetchDiaryEntries(date: string): Promise<DiaryEntry[]> {
  const response = await authenticatedFetch(
    `${apiBase}/api/diary/entries?${withDateAndZone(date)}`,
  )
  return parseJson<DiaryEntry[]>(response)
}

export async function createDiaryEntry(input: {
  productId?: string
  submissionId?: string
  weightG: number
  mealType: MealType
  consumedAt?: string
}): Promise<DiaryEntry> {
  const response = await authenticatedFetch(`${apiBase}/api/diary/entries`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  return parseJson<DiaryEntry>(response)
}

export type FrequentProduct = {
  productId: string | null
  submissionId: string | null
  productName: string
  brand: string | null
  logCount: number
  usualWeightG: number
  lastMealType: MealType
  lastConsumedAt: string
  imageUrl?: string | null
}

export async function fetchFrequentProducts(options?: {
  limit?: number
  weeks?: number
}): Promise<FrequentProduct[]> {
  const params = new URLSearchParams()
  if (options?.limit != null) params.set('limit', String(options.limit))
  if (options?.weeks != null) params.set('weeks', String(options.weeks))
  const qs = params.toString()
  const response = await authenticatedFetch(
    `${apiBase}/api/diary/frequent${qs ? `?${qs}` : ''}`,
  )
  return parseJson<FrequentProduct[]>(response)
}

export async function deleteDiaryEntry(id: string): Promise<void> {
  const response = await authenticatedFetch(
    `${apiBase}/api/diary/entries/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  )
  return parseNoContent(response)
}

export async function fetchWater(date: string): Promise<WaterLog[]> {
  const response = await authenticatedFetch(
    `${apiBase}/api/diary/water?${withDateAndZone(date)}`,
  )
  return parseJson<WaterLog[]>(response)
}

export async function logWater(input: { amountMl: number; loggedAt?: string }): Promise<WaterLog> {
  const response = await authenticatedFetch(`${apiBase}/api/diary/water`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  return parseJson<WaterLog>(response)
}

export async function deleteWater(id: string): Promise<void> {
  const response = await authenticatedFetch(
    `${apiBase}/api/diary/water/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  )
  return parseNoContent(response)
}

export async function fetchDiarySummary(date: string): Promise<DaySummary> {
  const response = await authenticatedFetch(
    `${apiBase}/api/diary/summary?${withDateAndZone(date)}`,
  )
  return parseJson<DaySummary>(response)
}

export async function fetchDiarySummaryRange(from: string, to: string): Promise<DaySummary[]> {
  const params = new URLSearchParams({ from, to, zone: browserTimeZone() })
  const response = await authenticatedFetch(`${apiBase}/api/diary/summary/range?${params}`)
  return parseJson<DaySummary[]>(response)
}

function withDateOnly(date: string): URLSearchParams {
  return new URLSearchParams({ date })
}

export async function fetchDiarySleep(date: string): Promise<SleepLog[]> {
  const response = await authenticatedFetch(
    `${apiBase}/api/diary/sleep?${withDateOnly(date)}`,
  )
  return parseJson<SleepLog[]>(response)
}

export async function logSleep(input: {
  startedAt: string
  endedAt: string
  qualityScore?: number
  source?: WellnessSource
  sourceId?: string
}): Promise<SleepLog> {
  const response = await authenticatedFetch(`${apiBase}/api/diary/sleep`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  return parseJson<SleepLog>(response)
}

export async function deleteSleep(id: string): Promise<void> {
  const response = await authenticatedFetch(
    `${apiBase}/api/diary/sleep/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  )
  return parseNoContent(response)
}

export async function fetchActivity(date: string): Promise<ActivityLog[]> {
  const response = await authenticatedFetch(
    `${apiBase}/api/diary/activity?${withDateOnly(date)}`,
  )
  return parseJson<ActivityLog[]>(response)
}

export async function logActivity(input: {
  steps: number
  activeMinutes?: number
  loggedAt?: string
  source?: WellnessSource
  sourceId?: string
}): Promise<ActivityLog> {
  const response = await authenticatedFetch(`${apiBase}/api/diary/activity`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  return parseJson<ActivityLog>(response)
}

export async function deleteActivity(id: string): Promise<void> {
  const response = await authenticatedFetch(
    `${apiBase}/api/diary/activity/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  )
  return parseNoContent(response)
}

export async function fetchMood(date: string): Promise<MoodLog[]> {
  const response = await authenticatedFetch(
    `${apiBase}/api/diary/mood?${withDateOnly(date)}`,
  )
  return parseJson<MoodLog[]>(response)
}

export async function logMood(input: {
  score: number
  label?: string
  loggedAt?: string
}): Promise<MoodLog> {
  const response = await authenticatedFetch(`${apiBase}/api/diary/mood`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  return parseJson<MoodLog>(response)
}

export async function deleteMood(id: string): Promise<void> {
  const response = await authenticatedFetch(
    `${apiBase}/api/diary/mood/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  )
  return parseNoContent(response)
}

export async function fetchWellnessSummary(date: string): Promise<WellnessSummary> {
  // The backend formats bedtime/wakeTime in the supplied zone (UTC when absent).
  const response = await authenticatedFetch(
    `${apiBase}/api/diary/wellness/summary?${withDateAndZone(date)}`,
  )
  return parseJson<WellnessSummary>(response)
}

export async function fetchPendingUpdateMessage(): Promise<UpdateMessage | null> {
  const response = await authenticatedFetch(`${apiBase}/api/users/me/update-messages/pending`)
  if (response.status === 204) {
    return null
  }
  return parseJson<UpdateMessage>(response)
}

export async function acknowledgeUpdateMessage(id: string): Promise<void> {
  const response = await authenticatedFetch(
    `${apiBase}/api/users/me/update-messages/${encodeURIComponent(id)}/acknowledge`,
    { method: 'POST' },
  )
  return parseNoContent(response)
}

/** POST one health sync batch (plan §4.3). Resolves the HTTP status; throws only on a network error. */
export async function postHealthBatch(type: string, body: unknown): Promise<number> {
  const response = await authenticatedFetch(`${apiBase}/api/health/sync/${type}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  return response.status
}

// ---- Health (plan §5). Shapes mirror the health-service read API. ----------------------------------

/** One day's summary for one metric. The server sends null for a metric with no data that day. */
export interface HealthMetricSummary {
  sum: number
  min: number
  max: number
  avg: number
  count: number
}

export interface HealthDailyPoint {
  date: string
  metrics: Record<string, HealthMetricSummary | null>
}

export interface HealthDailySeries {
  from: string
  to: string
  days: HealthDailyPoint[]
}

export interface HealthSleepSession {
  id: number
  hcRecordId: string
  startTime: string
  endTime: string
  localDate: string
  durationMinutes: number | null
  dataOrigin: string
  title: string | null
  deepMinutes: number | null
  remMinutes: number | null
  lightMinutes: number | null
  awakeMinutes: number | null
}

export interface HealthSleepStage {
  startTime: string
  endTime: string
  stage: number
}

export interface HealthHeartRateBucket {
  t: string
  min: number
  avg: number
  max: number
  count: number
}

export interface HealthVitalReading {
  id: number
  hcRecordId: string
  recordType: string
  startTime: string
  endTime: string
  localDate: string
  value: number | null
  value2: number | null
  subtype: number | null
  location: number | null
  dataOrigin: string
}

export interface HealthLatestVital {
  recordType: string
  time: string
  value: number | null
  value2: number | null
  subtype: number | null
  location: number | null
  dataOrigin: string
}

export interface HealthExerciseSession {
  id: number
  hcRecordId: string
  startTime: string
  endTime: string
  localDate: string
  durationMinutes: number | null
  subtype: number | null
  title: string | null
  dataOrigin: string
}

export interface HealthSyncStatusRow {
  recordType: string
  lastBatchAt: string
  latestEndTime: string | null
  recordCount: number
}

export async function fetchHealthDaily(input: {
  from: string
  to: string
  metrics: string[]
}): Promise<HealthDailySeries> {
  const params = new URLSearchParams({
    from: input.from,
    to: input.to,
    metrics: input.metrics.join(','),
  })
  const response = await authenticatedFetch(`${apiBase}/api/health/daily?${params.toString()}`)
  return parseJson<HealthDailySeries>(response)
}

export async function fetchSleep(input: { from: string; to: string }): Promise<HealthSleepSession[]> {
  const params = new URLSearchParams({ from: input.from, to: input.to })
  const response = await authenticatedFetch(`${apiBase}/api/health/sleep?${params.toString()}`)
  return parseJson<HealthSleepSession[]>(response)
}

export async function fetchSleepStages(id: number): Promise<HealthSleepStage[]> {
  const response = await authenticatedFetch(`${apiBase}/api/health/sleep/${id}/stages`)
  return parseJson<HealthSleepStage[]>(response)
}

export async function fetchHeartRateIntraday(input: {
  date: string
  zone: string
  bucket?: 'PT1M' | 'PT5M' | 'PT15M'
}): Promise<HealthHeartRateBucket[]> {
  const params = new URLSearchParams({
    date: input.date,
    zone: input.zone,
    bucket: input.bucket ?? 'PT5M',
  })
  const response = await authenticatedFetch(`${apiBase}/api/health/heart-rate/intraday?${params.toString()}`)
  return parseJson<HealthHeartRateBucket[]>(response)
}

export async function fetchVitals(input: {
  type: string
  from: string
  to: string
}): Promise<HealthVitalReading[]> {
  const params = new URLSearchParams({ type: input.type, from: input.from, to: input.to })
  const response = await authenticatedFetch(`${apiBase}/api/health/vitals?${params.toString()}`)
  return parseJson<HealthVitalReading[]>(response)
}

export async function fetchLatestVitals(): Promise<HealthLatestVital[]> {
  const response = await authenticatedFetch(`${apiBase}/api/health/vitals/latest`)
  return parseJson<HealthLatestVital[]>(response)
}

export async function fetchExercise(input: { from: string; to: string }): Promise<HealthExerciseSession[]> {
  const params = new URLSearchParams({ from: input.from, to: input.to })
  const response = await authenticatedFetch(`${apiBase}/api/health/exercise?${params.toString()}`)
  return parseJson<HealthExerciseSession[]>(response)
}

export async function fetchHealthSyncStatus(): Promise<HealthSyncStatusRow[]> {
  const response = await authenticatedFetch(`${apiBase}/api/health/sync/status`)
  return parseJson<HealthSyncStatusRow[]>(response)
}

/** Erases all of the caller's health data on the server. Irreversible. */
export async function deleteHealthData(): Promise<void> {
  const response = await authenticatedFetch(`${apiBase}/api/health/data`, { method: 'DELETE' })
  return parseNoContent(response)
}

// ---- Health v5 extensions (docs/design/health-service-v5-extensions.md) --------------------------

export type V5VitalMetricId =
  | 'HEART_RATE'
  | 'OXYGEN_SATURATION'
  | 'HRV_RMSSD'
  | 'RESPIRATORY_RATE'
  | 'BODY_TEMPERATURE'

export type V5SleepStageCode =
  | 'AWAKE'
  | 'REM'
  | 'LIGHT'
  | 'DEEP'
  | 'ASLEEP_UNSPECIFIED'
  | 'UNKNOWN'

export interface V5SleepStageCounts {
  AWAKE: number
  REM: number
  LIGHT: number
  DEEP: number
  ASLEEP_UNSPECIFIED: number
  UNKNOWN: number
}

export interface V5SleepNight {
  sessionIds: number[]
  start: string
  end: string
  startOffsetSec: number | null
  endOffsetSec: number | null
  dataOrigin: string
  inBedSec: number
  asleepSec: number
  asleepBasis: 'STAGES' | 'SESSION'
  stageSec: V5SleepStageCounts
}

export interface V5SleepNightDay {
  wakeDate: string
  night: V5SleepNight | null
}

export interface V5SleepStageInterval {
  start: string
  end: string
  stage: V5SleepStageCode
}

export interface V5VitalSample {
  t: string
  v: number
}

export interface V5SleepVitalSeries {
  metric: V5VitalMetricId
  unit: string
  avg: number | null
  min: number | null
  max: number | null
  count: number
  samples: V5VitalSample[]
}

export interface V5MovementPoint {
  start: string
  end: string
  v: number
}

export interface V5SleepNightDetail {
  wakeDate: string
  night: V5SleepNight | null
  stages: V5SleepStageInterval[]
  vitals: V5SleepVitalSeries[]
  movement: { points: V5MovementPoint[] } | null
}

export interface V5VitalReadingRef {
  t: string
  v: number
  dataOrigin?: string | null
}

export interface V5VitalDaySummary {
  date: string
  morning: { t: string; v: number } | null
  sleep: {
    avg: number | null
    min: number | null
    max: number | null
    count: number
  } | null
}

export interface V5VitalOverviewMetric {
  metric: V5VitalMetricId
  unit: string
  latest: V5VitalReadingRef | null
  days: V5VitalDaySummary[]
}

export interface V5VitalsOverviewResponse {
  date: string
  restingHeartRate: V5VitalReadingRef | null
  metrics: V5VitalOverviewMetric[]
}

export type V5StressStatus =
  | 'OK'
  | 'NO_NIGHT'
  | 'NO_HRV'
  | 'NO_HEART_RATE'
  | 'CALIBRATING'
  | 'NO_OVERLAP'

export interface V5StressSlot {
  start: string
  end: string
  score: number
}

export interface V5StressWindow {
  status: V5StressStatus
  start: string | null
  end: string | null
  startBasis?: 'WAKE' | 'DAY_START' | null
  latest: { t: string; score: number } | null
  average: number | null
  lowest: number | null
  highest: number | null
  levelSec: { low: number; moderate: number; high: number } | null
  unmeasuredSec: number | null
  excludedSec: number | null
  slots: V5StressSlot[]
  baselineDays?: number | null
  requiredDays?: number | null
}

export interface V5StressResponse {
  date: string
  method: string
  bands: {
    low: [number, number]
    moderate: [number, number]
    high: [number, number]
  }
  awake: V5StressWindow
  duringSleep: V5StressWindow
}

export interface V5ActivityWindowResponse {
  from: string
  to: string
  heartRate: { avg: number; min: number; max: number; count: number } | null
  activeKcal: number | null
  exerciseSessions: Array<{
    id: number
    startTime: string
    endTime: string
    subtype: number | null
    title: string | null
    dataOrigin: string
  }>
}

function defaultZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

export async function fetchSleepNights(input: {
  from: string
  to: string
  zone?: string
}): Promise<V5SleepNightDay[]> {
  const params = new URLSearchParams({
    from: input.from,
    to: input.to,
    zone: input.zone ?? defaultZone(),
  })
  const response = await authenticatedFetch(`${apiBase}/api/health/sleep/nights?${params.toString()}`)
  return parseJson<V5SleepNightDay[]>(response)
}

export async function fetchSleepNightDetail(
  wakeDate: string,
  zone?: string,
): Promise<V5SleepNightDetail> {
  const params = new URLSearchParams({ zone: zone ?? defaultZone() })
  const response = await authenticatedFetch(
    `${apiBase}/api/health/sleep/nights/${encodeURIComponent(wakeDate)}?${params.toString()}`,
  )
  return parseJson<V5SleepNightDetail>(response)
}

export async function fetchVitalsOverview(input: {
  date: string
  zone?: string
  days?: number
}): Promise<V5VitalsOverviewResponse> {
  const params = new URLSearchParams({
    date: input.date,
    zone: input.zone ?? defaultZone(),
    days: String(input.days ?? 7),
  })
  const response = await authenticatedFetch(`${apiBase}/api/health/vitals/overview?${params.toString()}`)
  return parseJson<V5VitalsOverviewResponse>(response)
}

export async function fetchStress(input: {
  date: string
  zone?: string
}): Promise<V5StressResponse> {
  const params = new URLSearchParams({
    date: input.date,
    zone: input.zone ?? defaultZone(),
  })
  const response = await authenticatedFetch(`${apiBase}/api/health/stress?${params.toString()}`)
  return parseJson<V5StressResponse>(response)
}

export async function fetchActivityWindow(input: {
  from: string
  to: string
}): Promise<V5ActivityWindowResponse> {
  const params = new URLSearchParams({ from: input.from, to: input.to })
  const response = await authenticatedFetch(`${apiBase}/api/health/activity/window?${params.toString()}`)
  return parseJson<V5ActivityWindowResponse>(response)
}
