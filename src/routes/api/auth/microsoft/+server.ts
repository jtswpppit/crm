import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async () => {
	const clientId = process.env.AZURE_CLIENT_ID!;
	const redirectUri = process.env.AZURE_REDIRECT_URI!;

	const params = new URLSearchParams({
		client_id: clientId,
		response_type: 'code',
		redirect_uri: redirectUri,
		scope: 'Files.ReadWrite offline_access User.Read',
		response_mode: 'query',
		prompt: 'consent' // force consent screen so we always get refresh_token
	});

	throw redirect(302, `https://login.microsoftonline.com/common/oauth2/v2.0/authorize?${params}`);
};
