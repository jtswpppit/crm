import { json, error } from '@sveltejs/kit';
import { db } from '$lib/db/index';
import { photos } from '$lib/db/schema';
import { uploadPhoto } from '$lib/storage';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	const formData = await request.formData();
	const file = formData.get('file') as File;
	const checkinId = formData.get('checkinId') as string;
	const jobTaskId = (formData.get('jobTaskId') as string) || null;
	const timestamp = (formData.get('timestamp') as string) || null;

	if (!file || !checkinId) throw error(400, 'file and checkinId required');

	const buffer = Buffer.from(await file.arrayBuffer());
	const filename = `${Date.now()}-${file.name.replace(/[^a-zA-Z0-9.-]/g, '_')}`;

	const filePath = await uploadPhoto(buffer, filename, checkinId);

	const [photo] = await db
		.insert(photos)
		.values({
			checkinId,
			jobTaskId,
			filePath,
			fileSize: buffer.length,
			timestamp: timestamp ? new Date(timestamp) : new Date()
		})
		.returning();

	return json({ photo });
};
