import { json } from '@sveltejs/kit';
import { db } from '$lib/db/index';
import { tasks } from '$lib/db/schema';
import { asc } from 'drizzle-orm';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.user || locals.user.role !== 'admin') {
		return json({ error: 'Forbidden' }, { status: 403 });
	}
	const all = await db.select().from(tasks).orderBy(asc(tasks.name));
	return json(all);
};

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.user || locals.user.role !== 'admin') {
		return json({ error: 'Forbidden' }, { status: 403 });
	}
	const { name, requiresQuantity, unitLabel } = await request.json() as {
		name: string;
		requiresQuantity?: boolean;
		unitLabel?: string | null;
	};
	if (!name?.trim()) return json({ error: 'name required' }, { status: 400 });

	const [inserted] = await db.insert(tasks).values({
		name: name.trim(),
		requiresQuantity: requiresQuantity ?? false,
		unitLabel: unitLabel?.trim() || null,
		rate: null
	}).returning();

	return json({ task: inserted }, { status: 201 });
};
