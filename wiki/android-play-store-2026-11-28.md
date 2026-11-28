# Android APK & Google Play Store Feasibility — 2026-11-28

On 2026-11-28, a research subagent (session `cbaff5d0-1d59-437d-b215-23ffe579164d`) evaluated packaging `moNITTor` for Android and publishing on Google Play against `eedc586` (with local working-tree modifications as of 2026-11-28).

## Findings

- **Server-coupled runtime:** As of `eedc586` + working tree, `moNITTor` uses `@sveltejs/adapter-vercel` (`svelte.config.js`), SSR loaders (`+layout.server.ts`, `+page.server.ts`, `login/+page.server.ts`, `admin/+page.server.ts`), 12 authenticated `/api/*` handlers, PostgreSQL + Drizzle ORM, and server-side OAuth (`Google` PKCE and NIT Trichy `DAuth`) backed by `HttpOnly`, `SameSite=Lax` cookies (`monittor_session`, `monittor_session_cache`, `monittor_oauth_*` in `src/lib/server/auth.ts`). It cannot be exported with `@sveltejs/adapter-static` without either keeping a live backend (and refactoring loaders/cookies/auth) or rewriting persistence/auth locally.
- **Why plain WebView / Capacitor is high-friction:** Google blocks OAuth in embedded WebViews (`disallowed_useragent`), and using external Chrome Custom Tabs isolates the `HttpOnly` `monittor_session` cookie from the WebView jar. `src/hooks.server.ts` only authenticates via cookies and has no deep-link (`monittor://`) or bearer-token handoff.
- **Recommended packaging path — Trusted Web Activity (TWA):** Wrapping the deployed HTTPS Vercel app with a TWA (via Bubblewrap or PWABuilder) runs inside Chrome on the live origin, keeping OAuth, cookies, SSR, and Postgres working with zero auth changes while producing both `.aab` (required by Play Store) and `.apk` (sideloading).
- **Gaps observed in `eedc586` + working tree for TWA / Play Store:**
  - **PWA assets missing:** No `manifest.webmanifest` in `static/`, no `<link rel="manifest">` or `<meta name="theme-color">` in `src/app.html`, no `192x192` / `512x512` / maskable PNG icons (`src/lib/assets/favicon.svg` was still the Svelte logo as of 2026-11-28), no service worker / offline fallback, and no `static/.well-known/assetlinks.json`.
  - **Android 15 (API 35) edge-to-edge insets:** `src/app.html` lacked `viewport-fit=cover` and fixed bars (`TopHeader.svelte`, `UndoRedoBar.svelte`, `SaveStatusPopup.svelte`, `ActivityToast.svelte`) had no `env(safe-area-inset-*)` padding as of 2026-11-28.
  - **Play Console compliance:** In-app account deletion already existed (`DELETE /api/account` in `src/routes/api/account/+server.ts`, wired in `PreferencesModal.svelte` as of 2026-11-28), but public Privacy Policy and web-accessible account-deletion pages were absent, and Google OAuth must be published to Production for Play reviewers (who cannot use NIT Trichy DAuth).

## 2026-11-28 — User requirement: offline-first + manual sync

On 2026-11-28, the user clarified that the Android app must run without internet and sync only when the user chooses. A follow-up research subagent (session `f0a88dc1-e040-483e-b46f-d726f774bee0`) audited `eedc586` + working tree for offline-first feasibility:

- **What already works locally:** `computeDashboardView` (`src/lib/utils/dashboardEngine.ts`), `computeCourseStats` / `buildCumulativeTimeline` / `buildForecastProjection` (`src/lib/utils/calculations.ts`), `projectForecast` (`src/lib/forecast/index.ts`), `parseCourseImport` (`src/lib/utils/courseImport.ts`), `Activities.apply` (`src/lib/activities/index.ts`), and `createClientActivitiesAdapter` already use client-generated `crypto.randomUUID()` IDs and pure client-side calculation.
- **What blocks offline-first & manual sync in `eedc586` + working tree:**
  1. **Immediate server dependency on every mutation:** `createClientActivitiesAdapter` and `createClientPreferencesAdapter` immediately call `enqueueDbSave`, and `applyForward` / `applyStepWithRevert` revert local changes and lock `SaveStatusPopup.svelte` into a fatal refresh error on network failure.
  2. **Partial local storage:** Client state only caches one active semester's `courses`/`records` in memory, stores only 3 of 7 `UserPreferences` in `localStorage`, and clears `history.ts` across browser sessions (so `undoToday` calls `DELETE /api/history`). `+page.server.ts` redirects unauthenticated users to `/login` and computes `todayIso` server-side.
  3. **Sync & tombstone hazards in `schema.ts` / `writes/` / `maintenance.ts`:**
     - `semesters`, `courses`, `class_schedules`, `users`, and `activity_logs` have no `updatedAt` (and `class_schedules` has no `createdAt`); `AttendanceWrites` overwrites client `updatedAt` with server `now`; `recordActivityLog` uses DB `defaultNow()` instead of client action time.
     - `maybePurgeExpiredSoftDeletes` (`src/lib/server/maintenance.ts`) hard-deletes soft-deleted rows older than today (`deletedAt < localDayStart`), which causes offline devices syncing later to miss deletions.
     - Forward write methods (`SemesterWrites.create`, `CourseWrites.create`/`createMany`, `ScheduleWrites.createAdHoc`, `AttendanceWrites.reschedule`) use plain `INSERT` without `ON CONFLICT`, making retry pushes non-idempotent.
     - `SemesterDTO` omits `createdAt`, preventing deterministic offline `SemesterWrites.resolve` tie-breaking.
- **Packaging comparison updated for offline-first:**
  - **Offline PWA + TWA:** Keeps `@sveltejs/adapter-vercel`, `monittor_session` cookies, and Google/DAuth OAuth intact, while a Service Worker serves the cached shell and `+page.svelte` boots from IndexedDB; requires care around offline navigation bypassing `+page.server.ts` redirects and browser storage eviction.
  - **Capacitor + `adapter-static` SPA:** Uses native SQLite (`@capacitor-community/sqlite`) with no eviction and clean offline-first startup, but requires replacing SSR loaders for the app build, adding Custom Tabs + App Links (`monittor://`) + Bearer token auth in `src/hooks.server.ts`, CORS, and keeping a hosted Vercel/Node backend for OAuth and sync.

## Open decisions (awaiting user)

- Container choice for offline-first: Offline PWA + TWA vs. Capacitor + `adapter-static` + SQLite.
- Guest/offline-before-login mode vs. login-required-once-then-offline.
- Conflict resolution rule when offline Android edits meet web/server edits (last-write-wins vs. prompt/keep one side), and whether `sync` is manual-only or also auto-syncs on reconnect.
- Production hosting domain and Play Store vs. sideload APK priority.

Related: [index.md](index.md), [architecture-2026-11-26.md](architecture-2026-11-26.md).
