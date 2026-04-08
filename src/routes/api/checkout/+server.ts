import { json, error } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { env } from '$env/dynamic/private';
import { db } from '$lib/db/index';
import { checkins, checkouts } from '$lib/db/schema';
import { haversineKm, reverseGeocode } from '$lib/geo';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	const body = await request.json();
	const { checkinId, lat, lng, timestamp } = body;

	if (!checkinId) throw error(400, 'checkinId required');

	const [checkin] = await db.select().from(checkins).where(eq(checkins.id, checkinId)).limit(1);
	if (!checkin) throw error(404, 'Check-in not found');

	const now = timestamp ? new Date(timestamp) : new Date();
	const durationMins = (now.getTime() - checkin.timestamp.getTime()) / 1000 / 60;

	let distanceKm: number | null = null;
	if (checkin.lat != null && checkin.lng != null && lat != null && lng != null) {
		distanceKm = haversineKm(checkin.lat, checkin.lng, lat, lng);
	}

	const geo = lat != null && lng != null ? await reverseGeocode(lat, lng, env.MAPBOX_TOKEN) : null;

	const [checkout] = await db
		.insert(checkouts)
		.values({
			checkinId,
			timestamp: now,
			lat: lat ?? null,
			lng: lng ?? null,
			locationName: geo?.locationName ?? null,
			address: geo?.address ?? null,
			city: geo?.city ?? null,
			state: geo?.state ?? null,
			durationMins,
			distanceKm
		})
		.returning();

	return json({ checkout });
};
