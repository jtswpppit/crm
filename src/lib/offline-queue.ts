/**
 * Offline queue using IndexedDB.
 *
 * Stores pending job actions when offline. On reconnect, the sync service
 * flushes them in order to the server APIs.
 *
 * Queue item types (processed in this order per job):
 *   checkin  → POST /api/checkin
 *   task     → POST /api/job-tasks
 *   notes    → POST /api/job-notes
 *   photo    → POST /api/photos     (one per photo)
 *   checkout → POST /api/checkout
 */

const DB_NAME = 'fieldops-offline';
const DB_VERSION = 1;
const STORE = 'queue';

export type QueueItemType = 'checkin' | 'checkout' | 'tasks' | 'notes' | 'photo';

export interface CheckinQueuePayload {
	projectId: string;
	lat: number | null;
	lng: number | null;
	accuracy: number | null;
	timestamp: string;
}

export interface TaskQueuePayload {
	localTaskId: string;
	taskId: string;
	quantity: number | null;
	notes: string;
	lat: number | null;
	lng: number | null;
	accuracy: number | null;
	projectId: string | null;
	completedAt: string;
}

export interface NoteQueuePayload {
	notes: string;
}

export interface PhotoQueuePayload {
	localTaskId?: string | null;
	serverJobTaskId?: string | null;
	base64: string;
	filename: string;
	mimeType: string;
	timestamp: string;
}

export interface CheckoutQueuePayload {
	lat: number | null;
	lng: number | null;
	timestamp: string;
}

export type QueuePayload =
	| CheckinQueuePayload
	| TaskQueuePayload
	| NoteQueuePayload
	| PhotoQueuePayload
	| CheckoutQueuePayload;

export interface QueueItem {
	id?: number; // auto-increment, assigned by IDB
	type: QueueItemType;
	// Local job ID used to link checkin → checkout/tasks/notes/photos before
	// we have a real server checkinId
	localJobId: string;
	payload: QueuePayload;
	// Once the checkin is synced, we store the real server ID here so
	// subsequent items (tasks, notes, photos, checkout) use it
	serverCheckinId?: string;
	createdAt: number; // Date.now()
}

function openDB(): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		const req = indexedDB.open(DB_NAME, DB_VERSION);
		req.onupgradeneeded = () => {
			const db = req.result;
			if (!db.objectStoreNames.contains(STORE)) {
				db.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true });
			}
		};
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => reject(req.error);
	});
}

export async function enqueue(item: Omit<QueueItem, 'id' | 'createdAt'>): Promise<number> {
	const db = await openDB();
	return new Promise((resolve, reject) => {
		const tx = db.transaction(STORE, 'readwrite');
		const req = tx.objectStore(STORE).add({ ...item, createdAt: Date.now() });
		req.onsuccess = () => resolve(req.result as number);
		req.onerror = () => reject(req.error);
	});
}

export async function getAll(): Promise<QueueItem[]> {
	const db = await openDB();
	return new Promise((resolve, reject) => {
		const tx = db.transaction(STORE, 'readonly');
		const req = tx.objectStore(STORE).getAll();
		req.onsuccess = () => resolve(req.result as QueueItem[]);
		req.onerror = () => reject(req.error);
	});
}

export async function remove(id: number): Promise<void> {
	const db = await openDB();
	return new Promise((resolve, reject) => {
		const tx = db.transaction(STORE, 'readwrite');
		const req = tx.objectStore(STORE).delete(id);
		req.onsuccess = () => resolve();
		req.onerror = () => reject(req.error);
	});
}

export async function update(item: QueueItem): Promise<void> {
	const db = await openDB();
	return new Promise((resolve, reject) => {
		const tx = db.transaction(STORE, 'readwrite');
		const req = tx.objectStore(STORE).put(item);
		req.onsuccess = () => resolve();
		req.onerror = () => reject(req.error);
	});
}

export async function countPending(): Promise<number> {
	const db = await openDB();
	return new Promise((resolve, reject) => {
		const tx = db.transaction(STORE, 'readonly');
		const req = tx.objectStore(STORE).count();
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => reject(req.error);
	});
}
