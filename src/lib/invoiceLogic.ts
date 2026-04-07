import { db } from '$lib/db/index';
import { checkins, jobTasks, tasks } from '$lib/db/schema';
import { and, gte, lte, eq, inArray } from 'drizzle-orm';

export type InvoiceRow = { label: string; rate: number | null; qty: number; total: number | null };

export type InvoiceData = {
	dateLabel: string;
	rows: InvoiceRow[];
	subtotal: number;
	mileageRate: number;
	miles: number;
	milesTotal: number;
	grandTotal: number;
};

/** Fetch checkin IDs for a date range */
export async function getCheckinIdsForRange(from: Date, to: Date): Promise<{ id: string; startMiles: number | null; endMiles: number | null }[]> {
	return db
		.select({ id: checkins.id, startMiles: checkins.startMiles, endMiles: checkins.endMiles })
		.from(checkins)
		.where(and(gte(checkins.timestamp, from), lte(checkins.timestamp, to)));
}

/** Build invoice rows + mileage totals from checkin rows */
export async function buildInvoiceData(
	checkinRows: { id: string; startMiles: number | null; endMiles: number | null }[],
	dateLabel: string,
	mileageRate: number
): Promise<InvoiceData> {
	const checkinIds = checkinRows.map(c => c.id);

	// Task totals
	type TaskTally = { name: string; rate: number | null; qty: number };
	const taskMap = new Map<string, TaskTally>();

	if (checkinIds.length > 0) {
		const taskRows = await db
			.select({
				taskId: jobTasks.taskId,
				taskName: tasks.name,
				rate: tasks.rate,
				quantity: jobTasks.quantity,
				requiresQuantity: tasks.requiresQuantity
			})
			.from(jobTasks)
			.innerJoin(tasks, eq(tasks.id, jobTasks.taskId))
			.where(inArray(jobTasks.checkinId, checkinIds));

		for (const row of taskRows) {
			const existing = taskMap.get(row.taskId);
			const qty = row.requiresQuantity ? (row.quantity ?? 0) : 1;
			if (existing) {
				existing.qty += qty;
			} else {
				taskMap.set(row.taskId, { name: row.taskName, rate: row.rate, qty });
			}
		}
	}

	// Miles total
	let totalMiles = 0;
	for (const c of checkinRows) {
		if (c.startMiles != null && c.endMiles != null && c.endMiles >= c.startMiles) {
			totalMiles += c.endMiles - c.startMiles;
		}
	}

	// Build rows
	let subtotal = 0;
	const rows: InvoiceRow[] = [];
	for (const t of taskMap.values()) {
		const total = t.rate != null ? t.rate * t.qty : null;
		if (total != null) subtotal += total;
		rows.push({ label: t.name, rate: t.rate, qty: t.qty, total });
	}

	const milesTotal = totalMiles > 0 ? Math.round(totalMiles * mileageRate * 100) / 100 : 0;
	const grandTotal = subtotal + milesTotal;

	return { dateLabel, rows, subtotal, mileageRate, miles: totalMiles, milesTotal, grandTotal };
}

/** Build the payload shape sent to webhooks / returned as JSON */
export function buildInvoicePayload(data: InvoiceData) {
	return {
		dateLabel: data.dateLabel,
		rows: data.rows.map(r => ({ label: r.label, rate: r.rate, qty: r.qty, total: r.total })),
		subtotal: data.subtotal,
		reimbursements: 0,
		mileageRate: data.mileageRate,
		miles: data.miles,
		milesTotal: data.milesTotal,
		grandTotal: data.grandTotal
	};
}

/** Build a per-person payload for weekly reports — wraps buildInvoicePayload with a personName */
export function buildPerPersonPayload(personName: string, data: InvoiceData) {
	return {
		personName,
		...buildInvoicePayload(data)
	};
}

/** Build weekly report invoice rows from pre-aggregated task totals (no DB calls needed) */
export function buildInvoiceDataFromTaskTotals(
	taskTotals: Map<string, { name: string; rate: number | null; qty: number }>,
	checkinRows: { startMiles: number | null; endMiles: number | null }[],
	dateLabel: string,
	mileageRate: number
): InvoiceData {
	let subtotal = 0;
	const rows: InvoiceRow[] = [];

	for (const t of taskTotals.values()) {
		const total = t.rate != null ? t.rate * t.qty : null;
		if (total != null) subtotal += total;
		rows.push({ label: t.name, rate: t.rate, qty: t.qty, total });
	}

	let totalMiles = 0;
	for (const c of checkinRows) {
		if (c.startMiles != null && c.endMiles != null && c.endMiles >= c.startMiles) {
			totalMiles += c.endMiles - c.startMiles;
		}
	}

	const milesTotal = totalMiles > 0 ? Math.round(totalMiles * mileageRate * 100) / 100 : 0;
	const grandTotal = subtotal + milesTotal;

	return { dateLabel, rows, subtotal, mileageRate, miles: totalMiles, milesTotal, grandTotal };
}
