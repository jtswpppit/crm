import { json, error } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import { db } from '$lib/db/index';
import { weeklyReports } from '$lib/db/schema';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals, url }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	const weekStart = url.searchParams.get('weekStart');
	if (!weekStart) throw error(400, 'weekStart required');

	const rows = await db
		.select()
		.from(weeklyReports)
		.where(and(eq(weeklyReports.userId, locals.user.id), eq(weeklyReports.weekStart, weekStart)));

	return json({ rows });
};

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	const { weekStart, entries } = (await request.json()) as {
		weekStart: string;
		entries: { taskId: string; quantity: number }[];
	};

	if (!weekStart || !Array.isArray(entries)) throw error(400, 'weekStart and entries required');

	const now = new Date();
	for (const e of entries) {
		await db
			.insert(weeklyReports)
			.values({
				userId: locals.user.id,
				weekStart,
				taskId: e.taskId,
				quantity: e.quantity,
				submittedAt: now
			})
			.onConflictDoUpdate({
				target: [weeklyReports.userId, weeklyReports.weekStart, weeklyReports.taskId],
				set: { quantity: e.quantity, submittedAt: now }
			});
	}

	return json({ ok: true });
};
