# NutriTrack Multi-Domain UI Redesign: Nutrition, Health, and Sleep

> **Status:** Revised design/IA proposal + dev-only preview mockups (`/preview/dashboard`, `/preview/health`, `/preview/sleep`) featuring a decluttered summary-first Today screen and a Split-FAB multi-domain quick-add drawer.  
> **Scope:** Presentation layer and preview harness only. No backend, auth, onboarding, moderation, or API client changes.  
> **Visual foundation:** Builds directly on `AI/ui-rework-inspiration-board-plan.md` Phases 1–3 (light wellness canvas, rounded white cards, bold numerals, floating capsule bottom nav, orange primary food action) and `AI/inspiration-reference-board.md`.

---

## 1. Domain Information Architecture

NutriTrack expands from a single nutrition tracker into **three peer domains** sharing a single selected-day clock:

| Domain | Metric | Unit / Scale | Default Target / Band | Data Status |
| --- | --- | --- | --- | --- |
| **Nutrition** | Energy (eaten / left) | `kcal` | User goal (e.g., `1,840 kcal`) | Existing API (`DaySummary`, `Goal`) |
| **Nutrition** | Protein / Carbs / Fat | `g` | User goal (e.g., `120 / 180 / 60 g`) | Existing API (`DaySummary`, `Goal`) |
| **Nutrition** | Vitamins & Minerals | `ug` / `mg` | RDI (`0–150%`) | Existing API (`DaySummary`) |
| **Health** | Water intake | `ml` | User/default (`2,500 ml`) | **Existing API** (`DaySummary.water`, `fetchWater`) |
| **Health** | Weight | `kg` | 30-day trend (no hard target) | **Existing API** (`WeightLog`, `fetchWeightHistory`) |
| **Health** | Body metrics (height / BMI) | `cm` / `kg/m²` | Derived from profile + weight | **Partial / Existing** (`UserProfile.heightCm`) |
| **Health** | Steps | `steps` | Daily goal (e.g., `10,000 steps`) | Mock / Planned |
| **Health** | Active minutes | `min` | Daily goal (e.g., `45 min`) | Mock / Planned |
| **Health** | Resting heart rate (RHR) *(optional)* | `bpm` | Personal baseline range | Mock / Planned |
| **Health** | Heart rate variability (HRV) *(optional)* | `ms` | Personal baseline range | Mock / Planned |
| **Health** | Mood / Energy *(optional)* | `1–5` + text label | Self-reported check-in | Mock / Planned |
| **Sleep** | Bedtime & wake time | `HH:mm` (24h local) | Consistency window (e.g., `23:00–07:00`) | Mock / Planned |
| **Sleep** | Total sleep duration | `h` `m` (stored as `min`) | Target (e.g., `8h 00m` / `480 min`) | Mock / Planned |
| **Sleep** | Sleep quality score | `0–100` + label (`Good`/`Fair`/`Low`) | `≥ 80` Good, `60–79` Fair, `< 60` Low | Mock / Planned |
| **Sleep** | Sleep stages *(optional)* | `min` & `%` (Deep / REM / Light / Awake) | Informational breakdown | Mock / Planned |

**Hierarchy rule:** `/today` is a **daily summary at a glance** — **one dominant readout per domain** (Calories left, Steps, Sleep duration/quality). Charts, micronutrients, weight history, sleep stages, and optional biometrics live inside their dedicated screens (`/analytics`, `/health`, `/sleep`).

---

## 2. Navigation & Route Structure

### Constraints
1. Food logging (`/lookup`) remains **at most 1 tap** from every authenticated screen.
2. Water, weight, sleep, steps, and mood logging are reachable in **at most 2 taps** from the bottom bar area.
3. Minimum **48 dp** touch targets in the lower thumb zone with zero visual clutter.
4. Consistent vocabulary and route paths between mobile and desktop.

### Structure

