import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getCheckinIdsForRange, buildInvoiceData, buildInvoicePayload } from '$lib/invoiceLogic';

export const GET: RequestHandler = async ({ locals, url, fetch }) => {
	if (!locals.user || locals.user.role !== 'admin') {
		return json({ error: 'Forbidden' }, { status: 403 });
	}

	const fromStr = url.searchParams.get('from');
	const toStr = url.searchParams.get('to');
	const webhookOverride = url.searchParams.get('webhook');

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

	// Build CSV
	const fmt = (v: number | null) => v != null ? v.toFixed(2) : '';
	const csvRows = [
		['Period', 'Description', 'Rate ($)', 'Qty', 'Total ($)'],
		...data.rows.map((r, i) => [i === 0 ? dateLabel : '', r.label, fmt(r.rate), r.qty != null ? String(r.qty) : '', fmt(r.total)]),
		['', 'Total, less Reimbursements', '', '', data.subtotal.toFixed(2)],
		['', 'Reimbursements', '', '', ''],
		['', 'Miles', mileageRate.toFixed(2), String(data.miles), data.milesTotal.toFixed(2)],
		['', 'Total', '', '', data.grandTotal.toFixed(2)]
	].map(row => row.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');

	// Optionally send to Google Sheets
	const webhookUrl = webhookOverride || process.env.GOOGLE_SHEETS_WEBHOOK_URL;
	let sent = false;
	let sendError: string | null = null;

	if (webhookUrl) {
		try {
			const payload = buildInvoicePayload(data);
			const res = await fetch(webhookUrl, {
				method: 'POST',
				headers: { 'Content-Type': 'text/plain' },
				body: JSON.stringify(payload),
				redirect: 'follow'
			});
			const responseText = await res.text();
			console.log('[invoice export] webhook status:', res.status, 'body:', responseText);
			sent = res.ok;
			if (!res.ok) sendError = `HTTP ${res.status}: ${responseText.slice(0, 200)}`;
		} catch (e: any) {
			console.error('[invoice export] webhook fetch error:', e);
			sendError = e?.message ?? 'Unknown fetch error';
			sent = false;
		}
	}

	return json({ csv: csvRows, sent, sendError, dateLabel: data.dateLabel, rows: data.rows, subtotal: data.subtotal, milesTotal: data.milesTotal, grandTotal: data.grandTotal });
};
