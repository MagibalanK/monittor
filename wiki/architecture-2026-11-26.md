# Architecture review — 2026-11-26

On 2026-11-26 a fresh-context explorer walked the whole `src/` tree of this repo (no git history, no `GLOSSARY.md`, no ADRs at that date) and reported seven deepening opportunities. Source: `/tmp/opencode/architecture-findings-2026-11-26.md` (subagent session `ses_de98e675affeU9tk3OnPKpxL6i`).

## Candidates

| Candidate | Strength | Durable claim |
| --- | --- | --- |
| One activity applier, two implementations | Strong | Undo/redo is interpreted by two state machines on opposite sides of the client/server seam; neither can be deleted without breaking behaviour. |
| `DashboardPayload` ships derived data | Strong | Five payload fields are recomputed by the page module and never read; the loader call is a pass-through with no leverage. |
| Active-semester resolution duplicated | Strong | Four modules implement the same invariant with different tie-breaks, so deletion of any one copy silently diverges paths. |
| `+server.ts` modules are shallow shells | Strong | Auth, date validation and raw Drizzle writes repeat in every handler; the transport/persistence seam sits inside each handler. |
| Preferences defaults and hydration scattered | Worth exploring | Defaults, clamps and two identical hydration calls live in separate modules; one copy can be deleted with no effect. |
| Runtime DDL inside the auth module | Worth exploring | `ensureUserSettingsColumns()` pushes a call-order invariant onto three callers and mixes migration into session/OAuth concerns. |
| Forecast invariants left in the caller | Worth exploring | The tested pure function omits clamping and projection stitching, so tests pass while the real path can produce invalid output. |

The visual report for this review is generated on demand into the OS temp directory; it is not stored in the repo.

## 2026-11-26 — Decisions from the grilling on the canonical Activity applier

On 2026-11-26 the user accepted all recommendations in two rounds:

- One shared implementation defines what an Activity does; the server is authoritative for persistence and the client applies locally for immediate feedback.
- The canonical module works over one normalized in-memory state; client and server adapters translate at their seams.
- The canonical behaviour is the data-preserving union of the two divergent implementations: restore dropped records on course appearance, soft-delete only enumerated records on COMP removal, soft-delete schedules absent after course update, scope all writes by user, leave UI-only selection clearing in the client adapter.
- A failed server step inverts the local apply, restores the stack and surfaces the error through `saveStatus`.
- First cut covers all 11 Activity variants in one module, with adapters switched over one variant group at a time.
- Undo/redo stack membership and the server `undone` flag stay outside the module; undo-today replays canonical applies in reverse order rather than replacing state from a server snapshot.
- The module is named **Activities**; `GLOSSARY.md` was created on 2026-11-26 with **Activity**, **Semester**, **Course**, **Schedule** and **Attendance**.
- Round 3 settled the normalized state (semesters, activeSemesterId, courses, records; userId separate), the adapter contract (`load()` / `commit(nextState)`), loud validation of unknown types and invalid ids, and tests at the canonical interface (11 variants × both directions) plus one translation test per adapter. `saveStatus` tests stay.

On 2026-11-26 the grilling frontier was empty and the user confirmed a shared understanding for the canonical Activity applier. No implementation was authorised at that point.

## 2026-11-26 — Decisions from the grilling on Dashboard derivation

On 2026-11-26 the user accepted every recommendation across two rounds:

- The server stops calling `computeDashboardView` and returns only raw state; the page module becomes its sole caller.
- `activeSemester` shrinks to `activeSemesterId` in the payload; `weekMondayIso` stays as the normalized initial anchor from `?week`.
- The derivation stays pure: state, preferences and today's date are arguments, not store or clock reads.
- The single derivation call keeps returning the whole view; it is not split per view.
- The preference store is the sole input at derivation time; the DB value only hydrates it.
- Calendar-invalid date parameters are rejected at the load seam with a 400.
- Active-semester resolution and persistence remain server-side; candidate 3 is a separate pass.
- Engine tests stay at the module interface; one new test pins the narrowed loader shape; no tests of removed payload assembly.
- `GLOSSARY.md` gained **Dashboard** on 2026-11-26.

On 2026-11-26 this grilling frontier was also empty. No implementation was authorised at that point.

## 2026-11-26 — Implementation and review

On 2026-11-26 the user asked for implementation. Two fresh-context subagents implemented the candidates sequentially (Activities first, then Dashboard), using TDD. A fresh review against the pre-change baseline (`/tmp/opencode/baseline-src-20261126`) found one blocker — unscoped conflict upserts in the server adapter allowed cross-user writes — plus six should-fix/minor findings. A fix agent resolved all seven with regression tests. Three subsequent focused reviews found and fixed successive cache issues: stale empty cache on switch during an in-flight fetch, local-edit loss on that switch, and no retry after a failed fetch. The final guard keeps a local edit authoritative when a fetch that it superseded later fails.

