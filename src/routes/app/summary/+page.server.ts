import { db } from '$lib/db/index';
import { tasks } from '$lib/db/schema';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const allTasks = await db.select({ id: tasks.id, name: tasks.name }).from(tasks).orderBy(tasks.name);
	return { user: locals.user!, tasks: allTasks };
};
