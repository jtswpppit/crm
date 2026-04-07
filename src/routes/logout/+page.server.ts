import { redirect } from '@sveltejs/kit';
import { auth } from '$lib/auth/index';
import type { Actions } from './$types';

export const actions: Actions = {
	default: async ({ request, cookies }) => {
		const response = await auth.api.signOut({
			headers: request.headers,
			asResponse: true
		});

		// Clear the session cookie
		const setCookieHeader = response.headers.get('set-cookie');
		if (setCookieHeader) {
			for (const cookiePart of setCookieHeader.split(/,(?=[^ ])/)) {
				const [nameVal, ...attrs] = cookiePart.split(';').map(s => s.trim());
				const eqIdx = nameVal.indexOf('=');
				const name = nameVal.slice(0, eqIdx);
				const value = nameVal.slice(eqIdx + 1);
				const attrMap: Record<string, string | boolean> = {};
				for (const attr of attrs) {
					const [k, v] = attr.split('=').map(s => s.trim());
					attrMap[k.toLowerCase()] = v ?? true;
				}
				cookies.set(name, value, {
					path: (attrMap['path'] as string) ?? '/',
					httpOnly: 'httponly' in attrMap,
					secure: 'secure' in attrMap,
					sameSite: (attrMap['samesite'] as 'lax' | 'strict' | 'none') ?? 'lax',
					maxAge: attrMap['max-age'] ? Number(attrMap['max-age']) : undefined
				});
			}
		}

		throw redirect(302, '/login');
	}
};
