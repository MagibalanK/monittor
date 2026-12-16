import { describe, expect, it } from 'vitest';
import { requireOwnedRecordTargets } from './ownership';
import { createFakeExecutor } from './testUtils';

describe('record ownership pre-check', () => {
	it('scopes the foreign-record lookup to the target schedule ids', async () => {
		const fake = createFakeExecutor();
		await requireOwnedRecordTargets(
			'user-1',
			[{ scheduleId: 'schedule-target', date: '2026-11-26' }],
			fake.executor
		);

		const params = fake.selectWheres.flatMap((where) => fake.params(where));
		expect(params).toContain('schedule-target');
	});
});
