# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Primary users are individuals tracking their own nutrition, vitals, sleep and training in one place. Current install base is a small household (two production accounts, real daily data); the product is planned for public release.

## Product Purpose

An all-in-one health app: track nutrition (food diary against Dutch NEVO food data), vitals (heart rate, resting HR, HRV, SpO2, respiratory rate), sleep (stages), workouts, and water, with AI integration planned. Success means being the single daily home for a person's health data.

## Positioning

One integrated health hub combining nutrition, vitals, sleep, training and (planned) AI guidance — versus separate diet, vitals, and workout apps. AI-assisted insight is the planned differentiator.

## Operating Context

- Phone-first usage; web app wrapped into an Android app via Capacitor.
- Vitals arrive from Android Health Connect (data currently from a RingConn ring): steps, distance, active calories, exercise, sleep stages, heart rate, resting heart rate, HRV, SpO2, respiratory rate.
- Food diary used daily; NL→EN translation for Dutch product names; goals computed from user profile (Mifflin-St Jeor + nutrient reference intakes).
- Google OIDC sign-in; Java 21 Spring Boot microservices behind a gateway; Docker/k8s/Railway deployment.

## Capabilities and Constraints

- Food diary with portion maths (gram/ml/pieces), submissions/moderation, search ranking, and daily summaries.
- Health sync + daily rollups; HRV metric is implemented end-to-end but currently receives no data (device not exporting HRV to Health Connect).
- Workout tracker and recommendation/meal-advice service planned; recommendation-service is currently stubbed (Phase 6).
- Multi-service backend (gateway, auth, user-profile, food-catalog, nutrient-enrichment, nevo, diary, health).
- Undecided: rebrand — the name "NutriTrack" is temporary and a new name is planned but not chosen.

## Brand Commitments

- Current name: NutriTrack (temporary; rebrand planned, new name undecided).
- No confirmed logo or visual assets committed.

## Evidence on Hand

- Two production accounts with real diary and health data (the local stack runs against the ACC copy of the production databases).
- Real tracked health data: steps/distance/calories (Android Health Connect), heart rate, resting HR, SpO2, respiratory rate, sleep (RingConn ring). No HRV rows yet.
- Design docs and app code: `frontend/` (React 19 + TypeScript), `services/` (Java 21 Spring Boot), `docs/` (setup, architecture, deployment notes).

## Product Principles

1. All-in-one: nutrition, vitals, sleep and training live in one app.
2. Phone-first in every surface.
3. Data-backed: prefer real tracked data (Health Connect, NEVO food data) over self-reported.
4. Personal goals drive the numbers shown (computed targets, not generic defaults).

## Accessibility & Inclusion

Omit — none established.
