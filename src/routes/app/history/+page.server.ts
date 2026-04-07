import { eq, desc } from 'drizzle-orm';
import { db } from '$lib/db/index';
import { companies, checkins, checkouts, projects, jobNotes, jobTasks, tasks } from '$lib/db/schema';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const userId = locals.user!.id;

	const rows = await db
		.select({
			checkinId: checkins.id,
			checkinTime: checkins.timestamp,
			projectName: projects.projectName,
			clientName: companies.name,
			checkoutTime: checkouts.timestamp,
			durationMins: checkouts.durationMins,
			notes: jobNotes.generalNotes,
			taskName: tasks.name,
			taskQuantity: jobTasks.quantity,
			taskNotes: jobTasks.notes,
			taskUnitLabel: tasks.unitLabel,
			taskRequiresQty: tasks.requiresQuantity,
			taskLocationName: jobTasks.locationName,
			taskCompletedAt: jobTasks.completedAt
		})
		.from(checkins)
		.leftJoin(checkouts, eq(checkouts.checkinId, checkins.id))
		.leftJoin(projects, eq(projects.id, checkins.projectId))
		.leftJoin(companies, eq(companies.id, projects.companyId))
		.leftJoin(jobNotes, eq(jobNotes.checkinId, checkins.id))
		.leftJoin(jobTasks, eq(jobTasks.checkinId, checkins.id))
		.leftJoin(tasks, eq(tasks.id, jobTasks.taskId))
		.where(eq(checkins.userId, userId))
		.orderBy(desc(checkins.timestamp));

	const map = new Map<string, {
		checkinId: string;
		checkinTime: Date;
		projectName: string | null;
		clientName: string | null;
		checkoutTime: Date | null;
		durationMins: number | null;
		notes: string | null;
		tasks: {
			name: string;
			quantity: number | null;
			notes: string | null;
			unitLabel: string | null;
			requiresQuantity: boolean;
			locationName: string | null;
			completedAt: string | null;
		}[];
	}>();

	for (const row of rows) {
		if (!map.has(row.checkinId)) {
			map.set(row.checkinId, {
				checkinId: row.checkinId,
				checkinTime: row.checkinTime,
				projectName: row.projectName,
				clientName: row.clientName,
				checkoutTime: row.checkoutTime,
				durationMins: row.durationMins,
				notes: row.notes,
				tasks: []
			});
		}
		if (row.taskName) {
			map.get(row.checkinId)!.tasks.push({
				name: row.taskName,
				quantity: row.taskQuantity,
				notes: row.taskNotes ?? null,
				unitLabel: row.taskUnitLabel,
				requiresQuantity: row.taskRequiresQty ?? false,
				locationName: row.taskLocationName ?? null,
				completedAt: row.taskCompletedAt?.toISOString() ?? null
			});
		}
	}

	return { user: locals.user!, history: [...map.values()] };
};
