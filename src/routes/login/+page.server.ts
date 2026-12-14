import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	if (locals.user) {
		throw redirect(302, '/');
	}

	return {
		dbConfigured: locals.dbConfigured,
		errorCode: url.searchParams.get('error')
	};
};
