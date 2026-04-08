import { json, error } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.user) throw error(401, 'Unauthorized');
	const base = env.SCRAPER_URL ?? 'http://localhost:8000';
	const res = await fetch(`${base}/api/stats`);
	if (!res.ok) throw error(502, 'Scraper unavailable');
	return json(await res.json());
};
