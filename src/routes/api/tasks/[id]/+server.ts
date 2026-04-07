import { json } from '@sveltejs/kit';
import { db } from '$lib/db/index';
import { tasks } from '$lib/db/schema';
import { eq } from 'drizzle-orm';
import type { RequestHandler } from './$types';

export const PATCH: RequestHandler = async ({ locals, params, request }) => {
	if (!locals.user || locals.user.role !== 'admin') {
		return json({ error: 'Forbidden' }, { status: 403 });
	}
	const { rate } = await request.json();
	if (typeof rate !== 'number' && rate !== null) {
		return json({ error: 'Invalid rate' }, { status: 400 });
	}
	await db.update(tasks).set({ rate }).where(eq(tasks.id, params.id));
	return json({ ok: true });
};

export const DELETE: RequestHandler = async ({ locals, params }) => {
	if (!locals.user || locals.user.role !== 'admin') {
		return json({ error: 'Forbidden' }, { status: 403 });
	}
	await db.delete(tasks).where(eq(tasks.id, params.id));
	return json({ ok: true });
};
