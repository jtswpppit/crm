/**
 * Sync service — flushes the offline queue to the server.
 *
 * Call startSync() once on app mount. It:
 *   - Attempts a flush immediately
 *   - Listens for window 'online' events and flushes again
 *
 * Flush order per localJobId:
 *   1. checkin  → get real serverCheckinId, patch subsequent items
 *   2. tasks
 *   3. notes
 *   4. photo(s)
 *   5. checkout
 */

import {
	getAll,
	remove,
	update,
	type CheckinQueuePayload,
	type CheckoutQueuePayload,
	type NoteQueuePayload,
	type PhotoQueuePayload,
	type QueueItem,
	type TaskQueuePayload
} from './offline-queue';

export type SyncStatus = 'online' | 'offline' | 'syncing' | 'error';

type StatusCallback = (status: SyncStatus, pending: number) => void;

let listeners: StatusCallback[] = [];
let isSyncing = false;

export function onSyncStatus(cb: StatusCallback) {
	listeners.push(cb);
	return () => { listeners = listeners.filter((l) => l !== cb); };
}

function emit(status: SyncStatus, pending: number) {
	for (const l of listeners) l(status, pending);
}

export function startSync() {
	// Attempt flush on load
	flush();

	// Flush when coming back online
	window.addEventListener('online', () => flush());
	window.addEventListener('offline', () => emit('offline', 0));
}

export async function flush(): Promise<void> {
	if (isSyncing || !navigator.onLine) {
		if (!navigator.onLine) emit('offline', 0);
		return;
	}

	const items = await getAll();
	if (items.length === 0) {
		emit('online', 0);
		return;
	}

	isSyncing = true;
	emit('syncing', items.length);

	// Build a map: localJobId → serverCheckinId (from already-synced checkins)
	const serverIds: Record<string, string> = {};
	for (const item of items) {
		if (item.serverCheckinId) serverIds[item.localJobId] = item.serverCheckinId;
	}

	// Process in insertion order (IDB getAll returns in key order)
	for (const item of items) {
		try {
			await processItem(item, serverIds);
			await remove(item.id!);
		} catch {
			// Leave it in the queue for next attempt
		}
	}

	isSyncing = false;
	const remaining = await getAll();
	emit(remaining.length > 0 ? 'error' : 'online', remaining.length);
}

async function processItem(item: QueueItem, serverIds: Record<string, string>) {
	const serverCheckinId = serverIds[item.localJobId];

	switch (item.type) {
		case 'checkin': {
			const body = item.payload as CheckinQueuePayload;
			const res = await fetch('/api/checkin', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(body)
			});
			if (!res.ok) throw new Error('checkin failed');
			const { checkin } = await res.json();
			// Record the server ID for all subsequent items in this job
			serverIds[item.localJobId] = checkin.id;
			// Patch any queue items for this job that don't have serverCheckinId yet
			const all = await getAll();
			for (const other of all) {
				if (other.localJobId === item.localJobId && !other.serverCheckinId && other.id !== item.id) {
					await update({ ...other, serverCheckinId: checkin.id });
				}
			}
			break;
		}

		case 'tasks': {
			if (!serverCheckinId) throw new Error('no serverCheckinId yet');
			const body = item.payload as TaskQueuePayload;
			const res = await fetch('/api/job-tasks', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					checkinId: serverCheckinId,
					taskId: body.taskId,
					quantity: body.quantity,
					notes: body.notes,
					lat: body.lat,
					lng: body.lng,
					accuracy: body.accuracy,
					projectId: body.projectId,
					completedAt: body.completedAt
				})
			});
			if (!res.ok) throw new Error('tasks failed');
			const { jobTask } = await res.json() as { jobTask?: { id?: string } };
			if (jobTask?.id) {
				const all = await getAll();
				for (const other of all) {
					if (other.type !== 'photo') continue;
					const photoPayload = other.payload as PhotoQueuePayload;
					if (
						other.localJobId === item.localJobId &&
						photoPayload.localTaskId === body.localTaskId &&
						!photoPayload.serverJobTaskId
					) {
						await update({
							...other,
							payload: {
								...photoPayload,
								serverJobTaskId: jobTask.id
							}
						});
					}
				}
			}
			break;
		}

		case 'notes': {
			if (!serverCheckinId) throw new Error('no serverCheckinId yet');
			const body = item.payload as NoteQueuePayload;
			const res = await fetch('/api/job-notes', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ checkinId: serverCheckinId, notes: body.notes })
			});
			if (!res.ok) throw new Error('notes failed');
			break;
		}

		case 'photo': {
			if (!serverCheckinId) throw new Error('no serverCheckinId yet');
			const body = item.payload as PhotoQueuePayload;
			const blob = base64ToBlob(body.base64, body.mimeType);
			const form = new FormData();
			form.append('file', new File([blob], body.filename, { type: body.mimeType }));
			form.append('checkinId', serverCheckinId);
			if (body.serverJobTaskId) form.append('jobTaskId', body.serverJobTaskId);
			form.append('timestamp', body.timestamp);
			const res = await fetch('/api/photos', { method: 'POST', body: form });
			if (!res.ok) throw new Error('photo failed');
			break;
		}

		case 'checkout': {
			if (!serverCheckinId) throw new Error('no serverCheckinId yet');
			const body = item.payload as CheckoutQueuePayload;
			const res = await fetch('/api/checkout', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					checkinId: serverCheckinId,
					lat: body.lat,
					lng: body.lng,
					timestamp: body.timestamp
				})
			});
			if (!res.ok) throw new Error('checkout failed');
			break;
		}
	}
}

function base64ToBlob(base64: string, mimeType: string): Blob {
	const binary = atob(base64);
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
	return new Blob([bytes], { type: mimeType });
}