| Surface | Primary Navigation | Quick Add | Domain Deep-Links |
| --- | --- | --- | --- |
| **Mobile bottom bar** (5-slot floating capsule, no extra tabs) | `Today` (`/today`) · `Diary` (`/diary`) · **Split FAB** · `Insights` (`/analytics`) · `Settings` (`/settings`) | **Left (`+`, 1 tap):** `/lookup` (`Track food`). **Right (`⌃`, 2 taps):** `Quick log` bottom sheet (`Log water`, `Log weight`, `Log sleep`, `Log steps`, `Log mood`). | `Details` link on each `/today` summary card opens `/analytics`, `/health`, or `/sleep`. |
| **Desktop top nav** (wider viewport, same routes) | `Today` · `Diary` · `Health` · `Sleep` · `Analytics` · `Lookup` · *(Moderation)* · `Settings` | Direct `Lookup` link plus optional header `Quick log` button reusing the same drawer. | Direct top-level links mirror `/health` and `/sleep` once promoted out of `/preview`. |

**Why not 6+ bottom tabs?** On 360 px mobile screens, 6+ items shrink touch targets below 48 dp and truncate labels.  
**Why not replace the `+` FAB with a single menu button?** Making food logging open a sheet first slows down the app's primary habit from 1 tap to 2 taps.

### Route Map (Minimal Additions)

- **Unchanged production routes:** `/today`, `/diary`, `/analytics`, `/lookup`, `/settings/*`, `/moderation`, `/onboarding`.
- **Preview-only routes (`import.meta.env.DEV`):**
  - `/preview/dashboard` — decluttered 3-domain summary + `PreviewQuickAddDock`
  - `/preview/health` — full Health screen (steps, active min, water, weight chart, optional RHR/HRV/mood)
  - `/preview/sleep` — full Sleep screen (duration, quality, `SleepStagesBar`, consistency, 7-night sparklines)
- **Future production routes (when backend APIs ship):** `/health` and `/sleep`.

---

## 3. Quick Add Pattern & Industry Research

### Research: How Health/Fitness Apps Handle Multi-Domain Quick Logging

