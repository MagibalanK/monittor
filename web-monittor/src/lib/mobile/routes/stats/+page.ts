import { redirect } from '@sveltejs/kit';
import { fetchMobileStatsApi } from '$lib/api/client';
import { getMobileSessionToken } from '$lib/mobile/platform';
import type {
	SharedSemesterStatsDTO,
	SharedSemesterSummaryOption
} from '$lib/utils/sharedStats';

export const ssr = false;
export const prerender = false;

export const load = ({ url }: { url: URL }) => {
	if (!getMobileSessionToken()) {
		throw redirect(302, '/login');
	}

	const requestedSemesterId = url.searchParams.get('semester');
	return {
		sharedSemesters: [] as SharedSemesterSummaryOption[],
		selectedSemesterId: requestedSemesterId,
		stats: null as SharedSemesterStatsDTO | null,
		statsPromise: fetchMobileStatsApi(requestedSemesterId)
	};
};