As of 2026-11-26: `npm run check` → 0 errors, 9 pre-existing a11y warnings; `npm test` → 9 files / 61 tests; `npm run build` → succeeded. No git repository exists in this project, so changes are uncommitted in the working tree.

Remaining work deliberately left out of scope on 2026-11-26: the unscoped Schedule upsert in `src/routes/api/courses/[id]/+server.ts:85–107` belongs to candidate 4 (deepen write modules); undo-today is verified by code path but has no direct unit test.

## 2026-11-26 — Decisions from the grilling on write modules

On 2026-11-26 the user accepted every recommendation across three rounds:

- Four write modules — Attendance, Course, Schedule and Semester — become the sole owner of writes to those tables; the Activities server adapter delegates to them for undo/redo instead of keeping a second copy of the SQL.
- Preferences, account, history and the DDL concern stay out of scope.
- Write modules own the ownership guard, payload validation, soft-delete timestamps, threshold normalization, DTO conversion and transactions; each `+server.ts` only maps HTTP to a method and the result to a response. They throw typed not-found/forbidden/invalid errors, mapped to HTTP status at the transport seam.
- `SemesterWrites` owns the canonical server-side active-Semester rule (non-deleted, `desc(startDate), desc(createdAt)`, persisted); loaders and route handlers call it. The client-side duplicate remains candidate 3. `GLOSSARY.md` gained **Active Semester** on 2026-11-26.
- All write modules use `isValidIsoDate`; AD_HOC `specificDate` must lie inside its Semester and reschedules require `sourceDate != targetDate`. The unscoped Schedule upsert is fixed here with a foreign-target precheck and owned-course scoping.
- All multi-write operations, including Semester create/update/delete, run in one transaction. Deleting a Course soft-deletes its Schedules and Attendance records. Optional times use `??`; invalid weekdays keep being silently filtered.
- Write modules expose small per-domain upsert/soft-delete methods; the Activities module keeps the state diff and validation order. The reschedule response contract is aligned; the preferences mismatch stays with candidate 5.
- Tests target write-module interfaces with a fake DB executor, covering ownership, validation, soft deletes and transactions; route adapters are tested only where HTTP mapping is non-trivial.

On 2026-11-26 this grilling frontier was empty and the user confirmed a shared understanding. No implementation was authorised at that point.

## 2026-11-26 — Decisions from the grilling on Preferences

On 2026-11-26 the user accepted every recommendation across three rounds:

- One Preferences module owns defaults, patch validation, row-to-DTO conversion and hydration. The store, `toAuthUser`, the PATCH route and its response DTO all call it instead of restating the seven fields. It also owns the threshold clamp, overriding the candidate-4 decision that gave it to `CourseWrites`; Course writes call the shared rule.
- Hydration happens once, in the root layout's `$effect`; the page's setup-time duplicate is removed. Unauthenticated users still get theme and background from storage.
- The core is pure: DOM theme, standalone store syncing and localStorage writes live in the client hydration adapter. `themeMode` and `backgroundStyle` become derived views of `userPreferences` so components keep their subscriptions but there is one source of truth.
- Reads normalize unknown enum values to defaults; writes reject invalid provided enums with a 400. The PATCH response is always `{ok: true}` — the returned preferences object has no consumer.
- Preference edits stay optimistic but revert the store and surface the error through `saveStatus` when persistence fails, matching the Activities decision. UI clamps call the module rule.
- The DDL call stays in the PATCH route for candidate 6; the SSR pre-hydration script stays in `app.html`, with its meta tag fed by module-normalized user data. `AttendanceDonut` reads `launchOverviewView` from the store, not `data.user`.
- Tests target the pure module (defaults, patch parsing, row conversion) plus one hydration-adapter test for DOM/localStorage sync; no component tests. `GLOSSARY.md` gained **Preferences** on 2026-11-26.

On 2026-11-26 this grilling frontier was empty and the user confirmed a shared understanding. No implementation was authorised at that point.

## 2026-11-26 — Decisions from the grilling on DDL in auth

On 2026-11-26 the user accepted every recommendation across three rounds:

