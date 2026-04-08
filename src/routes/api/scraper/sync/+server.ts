import { json, error } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import { db } from '$lib/db/index';
import { leads } from '$lib/db/schema';
import { and, eq, or } from 'drizzle-orm';
import type { RequestHandler } from './$types';

type ScraperLead = {
	name: string;
	contact_name?: string;
	phone?: string;
	email?: string;
	website?: string;
	address?: string;
	city?: string;
	state?: string;
	zip?: string;
	rating?: number;
	review_count?: number;
	source?: string;
	keyword?: string;
	scraped_at?: string;
	downloaded_at?: string;
};

// Same city/state fix as the original import script — scraper sometimes stores city
// in the address field and state in the city field when state column is empty.
function fixCityState(lead: ScraperLead) {
	if (!lead.state) {
		return { city: lead.address ?? '', state: lead.city ?? '', address: '' };
	}
	return { city: lead.city ?? '', state: lead.state ?? '', address: lead.address ?? '' };
}

export const POST: RequestHandler = async ({ locals }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	const base = env.SCRAPER_URL ?? 'http://localhost:8000';
	const res = await fetch(`${base}/leads/export/new?format=json`);
	if (!res.ok) {
		if (res.status === 404) return json({ imported: 0 });
		throw error(502, 'Scraper unavailable');
	}

	const newLeads: ScraperLead[] = await res.json();
	if (!newLeads.length) return json({ imported: 0 });

	let imported = 0;
	for (const lead of newLeads) {
		const { city, state, address } = fixCityState(lead);

		// Skip if already exists (by email or name+city)
		const exists = await db.select({ id: leads.id }).from(leads).where(
			lead.email
				? eq(leads.email, lead.email)
				: and(eq(leads.companyName, lead.name ?? ''), eq(leads.city, city))
		).limit(1);

		if (exists.length) continue;

		await db.insert(leads).values({
			companyName:  lead.name ?? '',
			contactName:  lead.contact_name ?? null,
			phone:        lead.phone ?? null,
			email:        lead.email ?? null,
			website:      lead.website ?? null,
			address:      address || null,
			city:         city || null,
			state:        state || null,
			zip:          lead.zip ?? null,
			rating:       lead.rating ?? null,
			reviewCount:  lead.review_count ?? null,
			source:       lead.source ?? 'scraper',
			projectType:  lead.keyword ?? null,
			stage:        'scraped',
			scrapedAt:    lead.scraped_at ? new Date(lead.scraped_at) : null,
			downloadedAt: lead.downloaded_at ? new Date(lead.downloaded_at) : null,
		});
		imported++;
	}

	return json({ imported });
};
