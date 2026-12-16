import { describe, expect, it, vi } from 'vitest';
import type { SemesterDTO } from '$lib/types';
import { createSharedSemesterSync, SYNC_FOCUS_COOLDOWN_MS } from './sharedSemesterSync';

const SEM_1: SemesterDTO = {
	id: 'sem-1',
	name: 'Shared Sem',
	startDate: '2026-08-01',
	endDate: '2026-12-15',
	isShared: true,
	syncVersion: 1
};

const SEM_2: SemesterDTO = {
	id: 'sem-2',
	name: 'Shared Sem 2',
	startDate: '2026-08-01',
	endDate: '2026-12-15',
	isShared: true,
	syncVersion: 4
};

describe('createSharedSemesterSync', () => {
	it('skips checks when disabled, hidden, offline, or saves are pending', async () => {
		const fetchVersion = vi.fn(async () => 2);
		const onVersionChanged = vi.fn(async () => {});
		let enabled = false;
		let visible = true;
		let online = true;
		let pending = 0;

		const sync = createSharedSemesterSync({
			getActiveSemester: () => SEM_1,
			isEnabled: () => enabled,
			getPendingSaveCount: () => pending,
			fetchVersion,
			onVersionChanged,
			onAccessLost: vi.fn(),
			isDocumentVisible: () => visible,
			isOnline: () => online
		});

		await sync.checkNow();
		expect(fetchVersion).not.toHaveBeenCalled();

		enabled = true;
		visible = false;
		await sync.checkNow();
		expect(fetchVersion).not.toHaveBeenCalled();

		visible = true;
		online = false;
		await sync.checkNow();
		expect(fetchVersion).not.toHaveBeenCalled();

		online = true;
		pending = 1;
		await sync.checkNow();
		expect(fetchVersion).not.toHaveBeenCalled();
		expect(onVersionChanged).not.toHaveBeenCalled();
	});

	it('only refreshes when remote syncVersion changes and enforces focus cooldown', async () => {
		let currentTime = 10_000;
		let remoteVersion = 1;
		const fetchVersion = vi.fn(async () => remoteVersion);
		const onVersionChanged = vi.fn(async () => {});

		const sync = createSharedSemesterSync({
			getActiveSemester: () => SEM_1,
			isEnabled: () => true,
			getPendingSaveCount: () => 0,
			fetchVersion,
			onVersionChanged,
			onAccessLost: vi.fn(),
			isDocumentVisible: () => true,
			isOnline: () => true,
			now: () => currentTime
		});

		// Same version -> no full refresh
		await sync.checkNow();
		expect(fetchVersion).toHaveBeenCalledTimes(1);
		expect(onVersionChanged).not.toHaveBeenCalled();

		// Within focus cooldown -> skipped
		currentTime += SYNC_FOCUS_COOLDOWN_MS - 1;
		await sync.checkNow({ respectCooldown: true });
		expect(fetchVersion).toHaveBeenCalledTimes(1);

		// Version changed -> refreshes once and caches new version
		currentTime += 100;
		remoteVersion = 2;
		await sync.checkNow({ respectCooldown: true });
		expect(fetchVersion).toHaveBeenCalledTimes(2);
		expect(onVersionChanged).toHaveBeenCalledTimes(1);
		expect(onVersionChanged).toHaveBeenCalledWith('sem-1', 2);

		// Next poll sees version 2 == cached version 2 -> no refresh
		await sync.checkNow();
		expect(onVersionChanged).toHaveBeenCalledTimes(1);
	});

	it('handles 404 access loss and ignores stale results after switching semesters', async () => {
		let active: SemesterDTO | null = SEM_1;
		const onAccessLost = vi.fn();
		const onVersionChanged = vi.fn(async () => {});
		let resolveFetch!: (v: number) => void;

		const sync = createSharedSemesterSync({
			getActiveSemester: () => active,
			isEnabled: () => true,
			getPendingSaveCount: () => 0,
			fetchVersion: () =>
				new Promise<number>((resolve) => {
					resolveFetch = resolve;
				}),
			onVersionChanged,
			onAccessLost,
			isDocumentVisible: () => true,
			isOnline: () => true
		});

		const pending = sync.checkNow();
		active = SEM_2;
		resolveFetch(99);
		await pending;
		expect(onVersionChanged).not.toHaveBeenCalled();

		const notFoundSync = createSharedSemesterSync({
			getActiveSemester: () => SEM_1,
			isEnabled: () => true,
			getPendingSaveCount: () => 0,
			fetchVersion: async () => {
				throw Object.assign(new Error('Not found'), { status: 404 });
			},
			onVersionChanged,
			onAccessLost,
			isDocumentVisible: () => true,
			isOnline: () => true
		});

		await notFoundSync.checkNow();
		expect(onAccessLost).toHaveBeenCalledWith('sem-1');
	});
});