| App | Pattern Observed | Key Trade-off / Lesson | Source |
| --- | --- | --- | --- |
| **Cronometer** | Center `+` FAB opens a customizable **Quick Add menu** (food/barcode, water, weight, biometrics, sleep, mood, exercise, notes) with drag-and-drop "Edit Menu". | Covers many domains cleanly, but food logging takes 2 taps instead of 1. | [cronometer.com (1)](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQHLGp6SLbfJvCU255kHGxEt3SZ0dT-slqJ1weJAqvsRpO-lMXBR8MDOl-GWbTSwb-H7mkvjXRs8x5lNScSrAGS_GdZOyTuThm5B4-GRLVCF7T6Bdw7b0ouE_TFNth_df0lmJ367urSknnH6voF6yo8wLn8Z), [cronometer.com (2)](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQE7ecXs1VJVutKF1asDYLzaDywrS-s9oZxjyGCpXLD6DctdvnxKCD48FMMiQUigvXPVk7D7tMUNq3x-N_KEZW0-G6AoZqj4EmtCplts4dBsTAEbNk9PZDYsrc1NjHS4RUYXd4S0Akfw3xno4odfwS8SraDGS2lRFBw=), [r/cronometer](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQEQON2cp7L_aGtqdEMfg0sjdVR-szpdJLknRwa27lNadPZlp6CIjAOnnbSsUeCA_Z9Rnef0Kv-f9vxQF_Lgh0JaHwu9vFCW-uD47ZSHzcweHkTwKjP6sJwZax3pwcDmyGc9g1Ol3cWsUyqZeZLc2ifJrF4xaJFhwI_Y0Lkx8MkACxUFJXQDO7d0hqThUs_eqQ==) |
| **MyFitnessPal** | Blue `+` button for food/workout/water/weight shortcuts, paired with inline `Log` buttons on Today meal/water/weight cards. | Fast inline access, but duplicates entry points across scrollable cards. | [myfitnesspal.com (1)](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQGqhN5Pw5y7fpw4mCBdFAJsPZ7V9r6vlYBh11oGEPwbgoDrR_cp0QoNipw5jOP24928x7H4Um0-4swhxNoNkMSSYDx5fbDGogTEPQEtutaHCFxFEj7kMb1J-wLRfUBeWDoZYuZUawycsV0-PcL8s6UarSNYpcwSg4bn4QRMg55A-lNtkZ3wBw==), [myfitnesspal.com (2)](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQEiiTjBMZbH75R18Zv4O2wJj1L_qdbdW5M4bVUd_jLSZBxo4iIZb4yOlWpRz1f0qFseL0Va2jgzySHBRWWYQ5sBGte7n2BBUohU3I3lmeRIMI8idStsLV6lc9R4P38d3O2Dy8BGlNz_VdMSNnnms-p032LDMJtLEbcJ86NgVC2tya_dg54amXKJJGUpEsC2TCI2vE7y1e6oVs8wJzVVgBWAwAxiEvgF) |
| **Oura** | Bottom-right `+` FAB opens a concise 3-item menu (*Log a meal*, *Add an activity*, *Add a tag*), plus iOS home-screen quick actions. | Keeps the menu short and calm; wearable handles sleep passively. | [ouraring.com (1)](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQFi3mY58j1qJCVRyJwmjRAlTXFi7h2LL-Y1eknytfmSjLU6mgUKgpGSD7s3vZHaTwP1Y3hWC7lhNUpT-1zYfT5DP5kzHgfHuPHcDsEw56ss368zQ274MrhSCB9fXndGOybC8dqiSUubWQYaO5ExZdupgd68X1SSH3H90hvU), [ouraring.com (2)](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQEAWhIRwgjtvoFavClLHSo1Njihcq5yFgDcx4XlIldzTsydjNYCg-sdiP7OrIIGLzkPR_IXvsCCh_4nC77RD06XdFvm62B8G7weLcbCR0g0bBwoOXkkx1OOL0cONGeGCZpeQ3AH105chKZ0OIjQMdptlL_vLy1f8FSRoGxowcJ1NjVRWaMBVTXcA8e1wUbSHw==) |
| **Google Fit** | Bottom-right `+` FAB (*Add data*) logs blood pressure, weight, manual activity, and live workouts; sleep syncs into the *Journal* tab. | Clean separation between manual quick-add and chronological journal. | [google.com](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQH5UZPqL1RLWQHhjhL6ANgCo0w6MPv3N0xfE5LOGUvs8BS0sdeMrofum2sln1JkYAuo1G8m5KD6VrvEhXicqefDSsnQx3ICfBTk4FO6VaxIAkRoVtm5E4_sHGmd29_rskC1nB3GmSJ6XTOKQ-EWfw2fLqzqb5cCV9T449JFg8u5dvO8DBffUVet), [wareable.com](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQGwx3KRFjl1eAdQ3VxQ9ylHkL6d4SycB3AB1I2y1_dzqYDdS5Tdh2_755zPDIo5n8WM3FEeE-3QQhxJfwIt6-axuWHMcq_-aZEC9L_chWsuYxUCH_HriE6MsC9KFuOC-nr68J1pANCFI-ld8VnKjBZ4OG39faRGyL8dDf2IDj2X8CQcokCgZw1A7zZYtxkN-UbPTQCS) |
| **Fitbit / Google Health** | Redesign moved the FAB to *Ask Coach* and tucked manual logging inside individual metric tiles (*Weight → Add Log*). | **Cautionary lesson:** users reported extra taps and frustration for frequent logs like water. | [google.com](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQG36rkV9JIHEyKt85bNa6tc-mLGx2m1D_c1YvOPo4wGoEfy30HV8VK6F3Gd4-H--Nlbop38pvJ0hRqOV3KZHK40_KV0uEw2HtdWckNqF5DM1XagizBvoDAQ4FeMGORJglG-En8fi1SfhqgwF4AU-CWK54NW), [9to5google.com](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQGj0Sdf_v16RRPtiOUn1Zt7gNagu-_Uc0XS9Aed1hIQGiLhVLqBjnIIK_HvAvbt0MOTNOp4mOLjHl2hzM5n8ePBf4q6jMHWJ8Ga1Y6J6exlnLmDJJQwRgDxNO6Z9eXwmwVLX0JcjvGYXsKUYfjYHFg691ZhGBA=), [r/fitbit](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQEqplnLf69V8xExbZoKUS0jo9zkL3IzjHFWuXTCsHOZXDuv8JZONHvcjXM7AtDHn6S1X-cRiDZZE56RuSkSwzwOnWFKPQeBMStsKWGlgfqn4BWaKoaXNPEAtLfE0gk0HJuuOElHZtrdC7LXK5QXqkYosZBX2Z1ZOFnofmW8CN7muHci0O3N8-a7zn3nt18ECSBdXIqHA==) |
| **Lose It!** | Removed the bottom `+` quick-add FAB to reduce visual weight; relies on inline meal/water-glass/exercise rows on Log tab. | **Cautionary lesson:** removing the global quick-add frustrated repeat users. | [r/LoseitApp](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQET5UYK_IjOnkpvNZ3qcHg7uFHFBq20MtKPmORP5PgteWyEhNtIztoHfNmO_NLXh2ipryKDOMjgLgICYZQC-ro1p9rACppO-5AbOmiqtrsagCDzrayn5QXu2aUzJns8xPu_coGkb8Lsl7g-rXTRnMoUh9OSEduPLJdM8twwcMYjfEhWWdaho-Gy_SmPAAkyz5rHeHnOMXX7H7Y=), [zendesk.com](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQFwcgxp96zoBijIwft48rKFEmFFmjA5wPFgmqBMJmESzK5Konhb8os-X-Sdu9kZcKmqvayMWBajH3Iwv8FsWL4cTVB49lkEI60ai33Q7mBjmLpYgbQ6K3KV2ru-clCe3Oj5mkI9gI0PwP4YVFOeULUMA6lyDDRHq74hukADpcQZdXkPY77iVaj44opx) |
| **Samsung Health** | Customizable Home tracker cards + *Quick Add* `+` shortcut + home-screen widgets for steps/sleep/activity. | Mirrors NutriTrack's card summary + future Android widgets. | [sammobile.com](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQEKESFRi9MERXvWvkdfkVwN7BdvfMkFizksCf3qYKEAdIclZ9QCDjN6sPo_XleN0A_DGiOWmCQV8wE0wg1IcjbvHUdPHBbEFFjWcJpKu9PTj8D4K7fPncyZRiHaoQ8Rh_gRPewtnYxvbYkpZsulUyPFZ6-ZYpwIf6m-D9HYxQ20HSKircp3UO6LyO3UJr7l), [samsung.com](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQEcg-yWAxE3E5Q2w3F7hzCo5zQMQUe2oELDU40HLX78B8lABAjEEExepEZPu-4FTXnPS5M-M0jHjNE4utQafAuhMXchzoCxEQaoFQHS7KUOPs4aHZgGZjsc_L9EYD3S3Emu3WWyWiv9witojww==) |

