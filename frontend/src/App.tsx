import { useEffect } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { isLoggedIn } from './auth/tokenStorage'
import { startPendingLocalResetRecovery } from './health/healthSyncRuntime'
import { SleepInspectionProvider } from './health/sleepInspectionContext'
import { WorkoutProvider } from './training/workoutStore'
import { ThemeProvider } from './theme/theme'
import PendingResetNotice from './health/PendingResetNotice'
import { fetchMe, fetchWeightHistory } from './api/client'
import { needsOnboarding } from './onboarding/needsOnboarding'
import LoginPage from './pages/LoginPage'
import SettingsHomePage from './pages/SettingsHomePage'
import SettingsProfileSection from './pages/settings/SettingsProfileSection'
import SettingsGoalsSection from './pages/settings/SettingsGoalsSection'
import SettingsWeightSection from './pages/settings/SettingsWeightSection'
import SettingsHealthSection from './pages/settings/SettingsHealthSection'
import SettingsAccountSection from './pages/settings/SettingsAccountSection'
import SettingsFeedbackSection from './pages/settings/SettingsFeedbackSection'
import SleepV5Page from './pages/health/SleepV5Page'
import TrainingHomePage from './pages/training/TrainingHomePage'
import PlanEditorPage from './pages/training/PlanEditorPage'
import WorkoutOverviewPage from './pages/training/WorkoutOverviewPage'
import WorkoutEditorPage from './pages/training/WorkoutEditorPage'
import ExerciseLibraryPage from './pages/training/ExerciseLibraryPage'
import ExerciseDetailPage from './pages/training/ExerciseDetailPage'
import ExerciseHistoryPage from './pages/training/ExerciseHistoryPage'
import ActiveWorkoutPage from './pages/training/ActiveWorkoutPage'
import WorkoutSummaryPage from './pages/training/WorkoutSummaryPage'
import WorkoutHistoryPage from './pages/training/WorkoutHistoryPage'
import WeeklyCoveragePage from './pages/training/WeeklyCoveragePage'
import SleepBreakdownPage from './pages/health/SleepBreakdownPage'
import SleepDebtPage from './pages/health/SleepDebtPage'
import StressPage from './pages/health/StressPage'
import VitalsOverviewPage from './pages/health/VitalsOverviewPage'
import VitalsDetailPage from './pages/health/VitalsDetailPage'
import PrivacyPage from './pages/PrivacyPage'
import AccountDeletedPage from './pages/AccountDeletedPage'
import TrendsPage from './pages/health/TrendsPage'
import AuthCallbackPage from './pages/AuthCallbackPage'
import LookupPage from './pages/LookupPage'
import ProductPage from './pages/ProductPage'
import NevoFoodPage from './pages/NevoFoodPage'
import DiaryPage from './pages/DiaryPage'
import DailyNutrientsPage from './pages/DailyNutrientsPage'
import DashboardPage from './pages/DashboardPage'
import HealthPage from './pages/HealthPage'
import SleepPage from './pages/SleepPage'
import AnalyticsPage from './pages/AnalyticsPage'
import SubmitProductPage from './pages/SubmitProductPage'
import ModerationPage from './pages/ModerationPage'
import OnboardingPage from './pages/OnboardingPage'
import AppNavigation from './navigation/AppNavigation'
import PreviewIndexPage from './pages/preview/PreviewIndexPage'
import PreviewDashboardPage from './pages/preview/PreviewDashboardPage'
import PreviewDiaryPage from './pages/preview/PreviewDiaryPage'
import PreviewAnalyticsPage from './pages/preview/PreviewAnalyticsPage'
import PreviewLookupPage from './pages/preview/PreviewLookupPage'
import PreviewHealthPage from './pages/preview/PreviewHealthPage'
import PreviewSleepPage from './pages/preview/PreviewSleepPage'
import UpdateMessageHost from './updates/UpdateMessageHost'
import HealthSyncOnResume from './health/HealthSyncOnResume'

function RequireAuth({ children }: { children: React.ReactNode }) {
  if (!isLoggedIn()) {
    return <Navigate to="/" replace />
  }
  return children
}

