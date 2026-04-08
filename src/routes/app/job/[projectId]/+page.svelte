<script lang="ts">
	import { onMount, onDestroy, tick } from 'svelte';
	import type { Map as LeafletMap } from 'leaflet';
	import type { PageData } from './$types';
	import { enqueue } from '$lib/offline-queue';
	import { startSync, onSyncStatus, type SyncStatus } from '$lib/sync';

	let { data }: { data: PageData } = $props();

	// ── State ─────────────────────────────────────────────────────────────────
	let checkedIn = $state(false);
	let checkedOut = $state(false);
	let checkInTime = $state('');
	let checkOutTime = $state('');
	let checkingIn = $state(false);
	let checkingOut = $state(false);
	let gpsError = $state('');
	let gpsCoords = $state<{ lat: number; lng: number } | null>(null);
	let mapContainer: HTMLDivElement = $state()!;
	let leafletMap: LeafletMap | null = null;
	let locationName = $state('');

	let localJobId = $state(crypto.randomUUID());
	let checkinId = $state<string | null>(null);

	// mileage (shift-level)
	let startMiles = $state<number | null>(null);
	let endMiles = $state<number | null>(null);
	let milesDebounce: ReturnType<typeof setTimeout> | null = null;

	// selected job from dropdown
	let selectedProjectId = $state<string | null>(null);

	// active task being worked on
	type ActiveTask = {
		taskId: string;
		taskName: string;
		requiresQuantity: boolean;
		qty: number;
		notes: string;
		projectId: string;
		projectLabel: string;
	};
	let activeTask = $state<ActiveTask | null>(null);

	// photos for the active task
	let activePhotos = $state<{ url: string; file: File; uploaded: boolean; jobTaskId: string | null }[]>([]);
	let photoInput: HTMLInputElement = $state()!;

	// completed tasks across all jobs this shift
	type CompletedTask = {
		jobTaskId: string;
		taskId: string;
		taskName: string;
		qty: number;
		notes: string;
		projectId: string;
		projectLabel: string;
		locationName: string | null;
	};
	let completedTasks = $state<CompletedTask[]>([]);

	// debounce
	let notesDebounce: ReturnType<typeof setTimeout> | null = null;

	// sync banner
	let syncStatus = $state<SyncStatus>('online');
	let syncPending = $state(0);
	let unsub: (() => void) | null = null;

	let checkoutError = $state('');

	// ── Derived ───────────────────────────────────────────────────────────────
	let selectedProject = $derived(
		selectedProjectId ? data.allProjects.find(p => p.id === selectedProjectId) ?? null : null
	);

	// tasks not yet completed for the selected project
	let pendingTasks = $derived(
		selectedProjectId
			? data.tasks.filter(t =>
				!completedTasks.some(c => c.taskId === t.id && c.projectId === selectedProjectId)
			)
			: []
	);

	// ── Lifecycle ─────────────────────────────────────────────────────────────
	onMount(async () => {
		startSync();
		unsub = onSyncStatus((s, p) => { syncStatus = s; syncPending = p; });

		if (data.activeCheckin) {
			checkinId = data.activeCheckin.id;
			checkInTime = formatTime(new Date(data.activeCheckin.timestamp));
			locationName = data.activeCheckin.locationName ?? '';
			checkedIn = true;
			if (data.activeStartMiles != null) startMiles = data.activeStartMiles;
			if (data.activeEndMiles != null) endMiles = data.activeEndMiles;

			// restore completed tasks
			if (data.activeTasks.length > 0) {
				const projectMap = new Map(data.allProjects.map(p => [p.id, `${p.clientName}: ${p.projectName}`]));
				const taskMap = new Map(data.tasks.map(t => [t.id, t.name]));
				completedTasks = data.activeTasks.map(t => ({
					jobTaskId: t.jobTaskId,
					taskId: t.taskId,
					taskName: taskMap.get(t.taskId) ?? 'Unknown Task',
					qty: t.quantity ?? 1,
					notes: t.notes ?? '',
					projectId: t.projectId ?? '',
					projectLabel: t.projectId ? (projectMap.get(t.projectId) ?? 'Unknown Job') : 'Unknown Job',
					locationName: t.locationName ?? null
				}));
			}
		}

		const L = await import('leaflet');
		await import('leaflet/dist/leaflet.css');

		if (navigator.geolocation) {
			navigator.geolocation.getCurrentPosition((pos) => {
				gpsCoords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
				if (!checkedIn) initMap(L, gpsCoords);
			}, () => {
				if (!checkedIn) {
					const center = data.project.lat && data.project.lng
						? { lat: data.project.lat, lng: data.project.lng }
						: { lat: 40.7, lng: -111.9 };
					initMap(L, center);
				}
			}, { enableHighAccuracy: true, timeout: 10000 });
		}
	});

	async function initMap(L: typeof import('leaflet'), center: { lat: number; lng: number }) {
		if (leafletMap) return;
		await tick();
		if (!mapContainer) return;

		leafletMap = L.map(mapContainer, { zoomControl: false, attributionControl: false }).setView([center.lat, center.lng], 15);
		L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png').addTo(leafletMap);

		const icon = L.divIcon({
			html: `<div style="width:16px;height:16px;background:#4f46e5;border:3px solid white;border-radius:50%;box-shadow:0 2px 8px rgba(79,70,229,0.5)"></div>`,
			iconSize: [16, 16], iconAnchor: [8, 8], className: ''
		});
		L.marker([center.lat, center.lng], { icon }).addTo(leafletMap);
	}

	onDestroy(() => {
		unsub?.();
		leafletMap?.remove();
		if (notesDebounce) clearTimeout(notesDebounce);
		if (milesDebounce) clearTimeout(milesDebounce);
	});

	// ── Helpers ───────────────────────────────────────────────────────────────
	function formatTime(date: Date) {
		return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
	}

	function isCoordinateFallback(value: string | null | undefined) {
		if (!value) return false;
		return /^-?\d+(\.\d+)?,\s*-?\d+(\.\d+)?$/.test(value.trim());
	}

	function displayLocationName(value: string | null | undefined) {
		return isCoordinateFallback(value) ? null : value;
	}

	function getGPS(): Promise<GeolocationCoordinates> {
		return new Promise((resolve, reject) => {
			if (!navigator.geolocation) { reject(new Error('Geolocation not supported')); return; }
			const timer = setTimeout(() => {
				navigator.geolocation.clearWatch(watchId);
				reject({ code: 3 } as GeolocationPositionError);
			}, 20000);
			const watchId = navigator.geolocation.watchPosition(
				(pos) => {
					clearTimeout(timer);
					navigator.geolocation.clearWatch(watchId);
					resolve(pos.coords);
				},
				(err) => {
					if (err.code === 2) return;
					clearTimeout(timer);
					navigator.geolocation.clearWatch(watchId);
					reject(err);
				},
				{ enableHighAccuracy: true, maximumAge: 0 }
			);
		});
	}

	// ── Check In ──────────────────────────────────────────────────────────────
	async function handleCheckIn() {
		checkingIn = true;
		gpsError = '';

		let lat: number | null = null;
		let lng: number | null = null;
		let accuracy: number | null = null;

		try {
			const coords = await getGPS();
			lat = coords.latitude;
			lng = coords.longitude;
			accuracy = coords.accuracy;
			gpsCoords = { lat, lng };
		} catch (err: unknown) {
			const e = err as GeolocationPositionError;
			if (e?.code === 1) gpsError = 'Location permission denied — please allow location access in your browser and try again.';
			else if (e?.code === 3) gpsError = 'GPS timed out — checking in without location.';
			else gpsError = 'GPS unavailable — checking in without location.';
		}

		const timestamp = new Date().toISOString();
		checkInTime = formatTime(new Date(timestamp));

		if (navigator.onLine) {
			try {
				const res = await fetch('/api/checkin', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ projectId: data.project.id, lat, lng, accuracy })
				});
				if (!res.ok) throw new Error();
				const json = await res.json();
				checkinId = json.checkin.id;
				locationName = json.checkin.locationName ?? '';
			} catch {
				await enqueue({ type: 'checkin', localJobId, payload: { projectId: data.project.id, lat, lng, accuracy, timestamp } });
			}
		} else {
			await enqueue({ type: 'checkin', localJobId, payload: { projectId: data.project.id, lat, lng, accuracy, timestamp } });
		}

		checkedIn = true;
		checkingIn = false;
	}

	// ── Project switch — auto-save active task then switch ───────────────────
	async function handleProjectChange(e: Event) {
		const newId = (e.target as HTMLSelectElement).value || null;
		if (activeTask) await handleTaskDone();
		selectedProjectId = newId;
	}

	// ── Task: tap from list → go active (auto-save previous if any) ──────────
	async function handleTaskTap(task: (typeof data.tasks)[0]) {
		if (!selectedProjectId || !selectedProject || checkedOut) return;
		// Auto-save any open quantity task before switching
		if (activeTask) await handleTaskDone();
		const nextTask: ActiveTask = {
			taskId: task.id,
			taskName: task.name,
			requiresQuantity: task.requiresQuantity,
			qty: 1,
			notes: '',
			projectId: selectedProjectId,
			projectLabel: `${selectedProject.clientName}: ${selectedProject.projectName}`
		};
		activeTask = nextTask;
		activePhotos = [];
	}

	function clearActiveTaskDraft() {
		for (const photo of activePhotos) {
			if (photo.url.startsWith('blob:')) URL.revokeObjectURL(photo.url);
		}
		activeTask = null;
		activePhotos = [];
	}

	function handleCancelActiveTask() {
		clearActiveTaskDraft();
	}

	// ── Task: Done button → save and return to list ───────────────────────────
	async function handleTaskDone() {
		if (!activeTask) return;

		let lat: number | null = null, lng: number | null = null, accuracy: number | null = null;
		try {
			const coords = await getGPS();
			lat = coords.latitude; lng = coords.longitude; accuracy = coords.accuracy;
		} catch {
			if (gpsCoords) { lat = gpsCoords.lat; lng = gpsCoords.lng; }
		}

		const localTaskId = crypto.randomUUID();
		const completedAt = new Date().toISOString();
		let savedJobTaskId = localTaskId;
		let savedLocationName: string | null = null;
		let taskQueuedLocally = !checkinId;

		if (navigator.onLine && checkinId) {
			try {
				const res = await fetch('/api/job-tasks', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({
						checkinId,
						taskId: activeTask.taskId,
						lat, lng, accuracy,
						projectId: activeTask.projectId,
						quantity: activeTask.qty,
						notes: activeTask.notes,
						completedAt
					})
				});
				if (!res.ok) throw new Error();
				const json = await res.json();
				savedJobTaskId = json.jobTask.id;
				savedLocationName = json.jobTask.locationName ?? null;
				taskQueuedLocally = false;
			} catch {
				await enqueue({
					type: 'tasks',
					localJobId,
					serverCheckinId: checkinId ?? undefined,
					payload: {
						localTaskId,
						taskId: activeTask.taskId,
						quantity: activeTask.qty,
						notes: activeTask.notes,
						lat,
						lng,
						accuracy,
						projectId: activeTask.projectId,
						completedAt
					}
				});
			}
		} else {
			await enqueue({
				type: 'tasks',
				localJobId,
				serverCheckinId: checkinId ?? undefined,
				payload: {
					localTaskId,
					taskId: activeTask.taskId,
					quantity: activeTask.qty,
					notes: activeTask.notes,
					lat,
					lng,
					accuracy,
					projectId: activeTask.projectId,
					completedAt
				}
			});
		}

		// upload photos
		if (activePhotos.length > 0) {
			for (let i = 0; i < activePhotos.length; i++) {
				const p = activePhotos[i];
				if (p.uploaded) continue;
				try {
					const compressed = await compressImage(p.file, 1200, 0.8);
					if (navigator.onLine && checkinId && !taskQueuedLocally) {
						const form = new FormData();
						form.append('file', compressed, p.file.name);
						form.append('checkinId', checkinId);
						form.append('jobTaskId', savedJobTaskId);
						form.append('timestamp', completedAt);
						const res = await fetch('/api/photos', { method: 'POST', body: form });
						if (!res.ok) throw new Error();
					} else {
						const base64 = await fileToBase64(compressed);
						await enqueue({
							type: 'photo',
							localJobId,
							serverCheckinId: checkinId ?? undefined,
							payload: {
								localTaskId,
								serverJobTaskId: taskQueuedLocally ? null : savedJobTaskId,
								base64,
								filename: compressed.name,
								mimeType: compressed.type || 'image/jpeg',
								timestamp: completedAt
							}
						});
					}
				} catch {
					try {
						const compressed = await compressImage(p.file, 1200, 0.8);
						const base64 = await fileToBase64(compressed);
						await enqueue({
							type: 'photo',
							localJobId,
							serverCheckinId: checkinId ?? undefined,
							payload: {
								localTaskId,
								serverJobTaskId: taskQueuedLocally ? null : savedJobTaskId,
								base64,
								filename: compressed.name,
								mimeType: compressed.type || 'image/jpeg',
								timestamp: completedAt
							}
						});
					} catch {
						// non-fatal
					}
				}
			}
		}

		completedTasks = [...completedTasks, {
			jobTaskId: savedJobTaskId,
			taskId: activeTask.taskId,
			taskName: activeTask.taskName,
			qty: activeTask.qty,
			notes: activeTask.notes,
			projectId: activeTask.projectId,
			projectLabel: activeTask.projectLabel,
			locationName: savedLocationName
		}];

		clearActiveTaskDraft();
	}

	// ── Task: remove from completed list ─────────────────────────────────────
	async function handleRemoveCompleted(jobTaskId: string) {
		completedTasks = completedTasks.filter(t => t.jobTaskId !== jobTaskId);
		if (navigator.onLine) {
			fetch('/api/job-tasks', {
				method: 'DELETE',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ jobTaskId })
			}).catch(() => {});
		}
	}

	// ── Miles auto-save ───────────────────────────────────────────────────────
	function handleMilesInput(field: 'start' | 'end', raw: string) {
		const val = raw === '' ? null : parseInt(raw, 10);
		if (field === 'start') startMiles = isNaN(val as number) ? null : val;
		else endMiles = isNaN(val as number) ? null : val;

		if (milesDebounce) clearTimeout(milesDebounce);
		milesDebounce = setTimeout(() => saveMiles(), 800);
	}

	async function saveMiles() {
		if (!checkinId || !navigator.onLine) return;
		fetch('/api/checkin', {
			method: 'PATCH',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ checkinId, startMiles, endMiles })
		}).catch(() => {});
	}

	// ── Photos ────────────────────────────────────────────────────────────────
	function handlePhotoSelect(e: Event) {
		const input = e.target as HTMLInputElement;
		if (!input.files) return;
		for (const file of input.files) {
			activePhotos = [...activePhotos, { url: URL.createObjectURL(file), file, uploaded: false, jobTaskId: null }];
		}
		input.value = '';
	}

	function removePhoto(url: string) {
		const idx = activePhotos.findIndex(p => p.url === url);
		if (idx === -1) return;
		if (activePhotos[idx].url.startsWith('blob:')) URL.revokeObjectURL(activePhotos[idx].url);
		activePhotos = activePhotos.filter((_, i) => i !== idx);
	}

	function fileToBase64(file: File): Promise<string> {
		return new Promise((resolve, reject) => {
			const reader = new FileReader();
			reader.onload = () => {
				const result = reader.result;
				if (typeof result !== 'string') {
					reject(new Error('Failed to read file'));
					return;
				}
				const [, base64 = ''] = result.split(',', 2);
				resolve(base64);
			};
			reader.onerror = () => reject(reader.error ?? new Error('Failed to read file'));
			reader.readAsDataURL(file);
		});
	}

	// ── Check Out ─────────────────────────────────────────────────────────────
	async function handleCheckOut() {
		if (checkingOut || checkedOut) return;
		checkoutError = '';
		checkingOut = true;

		// if there's an active task, save it first
		if (activeTask) await handleTaskDone();

		const now = new Date();
		const timestamp = now.toISOString();
		checkOutTime = formatTime(now);

		let lat: number | null = null;
		let lng: number | null = null;
		try {
			const coords = await getGPS();
			lat = coords.latitude;
			lng = coords.longitude;
		} catch { /* ok */ }

		if (navigator.onLine && checkinId) {
			try {
				const res = await fetch('/api/checkout', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ checkinId, lat, lng, timestamp })
				});
				if (!res.ok) throw new Error();
			} catch {
				await enqueue({
					type: 'checkout',
					localJobId,
					serverCheckinId: checkinId ?? undefined,
					payload: { lat, lng, timestamp }
				});
			}
		} else {
			await enqueue({
				type: 'checkout',
				localJobId,
				serverCheckinId: checkinId ?? undefined,
				payload: { lat, lng, timestamp }
			});
		}

		checkedOut = true;
		checkingOut = false;

		await new Promise(r => setTimeout(r, 2000));
		checkedIn = false;
		checkedOut = false;
		checkInTime = '';
		checkOutTime = '';
		checkinId = null;
		localJobId = crypto.randomUUID();
		completedTasks = [];
		activeTask = null;
		activePhotos = [];
		selectedProjectId = null;
		gpsError = '';
		locationName = '';
		startMiles = null;
		endMiles = null;
	}

	// ── Image helpers ─────────────────────────────────────────────────────────
	function compressImage(file: File, maxPx: number, quality: number): Promise<File> {
		return new Promise((resolve) => {
			const img = new Image();
			const url = URL.createObjectURL(file);
			img.onload = () => {
				URL.revokeObjectURL(url);
				let { width, height } = img;
				if (width > maxPx || height > maxPx) {
					if (width > height) { height = Math.round((height * maxPx) / width); width = maxPx; }
					else { width = Math.round((width * maxPx) / height); height = maxPx; }
				}
				const canvas = document.createElement('canvas');
				canvas.width = width; canvas.height = height;
				canvas.getContext('2d')!.drawImage(img, 0, 0, width, height);
				canvas.toBlob((blob) => {
					resolve(new File([blob!], file.name, { type: 'image/jpeg' }));
				}, 'image/jpeg', quality);
			};
			img.src = url;
		});
	}
