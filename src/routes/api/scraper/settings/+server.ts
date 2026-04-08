import { json, error } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import type { RequestHandler } from './$types';

const SCRAPER_BASE = () => env.SCRAPER_URL ?? 'http://localhost:8000';

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.user) throw error(401, 'Unauthorized');
	// Fetch the settings page as JSON by calling stats + config endpoint
	// The scraper exposes config via /api/stats (partial) so we read the HTML settings
	// and parse key config values. Simpler: add a /api/config endpoint to scraper.
	// For now proxy the raw config keys we need via /api/stats extended.
	const res = await fetch(`${SCRAPER_BASE()}/api/stats`);
	if (!res.ok) throw error(502, 'Scraper unavailable');
	// We also need full config — scraper doesn't have a JSON config endpoint yet.
	// Return stats for now; settings form will POST back individual keys.
	return json(await res.json());
};

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) throw error(401, 'Unauthorized');
	const body = await request.json();
	// POST each key to scraper /settings as form data
	const form = new FormData();
	for (const [k, v] of Object.entries(body)) {
		form.append(k, String(v));
	}
	const res = await fetch(`${SCRAPER_BASE()}/settings`, { method: 'POST', body: form });
	if (!res.ok) throw error(502, 'Scraper unavailable');
	return json({ ok: true });
};