function RequireOnboardingComplete({ children }: { children: React.ReactNode }) {
  const me = useQuery({
    queryKey: ['me'],
    queryFn: fetchMe,
  })
  const weights = useQuery({
    queryKey: ['weight-history'],
    queryFn: () => fetchWeightHistory(),
  })

  if (me.isLoading || weights.isLoading) {
    return (
      <main className="mobile-page">
        <p>Loading…</p>
      </main>
    )
  }

  if (me.error || weights.error) {
    return (
      <main className="mobile-page">
        <p className="error">
          {((me.error ?? weights.error) as Error).message}
        </p>
      </main>
    )
  }

  if (me.data && weights.data && needsOnboarding(me.data, weights.data)) {
    return <Navigate to="/onboarding" replace />
  }

  return (
    <>
      <UpdateMessageHost />
      <HealthSyncOnResume />
      {children}
    </>
  )
}

function RequireNeedsOnboarding({ children }: { children: React.ReactNode }) {
  const me = useQuery({
    queryKey: ['me'],
    queryFn: fetchMe,
  })
  const weights = useQuery({
    queryKey: ['weight-history'],
    queryFn: () => fetchWeightHistory(),
  })

  if (me.isLoading || weights.isLoading) {
    return (
      <main className="mobile-page">
        <p>Loading…</p>
      </main>
    )
  }

  if (me.data && weights.data && !needsOnboarding(me.data, weights.data)) {
    return <Navigate to="/today" replace />
  }

  return children
}

