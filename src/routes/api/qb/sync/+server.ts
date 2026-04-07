import { json, error } from '@sveltejs/kit';
import { eq, isNull, or } from 'drizzle-orm';
const QB_CLIENT_ID = process.env.QB_CLIENT_ID!;
const QB_CLIENT_SECRET = process.env.QB_CLIENT_SECRET!;
const QB_REDIRECT_URI = process.env.QB_REDIRECT_URI!;
const QB_SANDBOX = process.env.QB_SANDBOX;
import { db } from '$lib/db/index';
import {
	qbTokens, accountingRecords, checkins, checkouts,
	users, companies, projects, jobNotes
} from '$lib/db/schema';
import type { RequestHandler } from './$types';

const QB_TOKEN_URL = 'https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer';
const QB_API_BASE = QB_SANDBOX === 'true'
	? 'https://sandbox-quickbooks.api.intuit.com/v3/company'
	: 'https://quickbooks.api.intuit.com/v3/company';

async function refreshAccessToken(token: typeof qbTokens.$inferSelect) {
	const credentials = Buffer.from(`${QB_CLIENT_ID}:${QB_CLIENT_SECRET}`).toString('base64');
	const res = await fetch(QB_TOKEN_URL, {
		method: 'POST',
		headers: {
			'Authorization': `Basic ${credentials}`,
			'Content-Type': 'application/x-www-form-urlencoded',
			'Accept': 'application/json'
		},
		body: new URLSearchParams({
			grant_type: 'refresh_token',
			refresh_token: token.refreshToken,
			redirect_uri: QB_REDIRECT_URI
		})
	});
	if (!res.ok) throw new Error('Failed to refresh QB token');
	const data = await res.json();
	const now = Date.now();
	const [updated] = await db.update(qbTokens)
		.set({
			accessToken: data.access_token,
			refreshToken: data.refresh_token,
			accessTokenExpiresAt: new Date(now + data.expires_in * 1000),
			refreshTokenExpiresAt: new Date(now + data.x_refresh_token_expires_in * 1000),
			updatedAt: new Date()
		})
		.where(eq(qbTokens.id, token.id))
		.returning();
	return updated;
}

async function getValidToken() {
	const [token] = await db.select().from(qbTokens).limit(1);
	if (!token) return null;

	// Refresh if access token expires within 5 minutes
	if (token.accessTokenExpiresAt.getTime() - Date.now() < 5 * 60 * 1000) {
		return await refreshAccessToken(token);
	}
	return token;
}

function toQBDate(ts: Date | string) {
	return new Date(ts).toISOString().slice(0, 10);
}

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user || locals.user.role !== 'admin') throw error(403, 'Forbidden');

	const body = await request.json().catch(() => ({}));
	// Optional: sync a specific checkinId, or all pending
	const { checkinId } = body as { checkinId?: string };

	const token = await getValidToken();
	if (!token) throw error(400, 'QuickBooks not connected');

	// Load pending accounting records (or a specific one)
	const rows = await db
		.select({
			accounting: accountingRecords,
			checkin: checkins,
			checkout: checkouts,
			user: { id: users.id, name: users.name, email: users.email },
			project: { id: projects.id, clientName: companies.name, projectName: projects.projectName },
			notes: jobNotes
		})
		.from(accountingRecords)
		.innerJoin(checkins, eq(checkins.id, accountingRecords.checkinId))
		.leftJoin(checkouts, eq(checkouts.checkinId, checkins.id))
		.innerJoin(users, eq(users.id, checkins.userId))
		.innerJoin(projects, eq(projects.id, checkins.projectId))
		.innerJoin(companies, eq(companies.id, projects.companyId))
		.leftJoin(jobNotes, eq(jobNotes.checkinId, checkins.id))
		.where(
			checkinId
				? eq(accountingRecords.checkinId, checkinId)
				: or(
					eq(accountingRecords.qbSyncStatus, 'pending'),
					eq(accountingRecords.qbSyncStatus, 'failed')
				  )
		);

	const results: { checkinId: string; status: 'synced' | 'failed'; qbId?: string; error?: string }[] = [];

	for (const row of rows) {
		const { accounting, checkin, checkout, user, project, notes } = row;

		// Build a TimeActivity object for QB
		const durationMins = checkout?.durationMins ?? 0;
		const hours = Math.floor(durationMins / 60);
		const minutes = Math.round(durationMins % 60);

		const timeActivity = {
			NameOf: 'Employee',
			EmployeeRef: { name: user.name },
			CustomerRef: { name: project.clientName },
			Description: [
				project.projectName,
				notes?.generalNotes
			].filter(Boolean).join(' — '),
			TxnDate: toQBDate(checkin.timestamp),
			Hours: hours,
			Minutes: minutes,
			BillableStatus: 'Billable'
		};

		try {
			const apiRes = await fetch(
				`${QB_API_BASE}/${token.realmId}/timeactivity?minorversion=65`,
				{
					method: 'POST',
					headers: {
						'Authorization': `Bearer ${token.accessToken}`,
						'Content-Type': 'application/json',
						'Accept': 'application/json'
					},
					body: JSON.stringify({ TimeActivity: timeActivity })
				}
			);

			if (!apiRes.ok) {
				const text = await apiRes.text();
				throw new Error(`QB API error ${apiRes.status}: ${text}`);
			}

			const data = await apiRes.json();
			const qbId = data?.TimeActivityResponse?.TimeActivity?.Id ?? data?.TimeActivity?.Id ?? null;

			await db.update(accountingRecords)
				.set({ qbSyncStatus: 'synced', qbId: qbId?.toString() ?? null, exportedAt: new Date() })
				.where(eq(accountingRecords.checkinId, checkin.id));

			results.push({ checkinId: checkin.id, status: 'synced', qbId });
		} catch (err) {
			await db.update(accountingRecords)
				.set({ qbSyncStatus: 'failed' })
				.where(eq(accountingRecords.checkinId, checkin.id));

			results.push({ checkinId: checkin.id, status: 'failed', error: String(err) });
		}
	}

	return json({ synced: results.filter(r => r.status === 'synced').length, failed: results.filter(r => r.status === 'failed').length, results });
};
