/**
 * GET /api/export/invoice/json
 *
 * Returns invoice data as clean JSON — intended for Power Automate or any
 * external system that polls FieldOps and appends rows to Excel/SharePoint.
 *
 * Auth: requires a valid admin session OR a static API key passed as
 *       ?apiKey=<value> (stored in appSettings key "exportApiKey").
 *
 * Params:
 *   from       YYYY-MM-DD (required)
 *   to         YYYY-MM-DD (required)
 *   apiKey     string     (required if not logged in as admin)
 */
import { json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db } from '$lib/db/index';
import { appSettings } from '$lib/db/schema';
import type { RequestEvent } from '@sveltejs/kit';
import { getCheckinIdsForRange, buildInvoiceData, buildInvoicePayload } from '$lib/invoiceLogic';

export const GET = async ({ locals, url }: RequestEvent) => {
	// Auth: admin session or valid API key
	const isAdmin = locals.user?.role === 'admin';

	if (!isAdmin) {
		const apiKey = url.searchParams.get('apiKey');
		if (!apiKey) {
			return json({ error: 'Forbidden' }, { status: 403 });
		}
		const row = await db
			.select({ value: appSettings.value })
			.from(appSettings)
			.where(eq(appSettings.key, 'exportApiKey'))
			.then(r => r[0]);

		if (!row?.value || row.value !== apiKey) {
			return json({ error: 'Invalid API key' }, { status: 403 });
		}
	}

	const fromStr = url.searchParams.get('from');
	const toStr = url.searchParams.get('to');

	if (!fromStr || !toStr) {
		return json({ error: 'Missing from/to date params' }, { status: 400 });
	}

	const from = new Date(fromStr);
	from.setHours(0, 0, 0, 0);
	const to = new Date(toStr);
	to.setHours(23, 59, 59, 999);

	const mileageRate = parseFloat(process.env.MILEAGE_RATE ?? '0.73');
	const dateLabel = `${from.getMonth() + 1}/${from.getDate()}-${to.getMonth() + 1}/${to.getDate()}`;

	const checkinRows = await getCheckinIdsForRange(from, to);
	const data = await buildInvoiceData(checkinRows, dateLabel, mileageRate);

	return json(buildInvoicePayload(data));
};
