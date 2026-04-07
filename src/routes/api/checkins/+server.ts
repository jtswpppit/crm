import { json, error } from '@sveltejs/kit';
import { desc, eq } from 'drizzle-orm';
import { db } from '$lib/db/index';
import { companies, checkins, checkouts, users, projects, jobNotes, jobTasks, tasks, accountingRecords } from '$lib/db/schema';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.user || locals.user.role !== 'admin') throw error(403, 'Forbidden');

	const rows = await db
		.select({
			checkin: checkins,
			checkout: checkouts,
			user: { id: users.id, name: users.name },
			project: { id: projects.id, clientName: companies.name, projectName: projects.projectName, address: projects.address },
			accounting: accountingRecords
		})
		.from(checkins)
		.leftJoin(checkouts, eq(checkouts.checkinId, checkins.id))
		.innerJoin(users, eq(users.id, checkins.userId))
		.innerJoin(projects, eq(projects.id, checkins.projectId))
		.innerJoin(companies, eq(companies.id, projects.companyId))
		.leftJoin(accountingRecords, eq(accountingRecords.checkinId, checkins.id))
		.orderBy(desc(checkins.timestamp));

	return json({ records: rows });
};

// PATCH to approve/reject a checkin (updates accounting_records status)
export const PATCH: RequestHandler = async ({ request, locals }) => {
	if (!locals.user || locals.user.role !== 'admin') throw error(403, 'Forbidden');

	const body = await request.json();
	const { checkinId, status } = body as { checkinId: string; status: 'pending' | 'synced' | 'failed' };

	if (!checkinId || !status) throw error(400, 'checkinId and status required');

	// Upsert accounting record
	const existing = await db
		.select()
		.from(accountingRecords)
		.where(eq(accountingRecords.checkinId, checkinId))
		.limit(1);

	if (existing.length > 0) {
		const [updated] = await db
			.update(accountingRecords)
			.set({ qbSyncStatus: status })
			.where(eq(accountingRecords.checkinId, checkinId))
			.returning();
		return json({ accounting: updated });
	} else {
		const [created] = await db
			.insert(accountingRecords)
			.values({ checkinId, qbSyncStatus: status })
			.returning();
		return json({ accounting: created });
	}
};
