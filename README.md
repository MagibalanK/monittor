# Monittor — Attendance Tracker

A full-stack SvelteKit + Drizzle ORM + PostgreSQL attendance tracker designed for university & NIT Trichy students, featuring sparse-matrix schedule tracking, dynamic On Duty (OD) calculations, interactive donut-to-bar SVG morphing, swipe-based quick attendance marking, compensation class scheduling, and an interactive bunk & recovery forecasting engine.

## Tech Stack
- **Framework:** SvelteKit 2 + Svelte 5 (Runes)
- **Database & ORM:** PostgreSQL (Neon / Supabase / Self-hosted) + Drizzle ORM
- **Styling:** Tailwind CSS v4 (Neo-Brutalist Soft Pastel / Paper Aesthetic)
- **Icons & Motion:** `lucide-svelte` + `svelte/motion` (`spring`, `tweened`)
- **Authentication:** Google OAuth 2.0 (PKCE) & NIT Trichy DAuth OAuth 2.0

## Setup Instructions

### 1. Environment Variables
Copy `.env.example` to `.env`:

```bash
cp .env.example .env
```

Fill in:
1. **`DATABASE_URL`**: Your PostgreSQL connection string from Neon, Supabase, or local Postgres.
2. **`SESSION_SECRET`**: A random 32+ character string (`openssl rand -hex 32`).
3. **Google OAuth (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`)**:
   - Create an OAuth 2.0 Web Application Client in Google Cloud Console.
   - Add Authorized Redirect URI: `http://localhost:5173/auth/google/callback`
4. **DAuth (`DAUTH_CLIENT_ID`, `DAUTH_CLIENT_SECRET`)**:
   - Register your app on [https://auth.delta.nitt.edu](https://auth.delta.nitt.edu).
   - Set Callback / Redirect URI: `http://localhost:5173/auth/dauth/callback`

### 2. Push PostgreSQL Schema
```bash
npm run db:push
```

`db:push` is the primary setup path. Alternatively, to apply the checked-in Drizzle migrations in `drizzle/` (including the Preferences columns on `users`), run:

```bash
npm run db:migrate
```

Use one of these before starting the app; schema changes are applied by the chosen command, never at request time. If a migration fails, the command exits with an error — fix the cause before continuing.

### 3. Run Development Server
```bash
npm run dev
```

## Verification & Testing
```bash
npm run check
npm test
npm run build
```
