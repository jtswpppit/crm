import { desc, eq, gte, inArray, sql } from 'drizzle-orm';
import { env } from '$env/dynamic/private';
import { db } from '$lib/db/index';
import { checkins, checkouts, users, companies, projects, jobNotes, jobTasks, tasks, photos, accountingRecords, qbTokens, appSettings } from '$lib/db/schema';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const todayStart = new Date();
	todayStart.setHours(0, 0, 0, 0);

	// All job records with joins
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

	// Fetch tasks + photos for all checkins in one query each
	const checkinIds = rawRecords.map(r => r.checkin.id);

	const [taskRows, photoRows] = checkinIds.length > 0 ? await Promise.all([
		db.select({
			checkinId: jobTasks.checkinId,
			projectId: jobTasks.projectId,
			projectName: projects.projectName,
			clientName: companies.name,
			taskName: tasks.name,
			quantity: jobTasks.quantity,
			unitLabel: tasks.unitLabel,
			requiresQuantity: tasks.requiresQuantity,
			notes: jobTasks.notes,
			locationName: jobTasks.locationName,
			address: jobTasks.address,
			lat: jobTasks.lat,
			lng: jobTasks.lng,
			completedAt: jobTasks.completedAt
		})
		.from(jobTasks)
		.innerJoin(tasks, eq(tasks.id, jobTasks.taskId))
		.leftJoin(projects, eq(projects.id, jobTasks.projectId))
		.leftJoin(companies, eq(companies.id, projects.companyId))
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

	// All users (staff + admins, including archived)
	const staff = await db
		.select({ id: users.id, name: users.name, email: users.email, role: users.role, phone: users.phone, createdAt: users.createdAt, archivedAt: users.archivedAt })
		.from(users)
		.orderBy(users.createdAt);

	// All projects (for filter dropdown)
	const allProjects = await db
		.select({ id: projects.id, projectName: projects.projectName, clientName: companies.name })
		.from(projects)
		.innerJoin(companies, eq(companies.id, projects.companyId))
		.orderBy(projects.projectName);

	// All companies (for Projects management view)
	const allBuilders = await db
		.select({ id: companies.id, name: companies.name, createdAt: companies.createdAt })
		.from(companies)
		.orderBy(companies.name);

	// All tasks (for rate management)
	const allTasks = await db.select().from(tasks).orderBy(tasks.name);

	// Metrics
	const pendingCount = records.filter(
		(r) => !r.accounting || r.accounting.qbSyncStatus === 'pending'
	).length;

	const activeStaffIds = new Set(
		records
			.filter((r) => r.checkin.timestamp >= todayStart && !r.checkout)
			.map((r) => r.user.id)
	);

	const todayMinutes = records
		.filter((r) => r.checkin.timestamp >= todayStart && r.checkout?.durationMins)
		.reduce((sum, r) => sum + (r.checkout!.durationMins ?? 0), 0);

	const metrics = {
		pendingReview: pendingCount,
		activeStaff: activeStaffIds.size,
		todayHours: Math.round((todayMinutes / 60) * 10) / 10
	};

	// QB connection status
	const [qbToken] = await db.select({
		realmId: qbTokens.realmId,
		refreshTokenExpiresAt: qbTokens.refreshTokenExpiresAt
	}).from(qbTokens).limit(1);

	const qbConnected = qbToken ? qbToken.refreshTokenExpiresAt.getTime() > Date.now() : false;

	const settingRows = await db.select().from(appSettings);
	const settings: Record<string, string> = {};
	for (const row of settingRows) settings[row.key] = row.value ?? '';

	return {
		user: locals.user!,
		records,
		staff,
		allProjects,
		allBuilders,
		allTasks,
		metrics,
		qbConnected,
		mapboxToken: env.MAPBOX_TOKEN,
		settings
	};
};
