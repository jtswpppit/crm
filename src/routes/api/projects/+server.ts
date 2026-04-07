import { json, error } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db } from '$lib/db/index';
import { assignments, companies, projects } from '$lib/db/schema';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	const rows = await db
		.select({
			id: projects.id,
			companyId: projects.companyId,
			clientName: companies.name,
			projectName: projects.projectName,
			address: projects.address,
			lat: projects.lat,
			lng: projects.lng,
			status: projects.status,
			createdAt: projects.createdAt
		})
		.from(assignments)
		.innerJoin(projects, eq(assignments.projectId, projects.id))
		.leftJoin(companies, eq(companies.id, projects.companyId))
		.where(eq(assignments.userId, locals.user.id));

	return json({ projects: rows });
};
