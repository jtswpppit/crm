import { json, error } from '@sveltejs/kit';
import { and, eq, gte, inArray, lte } from 'drizzle-orm';
import { db } from '$lib/db/index';
import { weeklyReports, users, tasks, appSettings, checkins } from '$lib/db/schema';
import type { RequestHandler } from './$types';
import { buildInvoiceDataFromTaskTotals, buildPerPersonPayload } from '$lib/invoiceLogic';
import { appendWeeklyReportToWorkbook, refreshAccessToken } from '$lib/msGraph';

export const GET: RequestHandler = async ({ locals, url, fetch }) => {
	const isAdmin = locals.user?.role === 'admin';

	if (!isAdmin) {
		const apiKey = url.searchParams.get('apiKey');
		if (!apiKey) throw error(403, 'Forbidden');
		const row = await db
			.select({ value: appSettings.value })
			.from(appSettings)
			.where(eq(appSettings.key, 'exportApiKey'))
			.then(r => r[0]);
		if (!row?.value || row.value !== apiKey) throw error(403, 'Invalid API key');
	}

	const weekStart = url.searchParams.get('weekStart');
	if (!weekStart) throw error(400, 'weekStart required');

	const rows = await db
		.select({
			id: weeklyReports.id,
			userId: weeklyReports.userId,
			userName: users.name,
			taskId: weeklyReports.taskId,
			taskName: tasks.name,
			taskRate: tasks.rate,
			quantity: weeklyReports.quantity,
			submittedAt: weeklyReports.submittedAt
		})
		.from(weeklyReports)
		.innerJoin(users, eq(users.id, weeklyReports.userId))
		.innerJoin(tasks, eq(tasks.id, weeklyReports.taskId))
		.where(eq(weeklyReports.weekStart, weekStart));

	const allTasks = await db
		.select({ id: tasks.id, name: tasks.name })
		.from(tasks)
		.orderBy(tasks.name);

	const formatJson = url.searchParams.get('format') === 'json';
	const send = url.searchParams.get('send') === '1';
	const sendExcel = url.searchParams.get('target') === 'excel';
	const previewJson = url.searchParams.get('previewJson') === '1';
	let sent = false;
	let sendError: string | null = null;
	let jsonPreview: object | null = null;

	if (formatJson || send || sendExcel || previewJson) {
		const mileageRate = parseFloat(process.env.MILEAGE_RATE ?? '0.73');
		const weekFrom = new Date(weekStart + 'T00:00:00');
		const weekEnd = new Date(weekStart + 'T00:00:00');
		weekEnd.setDate(weekEnd.getDate() + 6);
		weekEnd.setHours(23, 59, 59, 999);

		const mon = new Date(weekStart + 'T00:00:00');
		const sun = new Date(mon);
		sun.setDate(mon.getDate() + 6);
		const dateLabel = `${mon.getMonth() + 1}/${mon.getDate()}-${sun.getMonth() + 1}/${sun.getDate()}`;

		// Build per-person task totals and miles
		const personMap = new Map<string, { name: string; taskTotals: Map<string, { name: string; rate: number | null; qty: number }>; checkinRows: { startMiles: number | null; endMiles: number | null }[] }>();

		for (const row of rows) {
			if (!personMap.has(row.userId)) {
				personMap.set(row.userId, { name: row.userName, taskTotals: new Map(), checkinRows: [] });
			}
			const person = personMap.get(row.userId)!;
			const existing = person.taskTotals.get(row.taskId);
			if (existing) {
				existing.qty += row.quantity;
			} else {
				person.taskTotals.set(row.taskId, { name: row.taskName, rate: row.taskRate ?? null, qty: row.quantity });
			}
		}

		// Fetch per-user miles for the week
		const userCheckins = await db
			.select({ userId: checkins.userId, startMiles: checkins.startMiles, endMiles: checkins.endMiles })
			.from(checkins)
			.where(and(gte(checkins.timestamp, weekFrom), lte(checkins.timestamp, weekEnd)));

		for (const c of userCheckins) {
			if (personMap.has(c.userId)) {
				personMap.get(c.userId)!.checkinRows.push({ startMiles: c.startMiles, endMiles: c.endMiles });
			}
		}

		// Build one payload per person
		const payload = [...personMap.values()].map(person => {
			const data = buildInvoiceDataFromTaskTotals(person.taskTotals, person.checkinRows, dateLabel, mileageRate);
			return buildPerPersonPayload(person.name, data);
		});

		if (formatJson) {
			return json(payload);
		}

		if (previewJson) {
			jsonPreview = payload;
		}

		if (sendExcel) {
			const settingRows = await db
				.select({ key: appSettings.key, value: appSettings.value })
				.from(appSettings)
				.where(inArray(appSettings.key, ['msRefreshToken', 'excelDriveId', 'excelItemId']));

			const settings = Object.fromEntries(settingRows.map(r => [r.key, r.value ?? '']));

			if (!settings.msRefreshToken) {
				sendError = 'Microsoft account not connected. Go to Settings and connect first.';
			} else if (!settings.excelDriveId || !settings.excelItemId) {
				sendError = 'No Excel file selected. Go to Settings → Microsoft Excel Integration and pick a file.';
			} else if (payload.length === 0) {
				sendError = 'No weekly report data found for this week.';
			} else {
				try {
					const tokens = await refreshAccessToken(settings.msRefreshToken);
					if (tokens.refresh_token) {
						await db
							.insert(appSettings)
							.values({ key: 'msRefreshToken', value: tokens.refresh_token })
							.onConflictDoUpdate({ target: appSettings.key, set: { value: tokens.refresh_token } });
					}
					const result = await appendWeeklyReportToWorkbook(
						tokens.access_token,
						payload,
						settings.excelDriveId,
						settings.excelItemId
					);

					sent = result.writtenPeople.length > 0;
					if (!sent) {
						const reasons: string[] = [];
						if (result.skippedDuplicateWeeks.length > 0) {
							reasons.push(`week already exists for ${result.skippedDuplicateWeeks.join(', ')}`);
						}
						if (result.skippedMissingSheets.length > 0) {
							reasons.push(`missing Excel tabs for ${result.skippedMissingSheets.join(', ')}`);
						}
						sendError = reasons.length > 0 ? `Nothing written: ${reasons.join('; ')}.` : 'Nothing was written to Excel.';
					}
				} catch (e: unknown) {
					sendError = (e as Error)?.message ?? 'Excel export failed';
				}
			}
		}

		if (send) {
			const webhookRow = await db
				.select({ value: appSettings.value })
				.from(appSettings)
				.where(eq(appSettings.key, 'sheetsWebhookUrl'))
				.then(r => r[0]);

			const webhookUrl = webhookRow?.value;

			if (!webhookUrl) {
				sendError = 'No webhook URL configured in Settings';
			} else {
				console.log('[weekly-reports] payload:', JSON.stringify(payload));
				try {
					const res = await fetch(webhookUrl, {
						method: 'POST',
						headers: { 'Content-Type': 'text/plain' },
						body: JSON.stringify(payload),
						redirect: 'follow'
					});
					const responseText = await res.text();
					console.log('[weekly-reports] webhook status:', res.status, 'body:', responseText);
					sent = res.ok;
					if (!res.ok) sendError = `HTTP ${res.status}: ${responseText.slice(0, 200)}`;
				} catch (e: unknown) {
					sendError = (e as Error)?.message ?? 'Unknown fetch error';
				}
			}
		}
	}

	return json({ rows, tasks: allTasks, weekStart, sent, sendError, jsonPreview });
};
