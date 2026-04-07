import { and, desc, eq, isNull } from 'drizzle-orm';
import { error } from '@sveltejs/kit';
import { db } from '$lib/db/index';
import { companies, projects, tasks, checkins, checkouts, jobNotes, jobTasks } from '$lib/db/schema';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
	const [project] = await db
		.select({
			id: projects.id,
			companyId: projects.companyId,
			projectName: projects.projectName,
			clientName: companies.name,
			address: projects.address,
			lat: projects.lat,
			lng: projects.lng,
			status: projects.status,
			createdAt: projects.createdAt
		})
		.from(projects)
		.innerJoin(companies, eq(companies.id, projects.companyId))
		.where(eq(projects.id, params.projectId))
		.limit(1);

	if (!project) throw error(404, 'Project not found');

	const [allTasks, allProjects, [activeCheckin]] = await Promise.all([
		db.select().from(tasks),
		db.select({
				id: projects.id,
				clientName: companies.name,
				projectName: projects.projectName
			})
			.from(projects)
			.innerJoin(companies, eq(companies.id, projects.companyId))
			.where(eq(projects.status, 'active'))
			.orderBy(companies.name, projects.projectName),
		// Find an open check-in for this user+project (no checkout yet)
		db.select({ checkin: checkins })
			.from(checkins)
			.leftJoin(checkouts, eq(checkouts.checkinId, checkins.id))
			.where(and(
				eq(checkins.userId, locals.user!.id),
				eq(checkins.projectId, params.projectId),
				isNull(checkouts.id)
			))
			.orderBy(desc(checkins.timestamp))
			.limit(1)
	]);

	// Also restore saved notes + tasks if there's an active check-in
	let activeNotes: string | null = null;
	let activeTasks: { taskId: string; jobTaskId: string; quantity: number | null; notes: string | null; locationName: string | null; completedAt: string | null; projectId: string | null }[] = [];

	if (activeCheckin) {
		const [notesRow, taskRows] = await Promise.all([
			db.select().from(jobNotes).where(eq(jobNotes.checkinId, activeCheckin.checkin.id)).limit(1),
			db.select({
				taskId: jobTasks.taskId,
				jobTaskId: jobTasks.id,
				quantity: jobTasks.quantity,
				notes: jobTasks.notes,
				locationName: jobTasks.locationName,
				completedAt: jobTasks.completedAt,
				projectId: jobTasks.projectId
			}).from(jobTasks).where(eq(jobTasks.checkinId, activeCheckin.checkin.id))
		]);
		activeNotes = notesRow[0]?.generalNotes ?? null;
		activeTasks = taskRows.map(t => ({
			...t,
			notes: t.notes ?? null,
			completedAt: t.completedAt?.toISOString() ?? null,
			projectId: t.projectId ?? null
		}));
	}

	return {
		user: locals.user!,
		project,
		tasks: allTasks,
		allProjects,
		activeCheckin: activeCheckin?.checkin ?? null,
		activeNotes,
		activeTasks,
		activeStartMiles: activeCheckin?.checkin.startMiles ?? null,
		activeEndMiles: activeCheckin?.checkin.endMiles ?? null
	};
};
