import { redirect } from '@sveltejs/kit';
import { db } from '$lib/db/index';
import { companies, projects } from '$lib/db/schema';
import { eq } from 'drizzle-orm';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async () => {
	// Find or create the "FieldOps" company
	let [fieldOpsCompany] = await db
		.select()
		.from(companies)
		.where(eq(companies.name, 'FieldOps'))
		.limit(1);

	if (!fieldOpsCompany) {
		[fieldOpsCompany] = await db
			.insert(companies)
			.values({ name: 'FieldOps' })
			.returning();
	}

	// Find or create the "General" project under FieldOps company
	let [generalProject] = await db
		.select()
		.from(projects)
		.where(eq(projects.projectName, 'General'))
		.limit(1);

	if (!generalProject) {
		[generalProject] = await db
			.insert(projects)
			.values({ companyId: fieldOpsCompany.id, projectName: 'General', status: 'active' })
			.returning();
	}

	throw redirect(302, `/app/job/${generalProject.id}`);
};