export default function App() {
  const location = useLocation()
  const inPreview = location.pathname.startsWith('/preview')
  // Simulate a logged-in session for dev preview routes so the mobile bottom
  // bar + FAB and desktop top nav are visible when reviewing mockups logged out.
  const isAuthed = isLoggedIn()
  const loggedIn = isAuthed || (import.meta.env.DEV && inPreview)
  // A local reset owed by an earlier, interrupted account deletion starts here. Health sync waits for it to finish.
  useEffect(() => {
    void startPendingLocalResetRecovery()
  }, [])
  const me = useQuery({
    queryKey: ['me'],
    queryFn: fetchMe,
    enabled: isAuthed,
  })
  const canModerate = me.data?.role === 'MODERATOR' || me.data?.role === 'ADMIN'
  const showPreview = import.meta.env.DEV
  const isRootRoute =
    location.pathname === '/today' ||
    location.pathname === '/diary' ||
    location.pathname === '/nutrition' ||
    location.pathname === '/training' ||
    location.pathname === '/health'
  return (
    <ThemeProvider>
      <WorkoutProvider userId={me.data?.id ?? 'default'}>
      <SleepInspectionProvider>
      <div className={`app-shell ${loggedIn && isRootRoute ? 'app-shell--with-bottom-nav' : ''}`.trim()}>
        <AppNavigation loggedIn={loggedIn} canModerate={canModerate} />
      {/* Shown on every page when a deletion cleanup failed: health sync is paused, and the user must be able to see why. */}
      <PendingResetNotice />
      <Routes>
        {showPreview && (
          <>
            <Route path="/preview" element={<PreviewIndexPage />} />
            <Route path="/preview/dashboard" element={<PreviewDashboardPage />} />
            <Route path="/preview/diary" element={<PreviewDiaryPage />} />
            <Route path="/preview/analytics" element={<PreviewAnalyticsPage />} />
            <Route path="/preview/lookup" element={<PreviewLookupPage />} />
            <Route path="/preview/health" element={<PreviewHealthPage />} />
            <Route path="/preview/sleep" element={<PreviewSleepPage />} />
          </>
        )}
        <Route path="/" element={loggedIn ? <Navigate to="/today" replace /> : <LoginPage />} />
        <Route path="/auth/callback" element={<AuthCallbackPage />} />
        <Route
          path="/onboarding"
          element={
            <RequireAuth>
              <RequireNeedsOnboarding>
                <OnboardingPage />
              </RequireNeedsOnboarding>
            </RequireAuth>
          }
        />
        <Route
          path="/today"
          element={
            <RequireAuth>
              <RequireOnboardingComplete>
                <DashboardPage />
              </RequireOnboardingComplete>
            </RequireAuth>
          }
        />
        <Route
          path="/diary"
          element={
            <RequireAuth>
              <RequireOnboardingComplete>
                <DiaryPage />
              </RequireOnboardingComplete>
            </RequireAuth>
          }
        />
        <Route path="/nutrition" element={<Navigate to="/diary" replace />} />
        <Route
          path="/nutrition/nutrients"
          element={
            <RequireAuth>
              <RequireOnboardingComplete>
                <DailyNutrientsPage />
              </RequireOnboardingComplete>
            </RequireAuth>
          }
        />
        <Route path="/diary/nutrients" element={<Navigate to="/nutrition/nutrients" replace />} />
        <Route
          path="/training"
          element={
            <RequireAuth>
              <RequireOnboardingComplete>
                <TrainingHomePage />
              </RequireOnboardingComplete>
            </RequireAuth>
          }
        />
        <Route
          path="/training/plans/new"
          element={
            <RequireAuth>
              <RequireOnboardingComplete>
                <PlanEditorPage />
              </RequireOnboardingComplete>
            </RequireAuth>
          }
        />
        <Route
          path="/training/plans/:id"
          element={
            <RequireAuth>
              <RequireOnboardingComplete>
                <PlanEditorPage />
              </RequireOnboardingComplete>
            </RequireAuth>
          }
        />
        <Route
          path="/training/plans/:planId/workouts/:workoutId"
          element={
            <RequireAuth>
              <RequireOnboardingComplete>
                <WorkoutOverviewPage />
              </RequireOnboardingComplete>
            </RequireAuth>
          }
        />
        <Route
          path="/training/plans/:planId/workouts/:workoutId/edit"
          element={
            <RequireAuth>
              <RequireOnboardingComplete>
                <WorkoutEditorPage />
              </RequireOnboardingComplete>
            </RequireAuth>
          }
        />
        <Route
          path="/training/exercises"
          element={
            <RequireAuth>
              <RequireOnboardingComplete>
                <ExerciseLibraryPage />
              </RequireOnboardingComplete>
            </RequireAuth>
          }
        />
        <Route
          path="/training/exercises/:id"
          element={
            <RequireAuth>
              <RequireOnboardingComplete>
                <ExerciseDetailPage />
              </RequireOnboardingComplete>
            </RequireAuth>
          }
        />
        <Route
          path="/training/exercises/:id/history"
          element={
            <RequireAuth>
              <RequireOnboardingComplete>
                <ExerciseHistoryPage />
              </RequireOnboardingComplete>
            </RequireAuth>
          }
        />
        <Route
          path="/training/session"
          element={
            <RequireAuth>
              <RequireOnboardingComplete>
                <ActiveWorkoutPage />
              </RequireOnboardingComplete>
            </RequireAuth>
          }
        />
        <Route
          path="/training/summary/:id"
          element={
            <RequireAuth>
              <RequireOnboardingComplete>
                <WorkoutSummaryPage />
              </RequireOnboardingComplete>
            </RequireAuth>
          }
        />
        <Route
          path="/training/history"
          element={
            <RequireAuth>
              <RequireOnboardingComplete>
                <WorkoutHistoryPage />
              </RequireOnboardingComplete>
            </RequireAuth>
          }
        />
        <Route
          path="/training/coverage"
          element={
            <RequireAuth>
              <RequireOnboardingComplete>
                <WeeklyCoveragePage />
              </RequireOnboardingComplete>
            </RequireAuth>
          }
        />
        <Route
          path="/sleep"
          element={
            <RequireAuth>
              <RequireOnboardingComplete>
                <SleepPage />
              </RequireOnboardingComplete>
            </RequireAuth>
          }
        />
        <Route
          path="/analytics"
          element={
            <RequireAuth>
              <RequireOnboardingComplete>
                <AnalyticsPage />
              </RequireOnboardingComplete>
            </RequireAuth>
          }
        />
        <Route
          path="/lookup"
          element={
            <RequireAuth>
              <RequireOnboardingComplete>
                <LookupPage />
              </RequireOnboardingComplete>
            </RequireAuth>
          }
        />
        <Route
          path="/submit-product"
          element={
            <RequireAuth>
              <RequireOnboardingComplete>
                <SubmitProductPage />
              </RequireOnboardingComplete>
            </RequireAuth>
          }
        />
        <Route
          path="/moderation"
          element={
            <RequireAuth>
              <RequireOnboardingComplete>
                <ModerationPage />
              </RequireOnboardingComplete>
            </RequireAuth>
          }
        />
        <Route
          path="/products/:id"
          element={
            <RequireAuth>
              <RequireOnboardingComplete>
                <ProductPage />
              </RequireOnboardingComplete>
            </RequireAuth>
          }
        />
        <Route
          path="/nevo/:code"
          element={
            <RequireAuth>
              <RequireOnboardingComplete>
                <NevoFoodPage />
              </RequireOnboardingComplete>
            </RequireAuth>
          }
        />
        <Route
          path="/settings"
          element={
            <RequireAuth>
              <RequireOnboardingComplete>
                <SettingsHomePage />
              </RequireOnboardingComplete>
            </RequireAuth>
          }
        />
        <Route
          path="/settings/profile"
          element={
            <RequireAuth>
              <RequireOnboardingComplete>
                <SettingsProfileSection />
              </RequireOnboardingComplete>
            </RequireAuth>
          }
        />
        <Route
          path="/settings/goals"
          element={
            <RequireAuth>
              <RequireOnboardingComplete>
                <SettingsGoalsSection />
              </RequireOnboardingComplete>
            </RequireAuth>
          }
        />
        <Route
          path="/settings/weight"
          element={
            <RequireAuth>
              <RequireOnboardingComplete>
                <SettingsWeightSection />
              </RequireOnboardingComplete>
            </RequireAuth>
          }
        />
        <Route
          path="/settings/account"
          element={
            <RequireAuth>
              <RequireOnboardingComplete>
                <SettingsAccountSection />
              </RequireOnboardingComplete>
            </RequireAuth>
          }
        />
        <Route
          path="/settings/health"
          element={
            <RequireAuth>
              <RequireOnboardingComplete>
                <SettingsHealthSection />
              </RequireOnboardingComplete>
            </RequireAuth>
          }
        />
        <Route
          path="/health"
          element={
            <RequireAuth>
              <RequireOnboardingComplete>
                <HealthPage />
              </RequireOnboardingComplete>
            </RequireAuth>
          }
        />
        <Route
          path="/health/sleep"
          element={
            <RequireAuth>
              <RequireOnboardingComplete>
                <SleepV5Page />
              </RequireOnboardingComplete>
            </RequireAuth>
          }
        />
        <Route
          path="/health/sleep/breakdown"
          element={
            <RequireAuth>
              <RequireOnboardingComplete>
                <SleepBreakdownPage />
              </RequireOnboardingComplete>
            </RequireAuth>
          }
        />
        <Route
          path="/health/sleep/debt"
          element={
            <RequireAuth>
              <RequireOnboardingComplete>
                <SleepDebtPage />
              </RequireOnboardingComplete>
            </RequireAuth>
          }
        />
        <Route
          path="/health/stress"
          element={
            <RequireAuth>
              <RequireOnboardingComplete>
                <StressPage />
              </RequireOnboardingComplete>
            </RequireAuth>
          }
        />
        <Route
          path="/health/vitals"
          element={
            <RequireAuth>
              <RequireOnboardingComplete>
                <VitalsDetailPage />
              </RequireOnboardingComplete>
            </RequireAuth>
          }
        />
        <Route
          path="/health/vitals/overview"
          element={
            <RequireAuth>
              <RequireOnboardingComplete>
                <VitalsOverviewPage />
              </RequireOnboardingComplete>
            </RequireAuth>
          }
        />
        <Route
          path="/health/vitals/:metric"
          element={
            <RequireAuth>
              <RequireOnboardingComplete>
                <VitalsOverviewPage />
              </RequireOnboardingComplete>
            </RequireAuth>
          }
        />
        <Route path="/privacy" element={<PrivacyPage />} />
        <Route path="/account-deleted" element={<AccountDeletedPage />} />
        <Route
          path="/health/trends"
          element={
            <RequireAuth>
              <RequireOnboardingComplete>
                <TrendsPage />
              </RequireOnboardingComplete>
            </RequireAuth>
          }
        />
        <Route
          path="/settings/feedback"
          element={
            <RequireAuth>
              <RequireOnboardingComplete>
                <SettingsFeedbackSection />
              </RequireOnboardingComplete>
            </RequireAuth>
          }
        />
        <Route path="/me" element={<Navigate to="/settings" replace />} />
      </Routes>
    </div>
    </SleepInspectionProvider>
    </WorkoutProvider>
    </ThemeProvider>
  )
}