### Chosen Pattern: **Split FAB + Quick-Log Bottom Sheet**

Borrowing Cronometer's customizable drawer and Android's split/floating-toolbar ergonomics ([developer.android.com](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQGhsToklCOCcU7fJ0QBItVZT2bu-aISqBEYQ09_UMHBXaFZb-4TFiRt5_yxSuZdyH8zPDIo5n8fBChtiZz50kaXEv8UD5GsTQOt)), the centered orange action in the floating bottom bar becomes a **paired Split FAB**:

- **Primary left segment (`+`, `52×52 px`):** One-tap `<Link to="/lookup">` (`aria-label="Track food"`). Zero extra taps compared to today.
- **Secondary right segment (`⌃`, `48×52 px`):** Opens an accessible `Quick log` bottom sheet (`role="dialog"`, `aria-modal="true"`) containing 5 thumb-friendly rows (`≥ 52 px` tall): **Log water** *(Existing API)*, **Log weight** *(Existing API)*, **Log sleep** *(Preview)*, **Log steps** *(Preview)*, and **Log mood** *(Preview)*. Every action sits **2 taps** from anywhere. Each row supports instant mock confirmation **and** an `Open` link to its domain page.
- **No hidden long-press dependency:** Both segments are visible, focusable, keyboard-accessible controls.
- **Safe-area & preview isolation:** Implemented strictly as a preview-only component (`PreviewQuickAddDock.tsx`) with `env(safe-area-inset-bottom)` clearance; production `AppNavigation.tsx` is untouched until backend endpoints ship.
- **Future customization (borrowed from Cronometer):** Let users reorder/hide drawer actions in Settings once wearable sync automatically populates steps or sleep.

