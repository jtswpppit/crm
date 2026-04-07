import { json } from '@sveltejs/kit';
import { db } from '$lib/db/index';
import { appSettings } from '$lib/db/schema';
import { inArray } from 'drizzle-orm';
import type { RequestHandler } from './$types';

const ALLOWED_KEYS = ['sheetsWebhookUrl', 'sheetsSpreadsheetUrl', 'excelDriveId', 'excelItemId', 'excelFileName'];

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.user || locals.user.role !== 'admin') {
		return json({ error: 'Forbidden' }, { status: 403 });
	}

	const rows = await db.select().from(appSettings).where(inArray(appSettings.key, ALLOWED_KEYS));
	const result: Record<string, string> = {};
	for (const row of rows) result[row.key] = row.value ?? '';
	return json(result);
};

export const PUT: RequestHandler = async ({ request, locals }) => {
	if (!locals.user || locals.user.role !== 'admin') {
		return json({ error: 'Forbidden' }, { status: 403 });
	}

	const body = await request.json();
	const entries = Object.entries(body).filter(([k]) => ALLOWED_KEYS.includes(k)) as [string, string][];

	for (const [key, value] of entries) {
		await db.insert(appSettings).values({ key, value }).onConflictDoUpdate({
			target: appSettings.key,
			set: { value }
		});
	}

	return json({ ok: true });
};
