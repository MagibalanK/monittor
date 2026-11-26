import { describe, expect, it, vi } from 'vitest';
import type { AuthUser } from '$lib/types';

vi.mock('$lib/server/history', async () => {
	const { forbidden } = await import('$lib/server/writes/errors');
	const fail = () => Promise.reject(forbidden('foreign target'));
	return {
		recordActivityLog: vi.fn(fail),
		applyHistoryStep: vi.fn(fail),
		undoAllTodayChanges: vi.fn(fail)
	};
});

import { DELETE, POST, PUT } from './+server';

const user = { id: 'user-1' } as AuthUser;
const activity = { id: 'activity-1', type: 'ATTENDANCE' } as never;
const request = (body: unknown) =>
	({ json: async () => body }) as Parameters<typeof POST>[0]['request'];

describe('history write error mapping', () => {
	it('maps typed write failures to HTTP errors at the history seam', async () => {
		await expect(
			POST({ locals: { user }, request: request({ activity }) } as never)
		).rejects.toMatchObject({ status: 403 });
		await expect(
			PUT({ locals: { user }, request: request({ activity, direction: 'undo' }) } as never)
		).rejects.toMatchObject({ status: 403 });
		await expect(
			DELETE({ locals: { user }, request: request({}) } as never)
		).rejects.toMatchObject({ status: 403 });
	});
});