### Quick Add Accessibility Notes
- Explicit accessible names on both halves (`"Track food"` and `"More logging options"` with `aria-haspopup="dialog"` and `aria-expanded`).
- `Escape` key and backdrop click dismiss the sheet; focus moves to `Close` on open.
- Touch targets meet/exceed **48 px** (`52×52` primary FAB, `48×52` drawer trigger, `52 px` row height, `48×56` `Open` links).
- No color-only cues: every row pairs a domain icon + tinted background with text label and `Existing API` / `Preview` text badge.
- Confirmation feedback uses `role="status"` (`aria-live="polite"`).

---

## 4. Screen-by-Screen Spec

| Route (Preview) | Layout & Sections | Dominant Metric | Chart Primitives Reused / Added | Removed / Moved from `/today` |
| --- | --- | --- | --- | --- |
| **`/today`** (`/preview/dashboard`) | Slim `Preview data` banner → tight greeting header → 7-day strip → **Nutrition** hero card (`CalorieHeroRing` + inline macro chips `P/C/F left`) → **Health** compact row (steps + mini ring + secondary line `active · water · weight`) → **Sleep** compact row (duration + quality ring + `Bed/Wake · label`) + `PreviewQuickAddDock` | Calories left (`kcal`), Steps (`steps`), Sleep duration (`h m`) — one per domain | `CalorieHeroRing`, `MacroMiniRing` (`health`, `sleep`) | **Removed:** full 3 macro cards, 4 Health metric tiles, `SleepStagesBar`, Vitamins card, Minerals card, Weight trend chart, domain filter pills |
| **`/health`** *(future)* (`/preview/health`) | Day strip → **Steps** hero card + `RangeBandBar` → **Daily health grid** (Active min, Water *[API]*, Weight *[API]*, BMI) → **30-day Weight trend** → **Optional biometrics** (RHR, HRV, Mood/Energy + 7-day sparklines) + `PreviewQuickAddDock` | Steps (`9,420 / 10,000`) | `MacroMiniRing`, `RangeBandBar`, `MetricCard`, `WeightTrendChart`, `Sparkline` | Houses Weight trend chart & detailed activity/hydration metrics moved off `/today` |
| **`/sleep`** *(future)* (`/preview/sleep`) | 7-night strip → duration hero + quality ring + bedtime/wake chips → **Sleep stages** card → Time in bed / 7-night avg / Sleep debt grid → **Consistency** `RangeBandBar` → **7-night trends** sparklines → recovery note + `PreviewQuickAddDock` | Sleep duration (`7h 42m`) + quality score (`84 · Good`) | `MacroMiniRing`, `SleepStagesBar`, `RangeBandBar`, `MetricCard`, `Sparkline` | Houses `SleepStagesBar`, sleep debt, and 7-night trends moved off `/today` |
| **`/diary`** *(existing)* | Unchanged food timeline (Phase 4 planned). | Meal calories & macro chips | Existing `StackedFoodBars`, `MicroProgressGrid`, `Sparkline` | Existing API only |
| **`/analytics`** *(existing)* | Unchanged nutrition analytics (Phase 5 planned). Holds 30-day Vitamin & Mineral trends and Weight trend. | 30-day trend per domain | Existing `WeightTrendChart`, `SharedMicronutrientTrendChart`, `SlimMacroBar` | Linked from Nutrition `Details` on `/today` |
| **`/settings`** *(existing)* | Unchanged calm utility hub (Phase 6 polish). Future: `Wellness targets` + quick-add drawer customization. | N/A | Card list rows | Existing API only |

