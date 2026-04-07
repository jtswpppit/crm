import { redirect, error } from '@sveltejs/kit';
const QB_CLIENT_ID = process.env.QB_CLIENT_ID!;
const QB_REDIRECT_URI = process.env.QB_REDIRECT_URI!;
const QB_SANDBOX = process.env.QB_SANDBOX;
import type { RequestHandler } from './$types';

const QB_AUTH_URL = 'https://appcenter.intuit.com/connect/oauth2';

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.user || locals.user.role !== 'admin') throw error(403, 'Forbidden');

	const params = new URLSearchParams({
		client_id: QB_CLIENT_ID,
		redirect_uri: QB_REDIRECT_URI,
		response_type: 'code',
		scope: 'com.intuit.quickbooks.accounting',
		state: 'fieldops-qb-connect'
	});

	throw redirect(302, `${QB_AUTH_URL}?${params}`);
};
