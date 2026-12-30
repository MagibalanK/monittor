import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The database is the system boundary. This fake records every direct SQL
 * execution so a runtime schema mutation cannot hide behind a builder chain.
 */
const { execute, db } = vi.hoisted(() => {
	const createdRow = {
		id: 'created-user',
		email: 'student@example.edu',
		name: null,
		avatarUrl: null,
		rollNumber: null,
		department: null,
		googleId: 'g-1',
		dauthId: null,
		excludeWeekends: true,
		defaultThreshold: '75.00',
		defaultOdIsPresent: false,
		compactMode: true,
		launchOverviewView: 'donut',
		themeMode: 'system',
		darkPalette: 'graphite',
		todaySwipeAction: false,
		autoAttendanceEnabled: false,
		autoMarkAbsentOnMiss: true,
		activeSemesterId: null,
		createdAt: new Date('2026-11-26T00:00:00.000Z')
	};
	const execute = vi.fn(async () => []);

	function query() {
		const builder: any = {
			from: () => builder,
			innerJoin: () => builder,
			where: () => builder,
			orderBy: () => builder,
			limit: () => builder,
			set: () => builder,
			values: () => builder,
			onConflictDoUpdate: () => builder,
			returning: () => Promise.resolve([createdRow]),
			then(resolve: (rows: unknown[]) => unknown, reject?: (error: unknown) => unknown) {
				return Promise.resolve([]).then(resolve, reject);
			}
		};
		return builder;
	}

	return {
		execute,
		db: { execute, select: query, insert: query, update: query, delete: query }
	};
});

vi.mock('$lib/server/db', () => ({ getDb: () => db, isDatabaseConfigured: () => true }));
vi.mock('$env/dynamic/private', () => ({ env: {} }));
vi.mock('$env/dynamic/public', () => ({ env: {} }));

import { upsertOAuthUser, validateSessionToken } from '$lib/server/auth';
import * as dbSchema from '$lib/server/db/schema';
import { POST as reportClientSurface } from '../../routes/api/client-surface/+server';
import { PATCH } from '../../routes/api/preferences/+server';

beforeEach(() => {
	execute.mockClear();
});

describe('server modules do not mutate the schema at runtime', () => {
	it('validates a session without issuing DDL', async () => {
		expect(await validateSessionToken('a-session-token')).toBeNull();
		expect(execute).not.toHaveBeenCalled();
	});

	it('upserts an OAuth user without issuing DDL', async () => {
		const row = await upsertOAuthUser({
			provider: 'google',
			providerId: 'g-1',
			email: 'Student@Example.edu'
		});

		expect(row.id).toBe('created-user');
		expect(execute).not.toHaveBeenCalled();
	});

	it('saves Preferences without issuing DDL', async () => {
		const response = await PATCH({
			locals: { user: { id: 'user-1' } },
			request: new Request('http://localhost/api/preferences', {
				method: 'PATCH',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ themeMode: 'dark' })
			})
		} as any);

		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ ok: true });
		expect(execute).not.toHaveBeenCalled();
	});

	it('records client surface telemetry without issuing DDL', async () => {
		const response = await reportClientSurface({
			locals: { user: { id: 'user-1' }, sessionToken: 'session-token' },
			request: new Request('http://localhost/api/client-surface', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ surface: 'standalone', installed: true })
			})
		} as any);

		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ ok: true });
		expect(execute).not.toHaveBeenCalled();
	});
});

describe('generated migration', () => {
	const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
	const journal = JSON.parse(
		readFileSync(path.join(root, 'drizzle/meta/_journal.json'), 'utf8')
	) as { entries: { tag: string }[] };
	const generatedTags = journal.entries.map((entry) => entry.tag).filter((tag) => tag !== '0000_absent_hellion');
	const sql = generatedTags
		.map((tag) => readFileSync(path.join(root, `drizzle/${tag}.sql`), 'utf8'))
		.join('\n');

	it('has a generated migration in the journal', () => {
		expect(generatedTags.length).toBeGreaterThan(0);
		expect(readdirSync(path.join(root, 'drizzle/meta')).some((name) => name.includes('0001_snapshot'))).toBe(
			true
		);
	});

	it.each([
		['launch_overview_view', 'donut'],
		['theme_mode', 'light'],
		['background_style', 'gradient']
	])('declares the %s column on users with its default', (column, defaultValue) => {
		expect(sql).toContain(
			`ALTER TABLE "users" ADD COLUMN "${column}" text DEFAULT '${defaultValue}' NOT NULL;`
		);
	});

	it('updates theme_mode and background_style column defaults', () => {
		expect(sql).toContain(`ALTER TABLE "users" ALTER COLUMN "theme_mode" SET DEFAULT 'system';`);
		expect(sql).toContain(
			`ALTER TABLE "users" ALTER COLUMN "background_style" SET DEFAULT 'plain';`
		);
	});

	it('declares client surface telemetry columns on sessions and users', () => {
		expect(sql).toContain(`ALTER TABLE "sessions" ADD COLUMN "client_surface" text;`);
		expect(sql).toContain(`ALTER TABLE "sessions" ADD COLUMN "last_seen_at" timestamp with time zone;`);
		expect(sql).toContain(`ALTER TABLE "users" ADD COLUMN "last_client_surface" text;`);
		expect(sql).toContain(`ALTER TABLE "users" ADD COLUMN "pwa_installed_at" timestamp with time zone;`);
		expect(sql).toContain(`ALTER TABLE "users" ADD COLUMN "last_seen_at" timestamp with time zone;`);
		expect(sql).toContain(
			`ALTER TABLE "users" ADD COLUMN "today_swipe_action" boolean DEFAULT false NOT NULL;`
		);
		expect(sql).toContain(
			`ALTER TABLE "users" ADD COLUMN "dark_palette" text DEFAULT 'graphite' NOT NULL;`
		);
		expect(sql).toContain(`ALTER TABLE "users" DROP COLUMN "background_style";`);
	});

	it('keeps schema.ts tables and columns in sync with the latest migration snapshot', () => {
		const latestEntry = journal.entries.at(-1);
		expect(latestEntry).toBeDefined();
		const prefix = latestEntry!.tag.split('_')[0];
		const snapshot = JSON.parse(
			readFileSync(path.join(root, `drizzle/meta/${prefix}_snapshot.json`), 'utf8')
		) as { tables: Record<string, { columns: Record<string, unknown> }> };

		const schemaTables = [
			dbSchema.users,
			dbSchema.sessions,
			dbSchema.semesters,
			dbSchema.semesterTimetableImages,
			dbSchema.semesterMembers,
			dbSchema.semesterAdminCourses,
			dbSchema.userCoursePreferences,
			dbSchema.courses,
			dbSchema.classSchedules,
			dbSchema.sharedCancellations,
			dbSchema.attendanceRecords,
			dbSchema.classNotes,
			dbSchema.dayNotes,
			dbSchema.userLocationZones,
			dbSchema.courseLocationZones,
			dbSchema.activityLogs
		];

		for (const table of schemaTables) {
			const config = getTableConfig(table);
			const snapshotTable = snapshot.tables[`public.${config.name}`];
			expect(snapshotTable, `missing table public.${config.name} in ${prefix}_snapshot.json`).toBeDefined();
			for (const column of config.columns) {
				expect(
					snapshotTable.columns[column.name],
					`missing column ${config.name}.${column.name} in ${prefix}_snapshot.json`
				).toBeDefined();
			}
		}
	});
});
