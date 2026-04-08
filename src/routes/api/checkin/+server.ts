import { json, error } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { env } from '$env/dynamic/private';
import { db } from '$lib/db/index';
import { checkins } from '$lib/db/schema';
import { reverseGeocode } from '$lib/geo';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	const body = await request.json();
	const { projectId, lat, lng, accuracy, timestamp } = body;

	if (!projectId) throw error(400, 'projectId required');

	const geo = lat != null && lng != null ? await reverseGeocode(lat, lng, env.MAPBOX_TOKEN) : null;
	const checkinTime = timestamp ? new Date(timestamp) : new Date();

	const [checkin] = await db
		.insert(checkins)
		.values({
			userId: locals.user.id,
			projectId,
			timestamp: checkinTime,
			lat: lat ?? null,
			lng: lng ?? null,
			accuracy: accuracy ?? null,
			locationName: geo?.locationName ?? null,
			address: geo?.address ?? null,
			city: geo?.city ?? null,
			state: geo?.state ?? null,
			syncedAt: new Date()
		})
		.returning();

	return json({ checkin });
};

export const PATCH: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	const { checkinId, startMiles, endMiles } = await request.json() as {
		checkinId: string;
		startMiles?: number | null;
		endMiles?: number | null;
	};
	if (!checkinId) throw error(400, 'checkinId required');

	const updates: Record<string, number | null> = {};
	if (startMiles !== undefined) updates.startMiles = startMiles ?? null;
	if (endMiles !== undefined) updates.endMiles = endMiles ?? null;

	const [updated] = await db
		.update(checkins)
		.set(updates)
		.where(eq(checkins.id, checkinId))
		.returning();

	return json({ checkin: updated });
};
