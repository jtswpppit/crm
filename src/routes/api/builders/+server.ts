import { json, error } from '@sveltejs/kit';
import { eq, sql } from 'drizzle-orm';
import { db } from '$lib/db/index';
import { companies, projects } from '$lib/db/schema';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.user || locals.user.role !== 'admin') throw error(403, 'Forbidden');

	const rows = await db
		.select({
			id: companies.id,
			name: companies.name,
			createdAt: companies.createdAt,
			projectCount: sql<number>`count(${projects.id})::int`
		})
		.from(companies)
		.leftJoin(projects, eq(projects.companyId, companies.id))
		.groupBy(companies.id, companies.name, companies.createdAt)
		.orderBy(companies.name);

	return json({ builders: rows });
};

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user || locals.user.role !== 'admin') throw error(403, 'Forbidden');

	const { name } = await request.json() as { name: string };
	if (!name?.trim()) throw error(400, 'name is required');

	const [created] = await db
		.insert(companies)
		.values({ name: name.trim() })
		.returning({ id: companies.id, name: companies.name, createdAt: companies.createdAt });

	return json({ builder: { ...created, projectCount: 0 } }, { status: 201 });
};

export const PATCH: RequestHandler = async ({ request, locals }) => {
	if (!locals.user || locals.user.role !== 'admin') throw error(403, 'Forbidden');

	const { id, name } = await request.json() as { id: string; name: string };
	if (!id) throw error(400, 'id is required');
	if (!name?.trim()) throw error(400, 'name is required');

	const [updated] = await db
		.update(companies)
		.set({ name: name.trim() })
		.where(eq(companies.id, id))
		.returning({ id: companies.id, name: companies.name, createdAt: companies.createdAt });

	if (!updated) throw error(404, 'Company not found');
	return json({ builder: updated });
};

export const DELETE: RequestHandler = async ({ request, locals }) => {
	if (!locals.user || locals.user.role !== 'admin') throw error(403, 'Forbidden');

	const { id } = await request.json() as { id: string };
	if (!id) throw error(400, 'id is required');

	const [linked] = await db
		.select({ id: projects.id })
		.from(projects)
		.where(eq(projects.companyId, id))
		.limit(1);

	if (linked) throw error(400, 'Cannot delete a company with existing projects');

	await db.delete(companies).where(eq(companies.id, id));
	return json({ ok: true });
};
