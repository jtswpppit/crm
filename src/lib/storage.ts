import { writeFile, mkdir } from 'fs/promises';
import { join } from 'path';

/**
 * Abstracted photo storage.
 * Now: saves to local disk (Railway Volume at /data/photos in prod, ./static/uploads in dev).
 * Later: swap this implementation for Cloudflare R2 — no other code changes needed.
 */
export async function uploadPhoto(buffer: Buffer, filename: string, checkinId: string): Promise<string> {
	const isProduction = process.env.NODE_ENV === 'production';
	const baseDir = isProduction ? '/data/photos' : './static/uploads';
	const dir = join(baseDir, checkinId);

	await mkdir(dir, { recursive: true });
	const filePath = join(dir, filename);
	await writeFile(filePath, buffer);

	// Return a URL path that can be served
	return isProduction
		? `/api/photos/${checkinId}/${filename}`
		: `/uploads/${checkinId}/${filename}`;
}