</script>

<svelte:head>
	<title>JT SWPPP | {data.project.projectName}</title>
</svelte:head>

<div class="text-slate-900 pb-48 min-h-screen bg-[#fcfcfd]" style="font-family: 'Plus Jakarta Sans', sans-serif;">

	<!-- Header -->
	<header class="px-6 pt-8 pb-5 flex justify-between items-center bg-white sticky top-0 z-10 shadow-sm border-b border-slate-100">
		<div class="min-w-0 flex-1">
			{#if checkedIn}
				<div class="flex items-center gap-2 mb-0.5">
					{#if !checkedOut}
						<div class="relative flex h-2.5 w-2.5 shrink-0">
							<span class="animate-ping absolute inline-flex h-full w-full rounded-full bg-indigo-400 opacity-75"></span>
							<span class="relative inline-flex rounded-full h-2.5 w-2.5 bg-indigo-500"></span>
						</div>
					{/if}
					<p class="text-[11px] font-bold {checkedOut ? 'text-emerald-600' : 'text-indigo-600'} uppercase tracking-widest">
						{checkedOut ? `Checked Out · ${checkOutTime}` : `Checked In · ${checkInTime}`}
					</p>
				</div>
				{#if locationName}
					<p class="text-xs font-semibold text-slate-400 truncate">{locationName}</p>
				{/if}
			{:else}
				<h1 class="text-xl font-extrabold tracking-tight text-slate-900 leading-tight">{data.project.projectName}</h1>
				<p class="text-[11px] font-bold text-indigo-500 uppercase tracking-widest mt-0.5">{data.project.clientName}</p>
			{/if}
		</div>
		<form method="POST" action="/logout">
			<button type="submit" aria-label="Log out" class="h-10 w-10 rounded-full bg-slate-100 flex items-center justify-center text-slate-500 hover:bg-slate-200 transition-colors ml-4 shrink-0">
				<svg xmlns="http://www.w3.org/2000/svg" class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
					<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path><polyline points="16 17 21 12 16 7"></polyline><line x1="21" y1="12" x2="9" y2="12"></line>
				</svg>
			</button>
		</form>
	</header>

	<!-- Sync banner -->
	{#if syncStatus === 'offline'}
		<div class="mx-4 mt-4 px-4 py-3 bg-slate-900 rounded-2xl flex items-center gap-2">
			<svg xmlns="http://www.w3.org/2000/svg" class="w-3.5 h-3.5 text-slate-400 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="1" y1="1" x2="23" y2="23"></line><path d="M16.72 11.06A10.94 10.94 0 0 1 19 12.55"></path><path d="M5 12.55a10.94 10.94 0 0 1 5.17-2.39"></path><path d="M10.71 5.05A16 16 0 0 1 22.56 9"></path><path d="M1.42 9a15.91 15.91 0 0 1 4.7-2.88"></path><path d="M8.53 16.11a6 6 0 0 1 6.95 0"></path><line x1="12" y1="20" x2="12.01" y2="20"></line></svg>
			<span class="text-xs font-bold text-slate-300">Offline — saved locally, will sync when back online</span>
		</div>
	{:else if syncStatus === 'syncing'}
		<div class="mx-4 mt-4 px-4 py-3 bg-indigo-50 border border-indigo-100 rounded-2xl flex items-center gap-2">
			<svg xmlns="http://www.w3.org/2000/svg" class="w-3.5 h-3.5 text-indigo-500 shrink-0 animate-spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"></polyline><polyline points="1 20 1 14 7 14"></polyline><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"></path></svg>
			<span class="text-xs font-bold text-indigo-600">Syncing {syncPending} item{syncPending !== 1 ? 's' : ''}...</span>
		</div>
	{:else if syncStatus === 'error'}
		<div class="mx-4 mt-4 px-4 py-3 bg-rose-50 border border-rose-100 rounded-2xl flex items-center gap-2">
			<svg xmlns="http://www.w3.org/2000/svg" class="w-3.5 h-3.5 text-rose-500 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>
			<span class="text-xs font-bold text-rose-600">Sync error — will retry when online</span>
		</div>
	{/if}

	{#if gpsError}
		<div class="mx-4 mt-4 px-4 py-3 bg-amber-50 border border-amber-200 rounded-2xl text-xs font-semibold text-amber-700">
			{gpsError}
		</div>
	{/if}

	<!-- Pre Check-in: map + button -->
	{#if !checkedIn}
		<section class="px-4 mt-6">
			<div class="h-48 w-full rounded-[2rem] overflow-hidden relative mb-4 border border-slate-100">
				<div bind:this={mapContainer} class="absolute inset-0 z-0"></div>
				<div class="absolute bottom-3 left-3 right-3 z-10 bg-white/85 backdrop-blur-md py-2.5 px-4 rounded-xl border border-white/60 shadow-sm">
					{#if gpsCoords}
						<span class="text-[11px] font-bold text-indigo-600 flex items-center gap-1.5">
							<span class="inline-block w-2 h-2 rounded-full bg-indigo-500"></span>
							GPS locked · {gpsCoords.lat.toFixed(4)}, {gpsCoords.lng.toFixed(4)}
						</span>
					{:else if data.project.address}
						<span class="text-[11px] font-bold text-slate-600">{data.project.address}</span>
					{:else}
						<span class="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Locating…</span>
					{/if}
				</div>
			</div>

			<button
				onclick={handleCheckIn}
				disabled={checkingIn}
				class="w-full h-16 rounded-[1.5rem] bg-indigo-600 text-white font-extrabold tracking-widest text-sm shadow-xl shadow-indigo-200 active:scale-[0.98] transition-transform flex items-center justify-center gap-3 disabled:opacity-70"
			>
				<svg xmlns="http://www.w3.org/2000/svg" class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"></path><circle cx="12" cy="10" r="3"></circle></svg>
				{checkingIn ? 'LOCATING & CHECKING IN...' : 'CHECK IN TO SITE'}
			</button>
		</section>
	{/if}

	<!-- Post Check-in -->
	{#if checkedIn}
		<section class="px-4 mt-5 space-y-4">

			<!-- Mileage — compact single row -->
			<div class="border border-slate-100 rounded-2xl bg-white shadow-sm px-4 py-2.5 flex items-center gap-3">
				<svg xmlns="http://www.w3.org/2000/svg" class="w-3.5 h-3.5 text-indigo-400 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="1" y="3" width="15" height="13" rx="1"></rect><path d="M16 8h4l3 5v3h-7V8z"></path><circle cx="5.5" cy="18.5" r="2.5"></circle><circle cx="18.5" cy="18.5" r="2.5"></circle></svg>
				<span class="text-[11px] font-bold text-slate-400 uppercase tracking-widest shrink-0">Start</span>
				<input
					type="number"
					inputmode="numeric"
					min="0"
					step="1"
					disabled={checkedOut}
					value={startMiles ?? ''}
					oninput={(e) => handleMilesInput('start', (e.target as HTMLInputElement).value)}
					placeholder="0"
					class="w-20 bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-xs font-semibold text-slate-700 placeholder-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500/50 disabled:opacity-60 text-center"
				/>
				<span class="text-[11px] font-bold text-slate-400 uppercase tracking-widest shrink-0">End</span>
				<input
					type="number"
					inputmode="numeric"
					min="0"
					step="1"
					disabled={checkedOut}
					value={endMiles ?? ''}
					oninput={(e) => handleMilesInput('end', (e.target as HTMLInputElement).value)}
					placeholder="0"
					class="w-20 bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-xs font-semibold text-slate-700 placeholder-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500/50 disabled:opacity-60 text-center"
				/>
				{#if startMiles != null && endMiles != null && endMiles >= startMiles}
					<span class="ml-auto text-[11px] font-semibold text-indigo-500 shrink-0">{endMiles - startMiles} mi</span>
				{:else if startMiles != null && endMiles != null && endMiles < startMiles}
					<span class="ml-auto text-[11px] font-semibold text-amber-500 shrink-0">End &lt; start</span>
				{/if}
			</div>

			<!-- ── Job selector + task list (always visible) ── -->
			<div class="border border-slate-100 rounded-2xl bg-white shadow-sm overflow-hidden">
				<!-- Job dropdown -->
				<div class="px-4 py-2.5 border-b border-slate-100 flex items-center gap-2 {!selectedProjectId && !checkedOut ? 'bg-amber-50' : ''}">
					<svg xmlns="http://www.w3.org/2000/svg" class="w-3.5 h-3.5 shrink-0 {!selectedProjectId && !checkedOut ? 'text-amber-500' : 'text-indigo-400'}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="7" width="20" height="14" rx="2" ry="2"></rect><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"></path></svg>
					<select
						id="job-select"
						value={selectedProjectId}
						onchange={handleProjectChange}
						disabled={checkedOut}
						class="text-xs font-bold bg-transparent border-none outline-none w-full cursor-pointer disabled:opacity-50 {!selectedProjectId && !checkedOut ? 'text-amber-700' : 'text-slate-700'}"
					>
						<option value={null}>{!selectedProjectId && !checkedOut ? '⚠ Select a job to begin' : '— Select a job —'}</option>
						{#each data.allProjects as p}
							<option value={p.id}>{p.clientName}: {p.projectName}</option>
						{/each}
					</select>
				</div>

				<!-- Task list — always visible, active task expands inline -->
				{#if selectedProjectId && pendingTasks.length > 0}
					<div class="divide-y divide-slate-50">
						{#each pendingTasks as task}
							{#if activeTask?.taskId === task.id && activeTask?.projectId === selectedProjectId}
								<!-- Active task row — expanded inline -->
								<div class="bg-indigo-50/60">
									<div class="flex items-center gap-2 px-4 py-3">
										<span class="w-4 h-4 rounded shrink-0 border-2 border-indigo-500 bg-indigo-500 flex items-center justify-center">
											<svg xmlns="http://www.w3.org/2000/svg" class="w-2.5 h-2.5 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg>
										</span>
										<span class="text-xs font-bold text-indigo-700 flex-1 uppercase tracking-wide">{task.name}</span>
										<span class="px-2 py-0.5 rounded-full bg-indigo-500 text-white text-[10px] font-bold uppercase tracking-wider shrink-0">Active</span>
										<button
											type="button"
											onclick={handleTaskDone}
											aria-label="Save task"
											class="w-7 h-7 rounded-full bg-emerald-500 flex items-center justify-center text-white active:scale-95 transition-transform shrink-0 shadow-sm"
										>
											<svg xmlns="http://www.w3.org/2000/svg" class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>
										</button>
										<button
											type="button"
											onclick={handleCancelActiveTask}
											aria-label="Cancel"
											class="w-7 h-7 rounded-full bg-slate-200 flex items-center justify-center text-slate-500 active:scale-95 transition-transform shrink-0"
										>
											<svg xmlns="http://www.w3.org/2000/svg" class="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
										</button>
									</div>
									<div class="px-4 pb-4 space-y-3">
										<!-- Qty stepper — only if requiresQuantity -->
										{#if activeTask.requiresQuantity}
											<div class="flex items-center gap-3">
												<span class="text-[11px] font-bold text-slate-400 uppercase tracking-widest shrink-0">Qty</span>
												<button
													type="button"
													onclick={() => { if (activeTask && activeTask.qty > 1) activeTask = { ...activeTask, qty: activeTask.qty - 1 }; }}
													class="w-8 h-8 rounded-lg bg-white flex items-center justify-center text-slate-600 text-base font-bold active:scale-95 transition-transform disabled:opacity-40 shadow-sm"
													disabled={!activeTask || activeTask.qty <= 1}
												>−</button>
												<span class="text-base font-extrabold text-slate-800 w-6 text-center tabular-nums">{activeTask.qty}</span>
												<button
													type="button"
													onclick={() => { if (activeTask) activeTask = { ...activeTask, qty: activeTask.qty + 1 }; }}
													class="w-8 h-8 rounded-lg bg-white flex items-center justify-center text-slate-600 text-base font-bold active:scale-95 transition-transform shadow-sm"
												>+</button>
											</div>
										{/if}
										<!-- Notes — always shown -->
										<textarea
											value={activeTask.notes}
											oninput={(e) => { if (activeTask) activeTask = { ...activeTask, notes: (e.target as HTMLTextAreaElement).value }; }}
											class="w-full bg-white border border-slate-200 rounded-xl p-3 text-sm font-medium text-slate-700 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/50 resize-none h-20"
											placeholder="Notes…"
										></textarea>
										<!-- Photos — always shown -->
										<div class="flex items-center gap-2 overflow-x-auto pb-1" style="-ms-overflow-style: none; scrollbar-width: none;">
											{#each activePhotos as photo}
												<div class="h-16 w-16 shrink-0 rounded-xl bg-slate-200 overflow-hidden relative shadow-sm">
													<img src={photo.url} class="w-full h-full object-cover" alt="task" />
													<button
														onclick={() => removePhoto(photo.url)}
														aria-label="Remove photo"
														class="absolute top-1 right-1 bg-black/40 backdrop-blur-md rounded-full p-0.5 text-white active:scale-95 transition-transform"
													>
														<svg xmlns="http://www.w3.org/2000/svg" class="w-2.5 h-2.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
													</button>
												</div>
											{/each}
											<button
												onclick={() => photoInput.click()}
												class="h-16 w-16 shrink-0 rounded-xl border-2 border-dashed border-slate-200 bg-white flex flex-col items-center justify-center text-slate-400 active:scale-95 transition-transform"
											>
												<svg xmlns="http://www.w3.org/2000/svg" class="w-4 h-4 text-slate-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"></path><circle cx="12" cy="13" r="4"></circle></svg>
												<span class="text-[9px] font-bold uppercase tracking-wider text-slate-400 mt-0.5">Add</span>
											</button>
											<input bind:this={photoInput} type="file" accept="image/*" capture="environment" multiple class="hidden" onchange={handlePhotoSelect} />
										</div>
									</div>
								</div>
							{:else}
								<!-- Normal task row -->
								<button
									type="button"
									disabled={checkedOut}
									onclick={() => handleTaskTap(task)}
									class="w-full flex items-center gap-3 px-4 py-3 text-left transition-colors active:bg-slate-50 disabled:cursor-default disabled:opacity-40"
								>
									<span class="w-4 h-4 rounded shrink-0 border-2 border-slate-300 bg-white"></span>
									<span class="text-xs font-semibold text-slate-700 flex-1">{task.name}</span>
									<svg xmlns="http://www.w3.org/2000/svg" class="w-3.5 h-3.5 text-slate-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg>
								</button>
							{/if}
						{/each}
					</div>
				{:else if selectedProjectId && pendingTasks.length === 0}
					<div class="px-4 py-3 flex items-center gap-2">
						<svg xmlns="http://www.w3.org/2000/svg" class="w-4 h-4 text-emerald-400 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>
						<p class="text-xs font-semibold text-slate-400">All tasks done for this job</p>
					</div>
				{:else}
					<div class="px-4 py-3 flex items-center gap-2">
						<svg xmlns="http://www.w3.org/2000/svg" class="w-4 h-4 text-slate-300 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="8" y1="6" x2="21" y2="6"></line><line x1="8" y1="12" x2="21" y2="12"></line><line x1="8" y1="18" x2="21" y2="18"></line><line x1="3" y1="6" x2="3.01" y2="6"></line><line x1="3" y1="12" x2="3.01" y2="12"></line><line x1="3" y1="18" x2="3.01" y2="18"></line></svg>
						<p class="text-xs font-semibold text-slate-400">Select a job to see tasks</p>
					</div>
				{/if}
			</div>

			<!-- ── Completed today ── -->
			{#if completedTasks.length > 0}
				<div class="border border-slate-100 rounded-2xl bg-white shadow-sm overflow-hidden">
					<div class="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
						<span class="text-[11px] font-bold text-slate-400 uppercase tracking-widest">Completed Today</span>
						<span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-600 text-[11px] font-bold">{completedTasks.length}</span>
					</div>
					<div class="divide-y divide-slate-50">
						{#each completedTasks as ct}
							<div class="flex items-center gap-3 px-5 py-3.5">
								<span class="w-5 h-5 rounded shrink-0 flex items-center justify-center bg-emerald-500 border-2 border-emerald-500">
									<svg xmlns="http://www.w3.org/2000/svg" class="w-3 h-3 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>
								</span>
								<div class="flex-1 min-w-0">
									<p class="text-sm font-semibold text-slate-700 truncate">{ct.taskName}</p>
									<p class="text-[11px] text-slate-400 truncate">{ct.projectLabel} · ×{ct.qty}</p>
										{#if displayLocationName(ct.locationName)}
											<p class="text-[10px] text-slate-400 truncate flex items-center gap-1 mt-0.5">
												<svg xmlns="http://www.w3.org/2000/svg" class="w-2.5 h-2.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"></path><circle cx="12" cy="10" r="3"></circle></svg>
												{displayLocationName(ct.locationName)}
											</p>
										{/if}
								</div>
								{#if !checkedOut}
									<button
										type="button"
										onclick={() => handleRemoveCompleted(ct.jobTaskId)}
										aria-label="Remove"
										class="shrink-0 w-7 h-7 rounded-full bg-rose-50 flex items-center justify-center text-rose-400 active:scale-95 transition-transform"
									>
										<svg xmlns="http://www.w3.org/2000/svg" class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
									</button>
								{/if}
							</div>
						{/each}
					</div>
				</div>
			{/if}

		</section>
	{/if}

	<!-- Bottom Nav -->
	<nav class="fixed bottom-0 left-0 right-0 bg-white/90 backdrop-blur-xl border-t border-slate-100 flex z-30">
		<a href="/app/job/quick" class="flex-1 flex flex-col items-center justify-center gap-1 py-3 text-indigo-600 transition-colors">
			<svg xmlns="http://www.w3.org/2000/svg" class="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"></path><circle cx="12" cy="10" r="3"></circle></svg>
			<span class="text-[10px] font-bold uppercase tracking-wider">Check In</span>
		</a>
		<a href="/app/history" class="flex-1 flex flex-col items-center justify-center gap-1 py-3 text-slate-400 hover:text-slate-600 transition-colors">
			<svg xmlns="http://www.w3.org/2000/svg" class="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>
			<span class="text-[10px] font-bold uppercase tracking-wider">History</span>
		</a>
		<a href="/app/summary" class="flex-1 flex flex-col items-center justify-center gap-1 py-3 text-slate-400 hover:text-slate-600 transition-colors">
			<svg xmlns="http://www.w3.org/2000/svg" class="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"></path><rect x="9" y="3" width="6" height="4" rx="1" ry="1"></rect><line x1="9" y1="12" x2="15" y2="12"></line><line x1="9" y1="16" x2="13" y2="16"></line></svg>
			<span class="text-[10px] font-bold uppercase tracking-wider">Summary</span>
		</a>
	</nav>

	<!-- Checkout footer -->
	{#if checkedIn}
		<footer class="fixed bottom-[64px] left-0 right-0 px-6 pb-3 pt-2 bg-white/80 backdrop-blur-xl border-t border-slate-100 z-20">
			{#if !checkedOut}
				{#if checkoutError}
					<p class="text-xs font-bold text-rose-500 text-center mb-2">{checkoutError}</p>
				{/if}
				<button
					onclick={handleCheckOut}
					disabled={checkingOut}
					class="w-full h-14 rounded-[1.5rem] bg-indigo-600 text-white font-extrabold tracking-widest text-sm shadow-xl shadow-indigo-200 active:scale-[0.98] transition-all flex items-center justify-center gap-3 disabled:opacity-70"
				>
					{#if !checkingOut}
						<span class="relative flex h-3 w-3 mr-1">
							<span class="animate-ping absolute inline-flex h-full w-full rounded-full bg-white opacity-40"></span>
							<span class="relative inline-flex rounded-full h-3 w-3 bg-white"></span>
						</span>
					{/if}
					{checkingOut ? 'SAVING & CHECKING OUT...' : 'COMPLETE & CHECK OUT'}
				</button>
			{:else}
				<div class="w-full h-14 rounded-[1.5rem] {checkinId ? 'bg-emerald-500 shadow-emerald-200' : 'bg-slate-700 shadow-slate-300'} text-white font-extrabold tracking-widest text-sm shadow-xl flex items-center justify-center gap-2">
					{#if checkinId}
						<svg xmlns="http://www.w3.org/2000/svg" class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>
						CHECKED OUT & SYNCED
					{:else}
						<svg xmlns="http://www.w3.org/2000/svg" class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v14a2 2 0 0 1-2 2z"></path><polyline points="17 21 17 13 7 13 7 21"></polyline><polyline points="7 3 7 8 15 8"></polyline></svg>
						SAVED LOCALLY — WILL SYNC
					{/if}
				</div>
			{/if}
		</footer>
	{/if}

</div>
