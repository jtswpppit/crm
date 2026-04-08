import { db } from '$lib/db/index';
import { leads } from '$lib/db/schema';
import { ilike, or, eq, and, desc } from 'drizzle-orm';
import type { PageServerLoad } from './$types';

const PAGE_SIZE = 25;

export const load: PageServerLoad = async ({ url }) => {
	const tab   = url.searchParams.get('tab')   ?? 'leads';
	const search = url.searchParams.get('search') ?? '';
	const stage  = url.searchParams.get('stage')  ?? '';
	const city   = url.searchParams.get('city')   ?? '';
	const type   = url.searchParams.get('type')   ?? '';
	const pageNum = Math.max(1, Number(url.searchParams.get('page') ?? '1'));

	const conditions = [];

	if (search) {
		conditions.push(
			or(
				ilike(leads.companyName, `%${search}%`),
				ilike(leads.email, `%${search}%`),
				ilike(leads.phone, `%${search}%`)
			)
		);
	}
	if (stage) conditions.push(eq(leads.stage, stage));
	if (city)  conditions.push(ilike(leads.city, `%${city}%`));
	if (type)  conditions.push(eq(leads.projectType, type));

	const where = conditions.length ? and(...conditions) : undefined;

	const [rows, countRows, cities] = await Promise.all([
		db.select().from(leads)
			.where(where)
			.orderBy(desc(leads.createdAt))
			.limit(PAGE_SIZE)
			.offset((pageNum - 1) * PAGE_SIZE),

		db.select({ id: leads.id }).from(leads).where(where),

		db.selectDistinct({ city: leads.city }).from(leads)
			.where(eq(leads.stage, 'scraped'))
			.orderBy(leads.city),
	]);

	return {
		tab,
		leads: rows,
		total: countRows.length,
		page: pageNum,
		pageSize: PAGE_SIZE,
		search,
		stage,
		city,
		type,
		cities: cities.map(r => r.city).filter(Boolean),
	};
};
