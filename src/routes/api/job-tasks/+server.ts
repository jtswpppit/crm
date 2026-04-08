import { json, error } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import { eq } from 'drizzle-orm';
import { db } from '$lib/db/index';
import { jobTasks } from '$lib/db/schema';
import { reverseGeocode } from '$lib/geo';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	const body = await request.json();
	const { checkinId, taskId, quantity, notes, lat, lng, accuracy, projectId, completedAt } = body as {
		checkinId: string;
		taskId: string;
		quantity?: number;
		notes?: string;
		lat?: number;
		lng?: number;
		accuracy?: number;
		projectId?: string | null;
		completedAt?: string;
	};

	if (!checkinId || !taskId) throw error(400, 'checkinId and taskId required');

	let locationName: string | null = null;
	let address: string | null = null;

	if (lat != null && lng != null) {
		const geo = await reverseGeocode(lat, lng, env.MAPBOX_TOKEN);
		if (geo) {
			locationName = geo.locationName;
			address = geo.address;
		}
	}

	const [inserted] = await db
		.insert(jobTasks)
		.values({
			checkinId,
			taskId,
			projectId: projectId ?? null,
			quantity: quantity ?? null,
			notes: notes ?? null,
			lat: lat ?? null,
			lng: lng ?? null,
			accuracy: accuracy ?? null,
			locationName,
			address,
			completedAt: completedAt ? new Date(completedAt) : new Date()
		})
		.returning();

	return json({ jobTask: inserted });
};

export const PATCH: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	const { jobTaskId, notes } = await request.json() as { jobTaskId: string; notes: string };
	if (!jobTaskId) throw error(400, 'jobTaskId required');

	const [updated] = await db
		.update(jobTasks)
		.set({ notes: notes ?? null })
		.where(eq(jobTasks.id, jobTaskId))
		.returning();

	return json({ jobTask: updated });
};

export const DELETE: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	const { jobTaskId } = await request.json() as { jobTaskId: string };
	if (!jobTaskId) throw error(400, 'jobTaskId required');

	await db.delete(jobTasks).where(eq(jobTasks.id, jobTaskId));

	return json({ ok: true });
};
