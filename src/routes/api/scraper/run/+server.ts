import { json, error } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) throw error(401, 'Unauthorized');
	const base = env.SCRAPER_URL ?? 'http://localhost:8000';
	const body = await request.json();
	const res = await fetch(`${base}/api/run`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(body)
	});
	if (!res.ok) throw error(502, 'Scraper unavailable');
	return json(await res.json());
};
