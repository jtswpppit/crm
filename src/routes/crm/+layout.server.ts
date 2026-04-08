import { redirect } from '@sveltejs/kit';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals }) => {
	if (!locals.user) throw redirect(302, '/login');
	if (!['admin', 'supervisor', 'sales'].includes(locals.user.role)) throw redirect(302, '/app');
	return { user: locals.user };
};
