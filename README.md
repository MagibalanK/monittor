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

## Importing Courses from a Timetable Photo

In a semester with no courses, use **Import from JSON** in Today's Classes (or **Import Courses (JSON)** in the profile menu). The modal contains a copyable AI prompt: upload your timetable photo to any AI chat, send it that prompt, then paste the returned JSON into the modal.

The prompt tells the AI to read the **Course Title** legend rather than the course code: `MAIR12` / "Linear Algebra and Calculus" becomes `LAC`, not `MAIR12`. It also maps the single-letter slots (A–F) through the legend's Slot column, picks a colour and icon, and reads timings from the grid when visible. Blanks, lunch breaks, faculty names and emails are ignored. Anything the AI leaves out is auto-filled.

JSON shape (or a plain array):

```json
{
  "courses": [
    {
      "name": "LAC",
      "color": "#93C5FD",
      "icon": "calculator",
      "threshold": 75,
      "odIsPresent": false,
      "schedules": [{ "day": "MON", "startTime": "09:20", "endTime": "10:10" }]
    }
  ]
}
```

`color` must be one of the app's pastel swatches and `icon` one of its icon keys; both are optional. `day` is `MON`–`SUN` and times are 24-hour `HH:mm`. Markdown fences, HTML entities and escaped brackets from chat UIs are cleaned up automatically. An import is a single undoable activity.

## Verification & Testing
```bash
npm run check
npm test
npm run build
```
