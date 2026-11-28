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

## Open decisions (awaiting user)

- Packaging path: TWA wrapping the deployed HTTPS site vs. Capacitor/hybrid vs. local-only rewrite.
- Production hosting domain (needed for `assetlinks.json`, OAuth redirect URIs, and Play Store listing).
- App identity, Privacy Policy / support contact details, and whether Play Store distribution vs. direct APK sideloading is the priority.

Related: [index.md](index.md), [architecture-2026-11-26.md](architecture-2026-11-26.md).
