import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { refreshAccessToken } from '$lib/msGraph';
import { db } from '$lib/db/index';
import { appSettings } from '$lib/db/schema';
import { eq } from 'drizzle-orm';

export const GET: RequestHandler = async ({ locals, url }) => {
	if (locals.user?.role !== 'admin') throw error(403, 'Forbidden');

	const tokenRow = await db
		.select({ value: appSettings.value })
		.from(appSettings)
		.where(eq(appSettings.key, 'msRefreshToken'))
		.then(r => r[0]);

	if (!tokenRow?.value) throw error(400, 'Microsoft account not connected');

	const tokens = await refreshAccessToken(tokenRow.value);

	// Search for Excel files across OneDrive
	const searchQuery = url.searchParams.get('q') ?? '.xlsx';
	const res = await fetch(
		`https://graph.microsoft.com/v1.0/me/drive/root/search(q='${encodeURIComponent(searchQuery)}')?$select=id,name,parentReference,webUrl`,
		{ headers: { Authorization: `Bearer ${tokens.access_token}` } }
	);

	if (!res.ok) {
		const text = await res.text();
		throw error(500, `Graph API error: ${text}`);
	}

	const data = await res.json();
	const files = (data.value ?? []).map((f: { id: string; name: string; parentReference?: { driveId?: string }; webUrl?: string }) => ({
		name: f.name,
		itemId: f.id,
		driveId: f.parentReference?.driveId ?? '',
		webUrl: f.webUrl ?? ''
	}));

	return json({ files });
};
