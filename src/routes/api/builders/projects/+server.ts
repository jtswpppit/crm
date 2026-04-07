import { json, error } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db } from '$lib/db/index';
import { companies, projects } from '$lib/db/schema';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url, locals }) => {
	if (!locals.user || locals.user.role !== 'admin') throw error(403, 'Forbidden');

	const companyId = url.searchParams.get('builderId');

	if (!companyId) {
		const rows = await db
			.select({
				id: projects.id,
				projectName: projects.projectName,
				status: projects.status,
				createdAt: projects.createdAt,
				companyId: projects.companyId,
				builderName: companies.name
			})
			.from(projects)
			.innerJoin(companies, eq(companies.id, projects.companyId))
			.orderBy(companies.name, projects.projectName);
		return json({ projects: rows });
	}

	const rows = await db
		.select({
			id: projects.id,
			projectName: projects.projectName,
			status: projects.status,
			createdAt: projects.createdAt
		})
		.from(projects)
		.where(eq(projects.companyId, companyId))
		.orderBy(projects.projectName);

	return json({ projects: rows });
};

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user || locals.user.role !== 'admin') throw error(403, 'Forbidden');

	const body = await request.json() as
		| { builderId: string; projectName: string }
		| { rows: { builderName: string; projectName: string }[] };

	// Bulk CSV import
	if ('rows' in body) {
		const { rows } = body;
		if (!Array.isArray(rows) || rows.length === 0) throw error(400, 'rows must be a non-empty array');

		let imported = 0;
		let skipped = 0;

		for (const row of rows) {
			const cName = row.builderName?.trim();
			const pName = row.projectName?.trim();
			if (!cName || !pName) { skipped++; continue; }

			let [company] = await db
				.select({ id: companies.id })
				.from(companies)
				.where(eq(companies.name, cName))
				.limit(1);

			if (!company) {
				[company] = await db
					.insert(companies)
					.values({ name: cName })
					.returning({ id: companies.id });
			}

			await db.insert(projects).values({ companyId: company.id, projectName: pName });
			imported++;
		}

		return json({ imported, skipped });
	}

	// Single project creation
	const { builderId, projectName } = body;
	if (!builderId || !projectName?.trim()) throw error(400, 'builderId and projectName are required');

	const [created] = await db
		.insert(projects)
		.values({ companyId: builderId, projectName: projectName.trim() })
		.returning({
			id: projects.id,
			projectName: projects.projectName,
			status: projects.status,
			createdAt: projects.createdAt
		});

	return json({ project: created }, { status: 201 });
};

export const PATCH: RequestHandler = async ({ request, locals }) => {
	if (!locals.user || locals.user.role !== 'admin') throw error(403, 'Forbidden');

	const { id, projectName, status } = await request.json() as {
		id: string;
		projectName?: string;
		status?: 'active' | 'completed';
	};
	if (!id) throw error(400, 'id is required');

	const update: Record<string, unknown> = {};
	if (projectName !== undefined) update.projectName = projectName.trim();
	if (status !== undefined) {
		if (!['active', 'completed'].includes(status)) throw error(400, 'status must be active or completed');
		update.status = status;
	}
	if (Object.keys(update).length === 0) throw error(400, 'Nothing to update');

	const [updated] = await db
		.update(projects)
		.set(update)
		.where(eq(projects.id, id))
		.returning({
			id: projects.id,
			projectName: projects.projectName,
			status: projects.status,
			createdAt: projects.createdAt
		});

	if (!updated) throw error(404, 'Project not found');
	return json({ project: updated });
};

export const DELETE: RequestHandler = async ({ request, locals }) => {
	if (!locals.user || locals.user.role !== 'admin') throw error(403, 'Forbidden');

	const { id } = await request.json() as { id: string };
	if (!id) throw error(400, 'id is required');

	await db.delete(projects).where(eq(projects.id, id));
	return json({ ok: true });
};
