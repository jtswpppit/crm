import { json, error } from '@sveltejs/kit';
import { desc, eq, inArray } from 'drizzle-orm';
import { db } from '$lib/db/index';
import { companies, checkins, checkouts, users, projects, jobNotes, jobTasks, tasks, photos, accountingRecords } from '$lib/db/schema';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.user || locals.user.role !== 'admin') throw error(403, 'Forbidden');

	const todayStart = new Date();
	todayStart.setHours(0, 0, 0, 0);

	const rawRecords = await db
		.select({
			checkin: checkins,
			checkout: checkouts,
			user: { id: users.id, name: users.name },
			project: {
				id: projects.id,
				clientName: companies.name,
				projectName: projects.projectName,
				address: projects.address
			},
			notes: jobNotes,
			accounting: accountingRecords
		})
		.from(checkins)
		.leftJoin(checkouts, eq(checkouts.checkinId, checkins.id))
		.innerJoin(users, eq(users.id, checkins.userId))
		.innerJoin(projects, eq(projects.id, checkins.projectId))
		.innerJoin(companies, eq(companies.id, projects.companyId))
		.leftJoin(jobNotes, eq(jobNotes.checkinId, checkins.id))
		.leftJoin(accountingRecords, eq(accountingRecords.checkinId, checkins.id))
		.orderBy(desc(checkins.timestamp));

	const checkinIds = rawRecords.map(r => r.checkin.id);

	const [taskRows, photoRows] = checkinIds.length > 0 ? await Promise.all([
		db.select({
			checkinId: jobTasks.checkinId,
			taskName: tasks.name,
			quantity: jobTasks.quantity,
			notes: jobTasks.notes,
			unitLabel: tasks.unitLabel,
			requiresQuantity: tasks.requiresQuantity,
			locationName: jobTasks.locationName,
			address: jobTasks.address,
			lat: jobTasks.lat,
			lng: jobTasks.lng,
			completedAt: jobTasks.completedAt
		})
		.from(jobTasks)
		.innerJoin(tasks, eq(tasks.id, jobTasks.taskId))
		.where(inArray(jobTasks.checkinId, checkinIds)),

		db.select({
			checkinId: photos.checkinId,
			filePath: photos.filePath,
			fileSize: photos.fileSize,
			timestamp: photos.timestamp
		})
		.from(photos)
		.where(inArray(photos.checkinId, checkinIds))
	]) : [[], []];

	const tasksByCheckin = taskRows.reduce<Record<string, typeof taskRows>>((acc, t) => {
		(acc[t.checkinId] ??= []).push(t);
		return acc;
	}, {});

	const photosByCheckin = photoRows.reduce<Record<string, typeof photoRows>>((acc, p) => {
		(acc[p.checkinId] ??= []).push(p);
		return acc;
	}, {});

	const records = rawRecords.map(r => ({
		...r,
		tasks: tasksByCheckin[r.checkin.id] ?? [],
		photos: photosByCheckin[r.checkin.id] ?? []
	}));

	const pendingReview = records.filter(r => !r.accounting || r.accounting.qbSyncStatus === 'pending').length;
	const activeStaff = new Set(records.filter(r => r.checkin.timestamp >= todayStart && !r.checkout).map(r => r.user.id)).size;
	const todayMins = records.filter(r => r.checkin.timestamp >= todayStart && r.checkout?.durationMins).reduce((s, r) => s + (r.checkout!.durationMins ?? 0), 0);

	return json({
		records,
		metrics: {
			pendingReview,
			activeStaff,
			todayHours: Math.round((todayMins / 60) * 10) / 10
		}
	});
};
