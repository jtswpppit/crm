import { redirect } from '@sveltejs/kit';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { db } from '$lib/db/index';
import { checkins, checkouts } from '$lib/db/schema';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const [activeCheckin] = await db
		.select({ projectId: checkins.projectId })
		.from(checkins)
		.leftJoin(checkouts, eq(checkouts.checkinId, checkins.id))
		.where(and(eq(checkins.userId, locals.user!.id), isNull(checkouts.id)))
		.orderBy(desc(checkins.timestamp))
		.limit(1);

	if (activeCheckin) {
		throw redirect(302, `/app/job/${activeCheckin.projectId}`);
	}

	throw redirect(302, '/app/job/quick');
};