- The three preference columns missing from migration 0000 are added by a generated Drizzle migration (`npm run db:generate`, including snapshot and journal); runtime `ALTER TABLE` is deleted entirely. No runtime schema mutation or DB `ready()` safety net remains — migration is the single mechanism.
- A `db:migrate` script is added and documented in the README; `db:push` stays the primary documented setup path.
- `auth.ts` keeps only session and OAuth concerns and drops its `sql` import; the preferences PATCH route keeps validation but loses its DDL call. Candidates 4 and 5 stay untouched.
- Any remaining schema-setup failure is rethrown rather than swallowed, so a request never continues against a missing column.
- Tests assert no module issues DDL at runtime (fake DB executor with an `execute` spy) and that the generated migration declares the three columns.

On 2026-11-26 this grilling frontier was empty and the user confirmed a shared understanding. No implementation was authorised at that point.

## 2026-11-26 — Decisions from the grilling on Forecast

On 2026-11-26 the user accepted every recommendation across two rounds:

- One Forecast module owns simulation clamping, OD timeline re-derivation, the projection, stitching onto the last real point and projected stats. `CourseDetailModal` supplies inputs and keeps SVG geometry and polyline strings as rendering.
- The ignored `baseTimeline` parameter and its `void` statement are deleted. The module is pure: course, simulation values, `excludeWeekends` and threshold arrive as arguments; no component or store reads.
- The module clamps simulation values and derives upcoming deltas; the component's clamping `$effect` and button clamps are removed, with `min`/`max` kept as UI hints. Non-finite values clamp to the saved baseline.
- The component computes `effectiveIncludeOd` (the OD toggle applies only in Forecast Mode) and passes it as one boolean. The module calls the existing `computeCourseStats` and `buildCumulativeTimeline` instead of duplicating their rules.
- Forecast points keep synthetic `date: 'forecast-N'` / `label: '+N'`; empty data yields empty points and zeroed stats.
- Tests are table-driven at the Forecast interface — clamping boundaries, OD re-derivation, stitching onto a non-empty base timeline, empty data, weekend rules — existing calculation tests are kept, and the vestigial-argument test is updated to the new signature. `GLOSSARY.md` gained **Forecast** on 2026-11-26.

On 2026-11-26 this grilling frontier was empty and the user confirmed a shared understanding. No implementation was authorised at that point.

## 2026-11-26 — Decisions from the grilling on active-Semester resolution

On 2026-11-26 the user accepted every recommendation across two rounds:

- The server is the sole resolver: the client stops computing a fallback and receives the resolved `activeSemesterId` from the load and from every Semester mutation response. `SemesterDTO` stays without `createdAt`, so the client cannot reproduce the tie-break.
- `prev/nextActiveSemesterId` remain in Activity payloads as recorded history for undo/redo; the initial delete/create/activate uses the server-resolved id.
- The Activities server adapter's load path calls a pure `resolve` from `SemesterWrites`; the persisting `ensureActive` remains for writes. Undo/redo therefore starts from a valid active Semester without read paths writing.
- Semester create/activate/delete responses all become `{ok: true, activeSemesterId}`. The page applies optimistic state but treats the active id as provisional, reconciles it from the response, and records the resolved id in the Activity payload.
- The raw `activeSemesterId = null` reset in account deletion stays; it is teardown, not resolution.
- Tests cover the pure/persisting split in `SemesterWrites`, the Activities load path using the resolved id, and client reconciliation of a mutation response; no component test suite.

On 2026-11-26 this grilling frontier was empty and the user confirmed a shared understanding.

## 2026-11-26 — Candidates 3–7 implemented and reviewed (supersedes the earlier test count)

On 2026-11-26 five fresh-context agents implemented candidates 5 (Preferences), 6 (DDL/migration), 4 (write modules), 7 (Forecast) and 3 (active-Semester resolution), in dependency order, using TDD. Two fresh reviewers then checked the full batch against `/tmp/opencode/baseline-candidates3-7-20261126`. One should-fix from the server review was fixed inline with a load-bearing regression test: the foreign-record pre-check had lost its schedule-id filter (`src/lib/server/writes/ownership.ts`). The other — typed write errors unmapped on the history route — was fixed with `try/catch` + `mapWriteError` in `src/routes/api/history/+server.ts`, also with a regression test. A final verifier mutation-tested both fixes and found no regressions.

As of 2026-11-26: `npm run check` → 0 errors, 9 pre-existing a11y warnings; `npm test` → 20 files / 145 tests; `npm run build` → succeeded. No git repository exists, so all changes are uncommitted in the working tree.

Known, deliberately deferred on 2026-11-26: no direct unit test for undo-today replay; `simTotal` has no upper clamp in the Forecast module (UI `max` hint only, pre-existing); the `activityLogs` conflict upsert in `src/lib/server/history.ts` still lacks a user predicate and is outside the four-table write-module scope.

Related: [decisions.md](decisions.md), [index.md](index.md).
