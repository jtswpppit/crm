import { json, error } from '@sveltejs/kit';
import { db } from '$lib/db/index';
import { qbTokens } from '$lib/db/schema';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals }) => {
	if (!locals.user || locals.user.role !== 'admin') throw error(403, 'Forbidden');
	await db.delete(qbTokens);
	return json({ ok: true });
};
