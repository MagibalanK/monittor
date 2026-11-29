import { beforeEach, describe, expect, it, vi } from 'vitest';

const { updateSets, updateTables } = vi.hoisted(() => ({
	updateSets: [] as Record<string, unknown>[],
	updateTables: [] as string[]
}));

vi.mock('$lib/server/db', () => ({
	getDb: () => ({
		update: (table: { [key: symbol]: string }) => {
			const name = Object.getOwnPropertySymbols(table)
				.map((sym) => table[sym])
				.find((val) => typeof val === 'string');
			updateTables.push(String(name ?? 'unknown'));
			return {
				set: (values: Record<string, unknown>) => {
					updateSets.push(values);
					return {
						where: async () => []
					};
				}
			};
		}
	})
}));

vi.mock('$env/dynamic/private', () => ({ env: {} }));
vi.mock('$env/dynamic/public', () => ({ env: {} }));

import { POST } from './+server';

describe('POST /api/client-surface', () => {
	beforeEach(() => {
		updateSets.length = 0;
		updateTables.length = 0;
	});

	it('rejects unauthenticated callers with 401 and invalid payloads with 400', async () => {
		await expect(
			POST({
				locals: { user: null, sessionToken: null, dbConfigured: true },
				request: new Request('http://localhost/api/client-surface', {
					method: 'POST',
					body: JSON.stringify({ surface: 'browser' })
				})
			} as any)
		).rejects.toMatchObject({ status: 401 });

		await expect(
			POST({
				locals: { user: { id: 'u1' }, sessionToken: 'tok', dbConfigured: true },
				request: new Request('http://localhost/api/client-surface', {
					method: 'POST',
					body: JSON.stringify({ surface: 'invalid' })
				})
			} as any)
		).rejects.toMatchObject({ status: 400 });
	});

	it('records standalone install timestamp and updates session surface', async () => {
		const res = await POST({
			locals: { user: { id: 'u1' }, sessionToken: 'session-token-1', dbConfigured: true },
			request: new Request('http://localhost/api/client-surface', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ surface: 'standalone' })
			})
		} as any);

		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ ok: true });
		expect(updateTables).toEqual(['users', 'sessions']);
		expect(updateSets[0]).toMatchObject({ lastClientSurface: 'standalone' });
		expect(updateSets[0]).toHaveProperty('pwaInstalledAt');
		expect(updateSets[1]).toMatchObject({ clientSurface: 'standalone' });
	});

	it('does not set pwaInstalledAt when reporting plain browser usage without installed=true', async () => {
		const res = await POST({
			locals: { user: { id: 'u1' }, sessionToken: 'session-token-1', dbConfigured: true },
			request: new Request('http://localhost/api/client-surface', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ surface: 'browser', installed: false })
			})
		} as any);

		expect(res.status).toBe(200);
		expect(updateSets[0]).toMatchObject({ lastClientSurface: 'browser' });
		expect(updateSets[0]).not.toHaveProperty('pwaInstalledAt');
		expect(updateSets[1]).toMatchObject({ clientSurface: 'browser' });
	});
});