---

## 5. Color, Icon & Tone Extensions

All domain accents sit on the **same light off-white canvas (`--canvas: #f3f4f6`) and white elevated cards (`--card: #ffffff`)**. Darker shades are used for text labels to satisfy WCAG AA contrast (`≥ 4.5:1`).

| Domain / Tone | CSS Tokens | Accent / Fill | Accessible Text (on `#fff`) | Icon (`ui/Icons.tsx`) |
| --- | --- | --- | --- | --- |
| Nutrition · Calories *(existing)* | `--macro-calories`, `--accent` | `#f97316` | `#ea580c` / `#171717` | `IconFlame` |
| Nutrition · Protein *(existing)* | `--macro-protein` | `#16a34a` | `#15803d` | `IconLeaf` |
| Nutrition · Carbs *(existing)* | `--macro-carbs` | `#f59e0b` | `#b45309` | — |
| Nutrition · Fat *(existing)* | `--macro-fat` | `#ef4444` | `#b91c1c` | — |
| **Sleep** | `--domain-sleep`, `--domain-sleep-deep`, `--domain-sleep-soft` | `#4f46e5` | `#3730a3` (≈ 8.8:1) | `IconMoon` |
| Sleep stages | `--sleep-deep` / `--sleep-rem` / `--sleep-light` / `--sleep-awake` | `#3730a3` / `#6366f1` / `#93c5fd` / `#cbd5e1` | Always paired with name + duration + `%` | — |
| **Health** | `--domain-health`, `--domain-health-deep`, `--domain-health-soft` | `#0284c7` | `#0369a1` (≈ 5.9:1) | `IconFootsteps`, `IconHeart` |
| **Hydration** | `--domain-hydration`, `--domain-hydration-deep`, `--domain-hydration-soft` | `#0891b2` | `#0e7490` (≈ 5.4:1) | `IconDroplet` |
| **Activity** | `--domain-activity`, `--domain-activity-deep`, `--domain-activity-soft` | `#0d9488` | `#0f766e` (≈ 5.4:1) | `IconBolt` |

---

## 6. Assumptions & Open Questions

### Assumptions
- Sleep is attributed to the **wake-up date** (e.g., `23:18` Jul 21 → `07:00` Jul 22 counts under Jul 22).
- Preview targets: `8h 00m` (`480 min`) sleep, `10,000` steps, `45` active minutes, `2,500 ml` water.
- Metric units (`kg`, `cm`, `ml`, 24h `HH:mm`). Optional biometrics (RHR, HRV, mood/energy, sleep stages) are never required to log a day.

### Open Questions
1. **Manual vs. synced logging:** Will v1 rely on manual entry or Android Health Connect / wearable sync early? If wearable-synced, steps and sleep could default to read-only in the quick-log sheet (Cronometer-style customization).
2. **Backend ownership:** Should sleep/steps/mood live in `diary-service` alongside water logs, or in a new `wellness-service`?
3. **Production promotion of the Split FAB:** Should we adopt the Split FAB in `AppNavigation.tsx` once water/weight quick-log endpoints are wired (even before sleep/steps ship), or wait until all 3 domains exist?
4. **Mobile tab labels:** Rename `Dashboard` → `Today` and `Analytics` → `Insights` globally when promoting the redesign?
