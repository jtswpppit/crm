import { json, error } from '@sveltejs/kit';
import { db } from '$lib/db/index';
import { jobNotes } from '$lib/db/schema';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	const body = await request.json();
	const { checkinId, notes } = body as {
		checkinId: string;
		notes: string;
	};

	if (!checkinId) throw error(400, 'checkinId required');

	const [note] = await db
		.insert(jobNotes)
		.values({ checkinId, generalNotes: notes ?? null })
		.returning();

	return json({ note });
};
