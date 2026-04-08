<script lang="ts">
	import { onDestroy, onMount, tick } from 'svelte';
	import { page } from '$app/stores';
	import { goto } from '$app/navigation';
	import type { Map as LeafletMap } from 'leaflet';
	import type { PageData } from './$types';
	let { data }: { data: PageData } = $props();

	type ReportsTab = 'timesheets' | 'summary' | 'weekly';

	const VIEWS = ['view-dashboard', 'view-records', 'view-reports', 'view-data', 'view-settings'] as const;
	const initialViewParam = $page.url.searchParams.get('view') ?? '';
	const initialView = VIEWS.includes(initialViewParam as (typeof VIEWS)[number]) ? initialViewParam : 'view-dashboard';
	const normalizedInitialView = initialView === 'view-records' ? 'view-reports' : initialView;
	let activeView = $state((['view-team', 'view-builders', 'view-jobs'].includes(normalizedInitialView) ? 'view-data' : normalizedInitialView) as string);
	let activeDataTab = $state<'team' | 'builders' | 'jobs' | 'tasks'>('team');
	let reportsTab = $state<ReportsTab>(initialView === 'view-records' ? 'timesheets' : 'summary');

	function setView(id: string) {
		activeView = id;
		goto(`?view=${id}`, { replaceState: true, keepFocus: true, noScroll: true });
	}

	function openReports(tab: ReportsTab = 'timesheets') {
		reportsTab = tab;
		setView('view-reports');
	}
	let mapVisible = $state(false);
	let sidebarOpen = $state(false);
	// Snapshot data into local state so we can update optimistically
	const initialRecords = data.records;
	let selectedCheckinId = $state<string | null>(initialRecords[0]?.checkin.id ?? null);
	let records = $state(initialRecords);
	let metrics = $state(data.metrics);
	let liveIndicator = $state(false);

	// ── Live polling ──────────────────────────────────────────────────────
	async function pollRecords() {
		try {
			const res = await fetch('/api/admin/records');
			if (!res.ok) return;
			const fresh = await res.json();

			// Merge: keep optimistic status updates already made locally
			const statusOverrides = new Map(
				records.map(r => [r.checkin.id, r.accounting?.qbSyncStatus])
			);
			records = fresh.records.map((r: typeof records[0]) => {
				const override = statusOverrides.get(r.checkin.id);
				if (override && r.accounting) return { ...r, accounting: { ...r.accounting, qbSyncStatus: override } };
				return r;
			});
			metrics = fresh.metrics;

			// Flash the live indicator
			liveIndicator = true;
			setTimeout(() => liveIndicator = false, 800);
		} catch {
			// silently ignore network errors
		}
	}

	let pollInterval: ReturnType<typeof setInterval>;
	onMount(() => { pollInterval = setInterval(pollRecords, 15000); });
	onDestroy(() => { clearInterval(pollInterval); adminMap?.remove(); });

	// ── Admin Live Map ─────────────────────────────────────────────────────
	let adminMapContainer: HTMLDivElement = $state()!;
	let adminMap: LeafletMap | null = null;
	let adminMapMarkers: import('leaflet').Marker[] = [];

	async function initAdminMap() {
		if (adminMap) { refreshAdminMapMarkers(); return; }
		await tick();
		if (!adminMapContainer) return;
		const L = await import('leaflet');
		await import('leaflet/dist/leaflet.css');

		adminMap = L.map(adminMapContainer, { zoomControl: true, attributionControl: false }).setView([39.5, -111.5], 7);
		L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png').addTo(adminMap);
		refreshAdminMapMarkers();
	}

	function refreshAdminMapMarkers() {
		if (!adminMap) return;
		import('leaflet').then(L => {
			adminMapMarkers.forEach(m => m.remove());
			adminMapMarkers = [];
			const active = records.filter(r => r.checkin.lat && !r.checkout);
			const all = records.filter(r => r.checkin.lat && r.checkout);

			for (const r of all) {
				const icon = L.divIcon({
					html: `<div style="width:10px;height:10px;background:#94a3b8;border:2px solid white;border-radius:50%;box-shadow:0 1px 4px rgba(0,0,0,0.2)"></div>`,
					iconSize: [10, 10], iconAnchor: [5, 5], className: ''
				});
				const m = L.marker([r.checkin.lat!, r.checkin.lng!], { icon })
					.bindPopup(`<b>${r.user.name}</b><br/>${r.project.clientName}`)
					.addTo(adminMap!);
				adminMapMarkers.push(m);
			}

			for (const r of active) {
				const icon = L.divIcon({
					html: `<div style="width:14px;height:14px;background:#4f46e5;border:3px solid white;border-radius:50%;box-shadow:0 2px 8px rgba(79,70,229,0.6)"><div style="position:absolute;inset:0;border-radius:50%;background:#818cf8;animation:ping 1s cubic-bezier(0,0,0.2,1) infinite;opacity:0.4"></div></div>`,
					iconSize: [14, 14], iconAnchor: [7, 7], className: ''
				});
				const m = L.marker([r.checkin.lat!, r.checkin.lng!], { icon })
					.bindPopup(`<b>${r.user.name}</b> — Active<br/>${r.project.clientName}<br/>In: ${new Date(r.checkin.timestamp).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})}`)
					.addTo(adminMap!);
				adminMapMarkers.push(m);
			}

			if (active.length > 0) {
				const bounds = L.latLngBounds(active.map(r => [r.checkin.lat!, r.checkin.lng!]));
				adminMap!.fitBounds(bounds, { padding: [40, 40], maxZoom: 14 });
			}
		});
	}

	// Re-render markers when records update
	$effect(() => {
		if (adminMap && records) refreshAdminMapMarkers();
	});

	// Init map when panel is opened
	$effect(() => {
		if (mapVisible) initAdminMap();
	});

	// ── Shift Route Map ────────────────────────────────────────────────────
	let routeMapContainer: HTMLDivElement | null = $state(null);
	let routeMap: LeafletMap | null = null;
	let routeLoading = $state(false);
	let routeError = $state<string | null>(null);
	let routeShown = $state(false);

	// Destroy route map when detail panel closes
	$effect(() => {
		if (!detailRecord) {
			routeMap?.remove();
			routeMap = null;
			routeShown = false;
			routeError = null;
		}
	});

	function getTaskProjectLabel(task: { projectName?: string | null; clientName?: string | null }) {
		if (!task.projectName) return null;
		return task.clientName ? `${task.clientName}: ${task.projectName}` : task.projectName;
	}

	function getDistinctTaskProjects(taskList: Array<{ projectName?: string | null; clientName?: string | null }>) {
		return [...new Set(taskList.map(getTaskProjectLabel).filter((label): label is string => !!label))];
	}

	// Simple polyline decoder for OSRM encoded geometry
	function decodePolyline(encoded: string): [number, number][] {
		const coords: [number, number][] = [];
		let index = 0, lat = 0, lng = 0;
		while (index < encoded.length) {
			let b, shift = 0, result = 0;
			do { b = encoded.charCodeAt(index++) - 63; result |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
			lat += result & 1 ? ~(result >> 1) : result >> 1;
			shift = 0; result = 0;
			do { b = encoded.charCodeAt(index++) - 63; result |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
			lng += result & 1 ? ~(result >> 1) : result >> 1;
			coords.push([lat / 1e5, lng / 1e5]);
		}
		return coords;
	}

	async function showRoute(rec: typeof records[0]) {
		routeLoading = true;
		routeError = null;
		routeShown = true;

		// Collect ordered waypoints: check-in → tasks sorted by time → checkout
		type Waypoint = { lat: number; lng: number; label: string; color: string };
		const waypoints: Waypoint[] = [];

		if (rec.checkin.lat && rec.checkin.lng) {
			waypoints.push({ lat: rec.checkin.lat, lng: rec.checkin.lng, label: 'IN', color: '#4f46e5' });
		}

		const sortedTasks = [...rec.tasks]
			.filter(t => t.lat && t.lng)
			.sort((a, b) => new Date(a.completedAt!).getTime() - new Date(b.completedAt!).getTime());

		for (let i = 0; i < sortedTasks.length; i++) {
			const t = sortedTasks[i];
			waypoints.push({ lat: t.lat!, lng: t.lng!, label: String(i + 1), color: '#0ea5e9' });
		}

		if (rec.checkout?.lat && rec.checkout?.lng) {
			waypoints.push({ lat: rec.checkout.lat, lng: rec.checkout.lng, label: 'OUT', color: '#10b981' });
		}

		await tick();

		const L = await import('leaflet');
		await import('leaflet/dist/leaflet.css');

		if (!routeMapContainer) { routeLoading = false; return; }

		// Init or reset the route map
		if (routeMap) { routeMap.remove(); routeMap = null; }
		routeMap = L.map(routeMapContainer, { zoomControl: true, attributionControl: false });
		L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png').addTo(routeMap);

		if (waypoints.length < 2) {
			// Not enough points — just show what we have
			for (const wp of waypoints) {
				const icon = L.divIcon({ html: `<div style="background:${wp.color};color:white;font-size:9px;font-weight:800;width:22px;height:22px;border-radius:50%;border:2px solid white;box-shadow:0 1px 6px rgba(0,0,0,0.25);display:flex;align-items:center;justify-content:center">${wp.label}</div>`, iconSize: [22, 22], iconAnchor: [11, 11], className: '' });
				L.marker([wp.lat, wp.lng], { icon }).addTo(routeMap!);
			}
			if (waypoints.length === 1) routeMap.setView([waypoints[0].lat, waypoints[0].lng], 15);
			routeLoading = false;
			return;
		}

		// Fetch OSRM route
		try {
			const coords = waypoints.map(w => `${w.lng},${w.lat}`).join(';');
			const url = `https://router.project-osrm.org/route/v1/driving/${coords}?overview=full&geometries=polyline`;
			const res = await fetch(url);
			const data = await res.json();

			if (data.code === 'Ok' && data.routes?.[0]?.geometry) {
				const decoded = decodePolyline(data.routes[0].geometry);
				L.polyline(decoded, { color: '#4f46e5', weight: 4, opacity: 0.75 }).addTo(routeMap!);
			} else {
				// OSRM failed — draw straight lines as fallback
				const latlngs = waypoints.map(w => [w.lat, w.lng] as [number, number]);
				L.polyline(latlngs, { color: '#94a3b8', weight: 3, opacity: 0.6, dashArray: '6 4' }).addTo(routeMap!);
				routeError = 'Road routing unavailable — showing straight-line path';
			}
		} catch {
			const latlngs = waypoints.map(w => [w.lat, w.lng] as [number, number]);
			L.polyline(latlngs, { color: '#94a3b8', weight: 3, opacity: 0.6, dashArray: '6 4' }).addTo(routeMap!);
			routeError = 'Road routing unavailable — showing straight-line path';
		}

		// Add numbered markers on top of the polyline
		for (const wp of waypoints) {
			const icon = L.divIcon({ html: `<div style="background:${wp.color};color:white;font-size:9px;font-weight:800;width:22px;height:22px;border-radius:50%;border:2px solid white;box-shadow:0 1px 6px rgba(0,0,0,0.25);display:flex;align-items:center;justify-content:center">${wp.label}</div>`, iconSize: [22, 22], iconAnchor: [11, 11], className: '' });
			L.marker([wp.lat, wp.lng], { icon }).addTo(routeMap!);
		}

		const bounds = L.latLngBounds(waypoints.map(w => [w.lat, w.lng]));
		routeMap!.fitBounds(bounds, { padding: [32, 32] });
		routeLoading = false;
	}

	const titleMap: Record<string, string> = {
		'view-dashboard': 'Review & Export',
		'view-reports': 'Reports',
		'view-data': 'Data Management',
		'view-settings': 'Settings'
	};

	function formatTime(ts: string | Date | null) {
		if (!ts) return '—';
		return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
	}


	function formatDate(ts: string | Date | null) {
		if (!ts) return '—';
		const d = new Date(ts);
		const today = new Date();
		const yesterday = new Date(); yesterday.setDate(today.getDate() - 1);
		if (d.toDateString() === today.toDateString()) return 'Today';
		if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
		return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
	}

	function formatDuration(mins: number | null | undefined) {
		if (!mins) return '—';
		const h = Math.floor(mins / 60);
		const m = Math.round(mins % 60);
		return h > 0 ? `${h}h ${m}m` : `${m}m`;
	}

	function getStatus(rec: typeof records[0]) {
		if (!rec.checkout) return 'Active';
		return 'Completed';
	}

	function statusClass(rec: typeof records[0]) {
		if (!rec.checkout) return 'bg-indigo-100 text-indigo-700';
		return 'bg-emerald-100 text-emerald-700';
	}

	let selectedRecord = $derived(records.find((r) => r.checkin.id === selectedCheckinId) ?? null);

	// Detail panel (timesheets row click)
	let detailRecord = $state<typeof records[0] | null>(null);
	let detailTaskProjects = $derived(detailRecord ? getDistinctTaskProjects(detailRecord.tasks) : []);

	// ── QuickBooks ─────────────────────────────────────────────────────────
	let qbConnected = $state(data.qbConnected);
	let qbSyncing = $state(false);
	let qbSyncResult = $state<{ synced: number; failed: number } | null>(null);

	async function syncToQB(checkinId?: string) {
		qbSyncing = true;
		qbSyncResult = null;
		try {
			const res = await fetch('/api/qb/sync', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(checkinId ? { checkinId } : {})
			});
			const data = await res.json();
			if (!res.ok) throw new Error(data.message ?? 'Sync failed');
			qbSyncResult = { synced: data.synced, failed: data.failed };
			// Update local state for synced records
			if (data.results) {
				for (const r of data.results) {
					records = records.map((rec) =>
						rec.checkin.id === r.checkinId
							? { ...rec, accounting: { ...(rec.accounting ?? { id: '', checkinId: r.checkinId, exportedAt: null }), qbSyncStatus: r.status, qbId: r.qbId ?? null } }
							: rec
					);
				}
			}
		} catch (e) {
			qbSyncResult = { synced: 0, failed: -1 };
		} finally {
			qbSyncing = false;
		}
	}

	async function disconnectQB() {
		await fetch('/api/qb/disconnect', { method: 'POST' });
		qbConnected = false;
	}

	async function approve() {
		if (!selectedCheckinId) return;
		await updateStatus(selectedCheckinId, 'synced');
	}

	async function reject() {
		if (!selectedCheckinId) return;
		await updateStatus(selectedCheckinId, 'failed');
	}

	async function updateStatus(checkinId: string, status: 'synced' | 'failed' | 'pending') {
		records = records.map((r) =>
			r.checkin.id === checkinId
				? { ...r, accounting: { ...(r.accounting ?? { id: '', checkinId, qbId: null, exportedAt: null }), qbSyncStatus: status } }
				: r
		);
		await fetch('/api/checkins', {
			method: 'PATCH',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ checkinId, status })
		});
	}

	// ── Filters ──────────────────────────────────────────────────────────
	let filterStaff = $state('');
	let filterProject = $state('');
	let filterStatus = $state('');
	let filterDateFrom = $state('');
	let filterDateTo = $state('');

	let filteredRecords = $derived(records.filter((r) => {
		if (filterStaff && r.user.id !== filterStaff) return false;
		if (filterProject && r.project.id !== filterProject) return false;
		if (filterStatus && getStatus(r).toLowerCase() !== filterStatus) return false;
		if (filterDateFrom) {
			const from = new Date(filterDateFrom);
			from.setHours(0, 0, 0, 0);
			if (new Date(r.checkin.timestamp) < from) return false;
		}
		if (filterDateTo) {
			const to = new Date(filterDateTo);
			to.setHours(23, 59, 59, 999);
			if (new Date(r.checkin.timestamp) > to) return false;
		}
		return true;
	}));

	function clearFilters() {
		filterStaff = '';
		filterProject = '';
		filterStatus = '';
		filterDateFrom = '';
		filterDateTo = '';
	}

	let hasFilters = $derived(
		filterStaff !== '' || filterProject !== '' || filterStatus !== '' ||
		filterDateFrom !== '' || filterDateTo !== ''
	);

	// ── Project summary report ────────────────────────────────────────────
	let projectSummaries = $derived((() => {
		const map = new Map<string, { projectName: string; clientName: string; totalMins: number; jobCount: number }>();
		for (const r of records) {
			const key = r.project.id;
			if (!map.has(key)) map.set(key, { projectName: r.project.projectName, clientName: r.project.clientName, totalMins: 0, jobCount: 0 });
			const s = map.get(key)!;
			s.jobCount++;
			s.totalMins += r.checkout?.durationMins ?? 0;
		}
		const list = [...map.values()].sort((a, b) => b.totalMins - a.totalMins);
		const maxMins = Math.max(...list.map(s => s.totalMins), 1);
		return { list, maxMins };
	})());

	// ── User management ───────────────────────────────────────────────────
	type UserRole = 'admin' | 'supervisor' | 'sales' | 'field' | 'builder';
	type UserRow = { id: string; name: string; email: string; role: UserRole; phone: string | null; createdAt: Date | string; archivedAt: Date | string | null };
	type UserModal = { mode: 'create' | 'edit'; id?: string; name: string; email: string; phone: string; role: UserRole; password: string; error: string };

	let teamUsers = $state<UserRow[]>(data.staff as UserRow[]);
	let userModal = $state<UserModal | null>(null);
	let userModalSaving = $state(false);
	let showArchived = $state(false);

	let visibleUsers = $derived(showArchived ? teamUsers : teamUsers.filter(u => !u.archivedAt));

	function openEditUser(member: UserRow) {
		userModal = { mode: 'edit', id: member.id, name: member.name, email: member.email, phone: member.phone ?? '', role: member.role, password: '', error: '' };
	}

	async function submitUserModal(e: SubmitEvent) {
		e.preventDefault();
		if (!userModal) return;
		userModalSaving = true;
		userModal.error = '';

		try {
			if (userModal.mode === 'create') {
				const res = await fetch('/api/users', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ name: userModal.name, email: userModal.email, phone: userModal.phone, role: userModal.role, password: userModal.password })
				});
				const body = await res.json();
				if (!res.ok) { userModal.error = body.message ?? 'Failed to create user'; return; }
				teamUsers = [...teamUsers, body.user];
			} else {
				const patch: Record<string, string> = { name: userModal.name, email: userModal.email, phone: userModal.phone, role: userModal.role };
				if (userModal.password) patch.password = userModal.password;
				const res = await fetch(`/api/users/${userModal.id}`, {
					method: 'PATCH',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify(patch)
				});
				const body = await res.json();
				if (!res.ok) { userModal.error = body.message ?? 'Failed to update user'; return; }
				teamUsers = teamUsers.map(u => u.id === userModal!.id ? body.user : u);
			}
			userModal = null;
		} finally {
			userModalSaving = false;
		}
	}

	async function archiveUser(id: string, name: string) {
		if (!confirm(`Archive ${name}? They will be logged out and cannot log in until restored.`)) return;
		const res = await fetch(`/api/users/${id}`, {
			method: 'PATCH',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ archive: true })
		});
		if (res.ok) {
			const body = await res.json();
			teamUsers = teamUsers.map(u => u.id === id ? body.user : u);
		}
	}

	async function restoreUser(id: string) {
		const res = await fetch(`/api/users/${id}`, {
			method: 'PATCH',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ restore: true })
		});
		if (res.ok) {
			const body = await res.json();
			teamUsers = teamUsers.map(u => u.id === id ? body.user : u);
		}
	}

	async function deleteUser(id: string, name: string) {
		if (!confirm(`Permanently delete ${name}? This cannot be undone and will remove all their data references.`)) return;
		const res = await fetch(`/api/users/${id}`, { method: 'DELETE' });
		if (res.ok) {
			teamUsers = teamUsers.filter(u => u.id !== id);
		}
	}

	// ── Task rate management ──────────────────────────────────────────────
	type TaskRow = { id: string; name: string; requiresQuantity: boolean; unitLabel: string | null; rate: number | null };
	let taskRates = $state<TaskRow[]>(data.allTasks as TaskRow[]);
	let taskRateSaving = $state<Record<string, boolean>>({});
	let taskRateSaved = $state<Record<string, boolean>>({});

	async function saveTaskRate(task: TaskRow) {
		taskRateSaving[task.id] = true;
		const res = await fetch(`/api/tasks/${task.id}`, {
			method: 'PATCH',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ rate: task.rate })
		});
		taskRateSaving[task.id] = false;
		if (res.ok) {
			taskRateSaved[task.id] = true;
			setTimeout(() => { taskRateSaved[task.id] = false; }, 1500);
		}
	}

	async function deleteTask(taskId: string) {
		if (!confirm('Delete this task? This cannot be undone.')) return;
		const res = await fetch(`/api/tasks/${taskId}`, { method: 'DELETE' });
		if (res.ok) taskRates = taskRates.filter(t => t.id !== taskId);
	}

	let newTaskName = $state('');
	let newTaskUnit = $state('');
	let newTaskRequiresQty = $state(false);
	let newTaskSaving = $state(false);

	async function addTask() {
		if (!newTaskName.trim()) return;
		newTaskSaving = true;
		const res = await fetch('/api/tasks', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ name: newTaskName.trim(), requiresQuantity: newTaskRequiresQty, unitLabel: newTaskUnit.trim() || null })
		});
		newTaskSaving = false;
		if (res.ok) {
			const { task } = await res.json();
			taskRates = [...taskRates, task].sort((a, b) => a.name.localeCompare(b.name));
			newTaskName = '';
			newTaskUnit = '';
			newTaskRequiresQty = false;
		}
	}

	// ── App settings ──────────────────────────────────────────────────────
	let settingsSaving = $state(false);
	let settingsSaved = $state(false);

	// ── Change password ────────────────────────────────────────────────────
	let pwCurrent = $state('');
	let pwNew = $state('');
	let pwConfirm = $state('');
	let pwSaving = $state(false);
	let pwSaved = $state(false);
	let pwError = $state('');

	async function changePassword() {
		pwError = '';
		if (!pwCurrent || !pwNew || !pwConfirm) { pwError = 'All fields are required.'; return; }
		if (pwNew !== pwConfirm) { pwError = 'New passwords do not match.'; return; }
		if (pwNew.length < 8) { pwError = 'Password must be at least 8 characters.'; return; }
		pwSaving = true;
		const res = await fetch('/api/users/password', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ currentPassword: pwCurrent, newPassword: pwNew })
		});
		const body = await res.json();
		pwSaving = false;
		if (!res.ok) { pwError = body.error ?? 'Failed to update password.'; return; }
		pwSaved = true;
		pwCurrent = ''; pwNew = ''; pwConfirm = '';
		setTimeout(() => pwSaved = false, 3000);
	}

	async function saveSettings() {
		settingsSaving = true;
		const res = await fetch('/api/settings', {
			method: 'PUT',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ sheetsWebhookUrl, sheetsSpreadsheetUrl })
		});
		settingsSaving = false;
		if (res.ok) {
			settingsSaved = true;
			setTimeout(() => { settingsSaved = false; }, 1500);
		}
	}

	let sheetsWebhookUrl = $state(data.settings?.sheetsWebhookUrl ?? '');
	let sheetsSpreadsheetUrl = $state(data.settings?.sheetsSpreadsheetUrl ?? '');

	// ── Microsoft Excel Integration ──────────────────────────────────────────
	let msConnected = $state(data.settings?.msRefreshToken ? true : false);
	let msFiles = $state<{ name: string; itemId: string; driveId: string; webUrl: string }[]>([]);
	let msFilesLoading = $state(false);
	let msFilesError = $state<string | null>(null);
	let msSelectedDriveId = $state(data.settings?.excelDriveId ?? '');
	let msSelectedItemId = $state(data.settings?.excelItemId ?? '');
	let msSelectedFileName = $state(data.settings?.excelFileName ?? '');
	let msFileSaving = $state(false);
	let msFileSaved = $state(false);

	async function loadOneDriveFiles() {
		msFilesLoading = true;
		msFilesError = null;
		try {
			const res = await fetch('/api/admin/onedrive-files');
			const body = await res.json();
			if (!res.ok) throw new Error(body.message ?? 'Failed to load files');
			msFiles = body.files ?? [];
		} catch (e: unknown) {
			msFilesError = (e as Error)?.message ?? 'Error loading files';
		} finally {
			msFilesLoading = false;
		}
	}

	function selectExcelFile(file: { name: string; itemId: string; driveId: string; webUrl: string }) {
		msSelectedDriveId = file.driveId;
		msSelectedItemId = file.itemId;
		msSelectedFileName = file.name;
	}

	async function saveExcelFile() {
		msFileSaving = true;
		const res = await fetch('/api/settings', {
			method: 'PUT',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				sheetsWebhookUrl,
				sheetsSpreadsheetUrl,
				excelDriveId: msSelectedDriveId,
				excelItemId: msSelectedItemId,
				excelFileName: msSelectedFileName
			})
		});
		msFileSaving = false;
		if (res.ok) {
			msFileSaved = true;
			setTimeout(() => { msFileSaved = false; }, 1500);
		}
	}

	function downloadCSV(content: string, filename: string) {
		const blob = new Blob([content], { type: 'text/csv' });
		const url = URL.createObjectURL(blob);
		const a = document.createElement('a');
		a.href = url;
		a.download = filename;
		a.click();
		URL.revokeObjectURL(url);
	}

	function exportCSV() {
		const date = new Date().toISOString().slice(0, 10);

		if (activeView === 'view-reports') {
			if (reportsTab === 'timesheets') {
			const rows = [
				['Date', 'Staff', 'Client', 'Project', 'Address', 'Check In', 'Check Out', 'Duration (min)', 'Distance (km)', 'Start Miles', 'End Miles', 'Miles Driven', 'Tasks', 'Status', 'Notes'].join(','),
				...filteredRecords.map((r) => [
					new Date(r.checkin.timestamp).toLocaleDateString(),
					r.user.name,
					r.project.clientName,
					r.project.projectName,
					r.project.address ?? '',
					formatTime(r.checkin.timestamp),
					r.checkout ? formatTime(r.checkout.timestamp) : '',
					r.checkout?.durationMins?.toFixed(1) ?? '',
					r.checkout?.distanceKm?.toFixed(2) ?? '',
					r.checkin.startMiles ?? '',
					r.checkin.endMiles ?? '',
					r.checkin.startMiles != null && r.checkin.endMiles != null ? r.checkin.endMiles - r.checkin.startMiles : '',
					r.tasks.map((t: { taskName: string; requiresQuantity: boolean; quantity: number | null; unitLabel: string | null }) => t.taskName + (t.requiresQuantity && t.quantity != null ? ` (${t.quantity} ${t.unitLabel ?? ''})` : '')).join('; '),
					getStatus(r),
					(r.notes?.generalNotes ?? '').replace(/"/g, '""')
				].map((v) => `"${v}"`).join(','))
			].join('\n');
			downloadCSV(rows, `fieldops-timesheets-${date}.csv`);
			return;
			}
			if (reportsTab === 'weekly') {
				exportWeeklyCSV();
				return;
			}
			const rows = [
				['Client', 'Project', 'Jobs', 'Total Hours'].join(','),
				...projectSummaries.list.map((s) => [
					s.clientName,
					s.projectName,
					s.jobCount,
					(s.totalMins / 60).toFixed(1)
				].map((v) => `"${v}"`).join(','))
			].join('\n');
			downloadCSV(rows, `fieldops-reports-${date}.csv`);
		}
	}

	// ── Builders & Projects ───────────────────────────────────────────────────
	type BuilderRow = { id: string; name: string; createdAt: Date | string; projectCount: number };
	type ProjectRow = { id: string; projectName: string; status: string; createdAt?: Date | string; builderId?: string; builderName?: string };

	let buildersData = $state<BuilderRow[]>(
		(data.allBuilders as BuilderRow[]).map(b => ({ ...b, projectCount: 0 }))
	);
	let projectsByBuilder = $state<Record<string, ProjectRow[]>>({});
	let allJobsList = $state<ProjectRow[]>([]);
	let jobsLoaded = $state(false);

	let newBuilderName = $state('');
	let addingBuilder = $state(false);
	let renamingBuilderId = $state<string | null>(null);
	let renameBuilderValue = $state('');

	let newJobBuilderId = $state('');
	let newProjectName = $state('');
	let addingJob = $state(false);
	let renamingProjectId = $state<string | null>(null);
	let renameProjectValue = $state('');

	let csvText = $state('');
	let csvPreview = $state<{ builderName: string; projectName: string }[]>([]);
	let importResult = $state<{ imported: number; skipped: number } | null>(null);
	let importing = $state(false);

	$effect(() => {
		if (activeView === 'view-data' && activeDataTab === 'builders' && buildersData.every(b => b.projectCount === 0)) {
			loadBuilders();
		}
		if (activeView === 'view-data' && activeDataTab === 'jobs' && !jobsLoaded) {
			loadAllJobs();
		}
	});

	$effect(() => {
		csvPreview = csvText.trim() ? parseCSV(csvText) : [];
	});

	async function loadBuilders() {
		const res = await fetch('/api/builders');
		if (!res.ok) return;
		const body = await res.json();
		buildersData = body.builders;
	}

	async function loadAllJobs() {
		const res = await fetch('/api/builders/projects');
		if (!res.ok) return;
		const body = await res.json();
		allJobsList = body.projects;
		jobsLoaded = true;
	}

	async function addJob() {
		if (!newProjectName.trim() || !newJobBuilderId) return;
		addingJob = true;
		const res = await fetch('/api/builders/projects', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ builderId: newJobBuilderId, projectName: newProjectName.trim() })
		});
		addingJob = false;
		if (!res.ok) return;
		const body = await res.json();
		const builder = buildersData.find(b => b.id === newJobBuilderId);
		allJobsList = [...allJobsList, { ...body.project, builderId: newJobBuilderId, builderName: builder?.name ?? '' }]
			.sort((a, b) => (a.builderName ?? '').localeCompare(b.builderName ?? '') || a.projectName.localeCompare(b.projectName));
		buildersData = buildersData.map(b => b.id === newJobBuilderId ? { ...b, projectCount: b.projectCount + 1 } : b);
		newProjectName = '';
		newJobBuilderId = '';
	}

	async function addBuilder() {
		if (!newBuilderName.trim()) return;
		addingBuilder = true;
		const res = await fetch('/api/builders', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ name: newBuilderName.trim() })
		});
		addingBuilder = false;
		if (!res.ok) return;
		const body = await res.json();
		buildersData = [...buildersData, body.builder].sort((a, b) => a.name.localeCompare(b.name));
		newBuilderName = '';
	}

	async function renameBuilder(id: string) {
		if (!renameBuilderValue.trim()) return;
		const res = await fetch('/api/builders', {
			method: 'PATCH',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ id, name: renameBuilderValue.trim() })
		});
		if (!res.ok) return;
		const body = await res.json();
		buildersData = buildersData.map(b => b.id === id ? { ...b, name: body.builder.name } : b);
		renamingBuilderId = null;
		renameBuilderValue = '';
	}

	async function deleteBuilder(id: string, name: string) {
		const builder = buildersData.find(b => b.id === id);
		if ((builder?.projectCount ?? 0) > 0) { alert('Remove all jobs first before deleting this builder.'); return; }
		if (!confirm(`Delete builder "${name}"? This cannot be undone.`)) return;
		const res = await fetch('/api/builders', {
			method: 'DELETE',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ id })
		});
		if (!res.ok) return;
		buildersData = buildersData.filter(b => b.id !== id);
	}

	async function renameProject(id: string, builderId: string) {
		if (!renameProjectValue.trim()) return;
		const res = await fetch('/api/builders/projects', {
			method: 'PATCH',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ id, projectName: renameProjectValue.trim() })
		});
		if (!res.ok) return;
		const body = await res.json();
		allJobsList = allJobsList.map(p => p.id === id ? { ...p, projectName: body.project.projectName } : p);
		renamingProjectId = null;
		renameProjectValue = '';
	}

	async function archiveProject(id: string, builderId: string) {
		const res = await fetch('/api/builders/projects', {
			method: 'PATCH',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ id, status: 'completed' })
		});
		if (!res.ok) return;
		allJobsList = allJobsList.map(p => p.id === id ? { ...p, status: 'completed' } : p);
	}

	async function restoreProject(id: string, builderId: string) {
		const res = await fetch('/api/builders/projects', {
			method: 'PATCH',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ id, status: 'active' })
		});
		if (!res.ok) return;
		allJobsList = allJobsList.map(p => p.id === id ? { ...p, status: 'active' } : p);
	}

	async function deleteProject(id: string, builderId: string, name: string) {
		if (!confirm(`Delete job "${name}"? This will also delete all check-in records for this job. This cannot be undone.`)) return;
		const res = await fetch('/api/builders/projects', {
			method: 'DELETE',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ id })
		});
		if (!res.ok) return;
		allJobsList = allJobsList.filter(p => p.id !== id);
		buildersData = buildersData.map(b => b.id === builderId ? { ...b, projectCount: Math.max(0, b.projectCount - 1) } : b);
	}

	function parseCSV(text: string): { builderName: string; projectName: string }[] {
		return text.split('\n')
			.map(line => line.trim())
			.filter(line => line.length > 0 && !line.startsWith('#'))
			.map(line => {
				const commaIdx = line.indexOf(',');
				if (commaIdx === -1) return null;
				return {
					builderName: line.slice(0, commaIdx).trim().replace(/^"|"$/g, ''),
					projectName: line.slice(commaIdx + 1).trim().replace(/^"|"$/g, '')
				};
			})
			.filter((r): r is { builderName: string; projectName: string } =>
				r !== null && r.builderName.length > 0 && r.projectName.length > 0
			);
	}

	async function importCSV() {
		if (csvPreview.length === 0) return;
		importing = true;
		importResult = null;
		const res = await fetch('/api/builders/projects', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ rows: csvPreview })
		});
		importing = false;
		if (!res.ok) return;
		const body = await res.json();
		importResult = { imported: body.imported, skipped: body.skipped };
		csvText = '';
		await Promise.all([loadBuilders(), loadAllJobs()]);
	}

	// ── Weekly Reports ──────────────────────────────────────────────────────
	let weeklyWeekOffset = $state(0);
	let weeklyRows = $state<{ userId: string; userName: string; taskId: string; taskName: string; quantity: number }[]>([]);
	let weeklyTasks = $state<{ id: string; name: string }[]>([]);
	let weeklyLoading = $state(false);
	let weeklySending = $state(false);
	let weeklySendResult = $state<{ ok: boolean; message: string } | null>(null);
	let weeklyExcelSending = $state(false);
	let weeklyExcelResult = $state<{ ok: boolean; message: string } | null>(null);
	let weeklyJsonPreview = $state<object | null>(null);
	let weeklyJsonLoading = $state(false);

	let weeklyWeekStart = $derived((() => {
		const d = new Date();
		const day = d.getDay();
		const diff = (day === 0 ? -6 : 1 - day) + weeklyWeekOffset * 7;
		d.setDate(d.getDate() + diff);
		return d.toISOString().slice(0, 10);
	})());

	let weeklyWeekLabel = $derived((() => {
		const mon = new Date(weeklyWeekStart + 'T00:00:00');
		const sun = new Date(mon);
		sun.setDate(mon.getDate() + 6);
		const fmt = (d: Date) => d.toLocaleDateString([], { month: 'short', day: 'numeric' });
		const fmtYear = (d: Date) => d.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
		return `${fmt(mon)} – ${fmtYear(sun)}`;
	})());

	let weeklyPivot = $derived((() => {
		const map = new Map<string, { name: string; byTask: Map<string, number> }>();
		for (const row of weeklyRows) {
			if (!map.has(row.userId)) map.set(row.userId, { name: row.userName, byTask: new Map() });
			map.get(row.userId)!.byTask.set(row.taskId, row.quantity);
		}
		return map;
	})());

	$effect(() => {
		const ws = weeklyWeekStart;
		if (reportsTab !== 'weekly') return;
		weeklyLoading = true;
		fetch(`/api/admin/weekly-reports?weekStart=${ws}`)
			.then((r) => r.json())
			.then((body) => {
				weeklyRows = body.rows ?? [];
				weeklyTasks = body.tasks ?? [];
			})
			.finally(() => { weeklyLoading = false; });
	});

	function exportWeeklyCSV() {
		const headers = ['Staff', ...weeklyTasks.map((t) => t.name)];
		const rowData = [...weeklyPivot.entries()].map(([, u]) => [
			u.name,
			...weeklyTasks.map((t) => String(u.byTask.get(t.id) ?? 0))
		]);
		const csv = [headers, ...rowData].map((r) => r.map((v) => `"${v}"`).join(',')).join('\n');
		downloadCSV(csv, `weekly-report-${weeklyWeekStart}.csv`);
	}

	async function previewWeeklyJson() {
		weeklyJsonLoading = true;
		weeklyJsonPreview = null;
		try {
			const res = await fetch(`/api/admin/weekly-reports?weekStart=${weeklyWeekStart}&previewJson=1`);
			const body = await res.json();
			weeklyJsonPreview = body.jsonPreview ?? null;
		} catch (e: unknown) {
			weeklyJsonPreview = { error: (e as Error)?.message ?? 'Failed to load' };
		} finally {
			weeklyJsonLoading = false;
		}
	}

	async function sendWeeklyToExcel() {
		weeklyExcelSending = true;
		weeklyExcelResult = null;
		try {
			const res = await fetch(`/api/admin/weekly-reports?weekStart=${weeklyWeekStart}&target=excel`);
			const body = await res.json();
			if (!res.ok) throw new Error(body.error ?? 'Send failed');
			weeklyExcelResult = {
				ok: body.sent,
				message: body.sent ? 'Sent to Excel!' : (body.sendError ?? 'Send failed')
			};
		} catch (e: unknown) {
			weeklyExcelResult = { ok: false, message: (e as Error)?.message ?? 'Error' };
		} finally {
			weeklyExcelSending = false;
		}
	}

	async function sendWeeklyToSheets() {
		if (!sheetsWebhookUrl) return;
		weeklySending = true;
		weeklySendResult = null;
		try {
			const res = await fetch(`/api/admin/weekly-reports?weekStart=${weeklyWeekStart}&send=1`);
			const body = await res.json();
			if (!res.ok) throw new Error(body.error ?? 'Send failed');
			weeklySendResult = {
				ok: body.sent,
				message: body.sent ? 'Sent to Google Sheet!' : (body.sendError ?? 'Send failed')
			};
		} catch (e: unknown) {
			weeklySendResult = { ok: false, message: (e as Error)?.message ?? 'Error' };
		} finally {
			weeklySending = false;
		}
	}
</script>

<svelte:head>
	<title>JT SWPPP | Admin</title>
</svelte:head>

<div class="adm-root">

	<!-- Mobile sidebar backdrop -->
	{#if sidebarOpen}
		<div
			class="adm-backdrop lg:hidden"
			onclick={() => sidebarOpen = false}
		></div>
	{/if}

	<!-- Sidebar -->
	<aside class="adm-sidebar {sidebarOpen ? 'adm-sidebar--open' : ''}">

		<!-- Brand -->
		<div class="adm-brand">
			<div class="adm-brand-icon">JT</div>
			<div class="adm-brand-text">
				JTSWPPP
				<small>Operations Portal</small>
			</div>
		</div>

		<!-- Core nav -->
		<div class="adm-nav-section">
			<div class="adm-nav-label">Field Ops</div>
			{#each [
				{ id: 'view-dashboard', label: 'Dashboard', icon: 'grid' },
				{ id: 'view-reports', label: 'Reports', icon: 'bar-chart' },
				{ id: 'view-data', label: 'Data', icon: 'database' },
			] as item}
				<button
					onclick={() => {
						if (item.id === 'view-reports') openReports('timesheets');
						else setView(item.id);
						sidebarOpen = false;
					}}
					class="adm-nav-item {activeView === item.id ? 'adm-nav-item--active' : ''}"
				>
					<svg class="adm-nav-icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
						{#if item.icon === 'grid'}
							<rect x="3" y="3" width="7" height="7"></rect><rect x="14" y="3" width="7" height="7"></rect><rect x="14" y="14" width="7" height="7"></rect><rect x="3" y="14" width="7" height="7"></rect>
						{:else if item.icon === 'briefcase'}
							<rect x="2" y="7" width="20" height="14" rx="2" ry="2"></rect><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"></path>
						{:else if item.icon === 'bar-chart'}
							<line x1="18" y1="20" x2="18" y2="10"></line><line x1="12" y1="20" x2="12" y2="4"></line><line x1="6" y1="20" x2="6" y2="14"></line>
						{:else if item.icon === 'database'}
							<ellipse cx="12" cy="5" rx="9" ry="3"></ellipse><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"></path><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"></path>
						{/if}
					</svg>
					{item.label}
				</button>
			{/each}
		</div>

		<!-- Admin nav -->
		<div class="adm-nav-section">
			<div class="adm-nav-label">Admin</div>
			<button
				onclick={() => { setView('view-settings'); sidebarOpen = false; }}
				class="adm-nav-item {activeView === 'view-settings' ? 'adm-nav-item--active' : ''}"
			>
				<svg class="adm-nav-icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
					<circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path>
				</svg>
				Settings
			</button>
		</div>

		<!-- Sidebar footer -->
		<div class="adm-sidebar-footer">
			<div class="adm-sf-info">
				<b>{data.user.name}</b>
				<small>{data.user.role}</small>
			</div>
			<form method="POST" action="/logout" style="margin-left:auto">
				<button type="submit" class="adm-sf-logout" title="Log out">
					<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path><polyline points="16 17 21 12 16 7"></polyline><line x1="21" y1="12" x2="9" y2="12"></line></svg>
				</button>
			</form>
		</div>
	</aside>

	<!-- Main Content -->
	<main class="adm-main">

		<!-- Top Bar -->
		<header class="adm-topbar">
			<div class="adm-topbar-left">
				<!-- Hamburger (mobile only) -->
				<button
					onclick={() => sidebarOpen = !sidebarOpen}
					class="adm-hamburger"
					aria-label="Toggle menu"
				>
					<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
						<line x1="3" y1="6" x2="21" y2="6"></line><line x1="3" y1="12" x2="21" y2="12"></line><line x1="3" y1="18" x2="21" y2="18"></line>
					</svg>
				</button>
				<div>
					<div class="adm-page-title">{titleMap[activeView]}</div>
					<div class="adm-page-sub">
						{#if activeView === 'view-dashboard'}Welcome back, {data.user.name.split(' ')[0]}.{/if}
						{#if activeView === 'view-reports'}Timesheets, billing, invoices, weekly reports.{/if}
						{#if activeView === 'view-data'}Manage companies, projects, and tasks.{/if}
						{#if activeView === 'view-settings'}Platform configuration and integrations.{/if}
					</div>
				</div>
				<!-- Live pulse -->
				<div class="adm-live-badge" title="Auto-refreshes every 15s">
					<span class="adm-live-dot {liveIndicator ? 'adm-live-dot--ping' : ''}"></span>
					<span class="adm-live-label">Live</span>
				</div>
			</div>
			<div class="adm-topbar-right">
				<!-- Map toggle -->
				<button
					onclick={() => mapVisible = !mapVisible}
					class="adm-topbar-btn {mapVisible ? 'adm-topbar-btn--active' : ''}"
				>
					<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
						<polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6"></polygon><line x1="8" y1="2" x2="8" y2="18"></line><line x1="16" y1="6" x2="16" y2="22"></line>
					</svg>
					<span>{mapVisible ? 'Hide Map' : 'Live Map'}</span>
				</button>
				<!-- Open Sheet -->
				{#if sheetsSpreadsheetUrl}
					<a
						href={sheetsSpreadsheetUrl}
						target="_blank"
						rel="noopener noreferrer"
						class="adm-topbar-btn adm-topbar-btn--sheet"
					>
						<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline></svg>
						<span>Open Sheet</span>
					</a>
				{/if}
				<!-- Export -->
				{#if activeView === 'view-reports'}
					<button onclick={exportCSV} class="adm-topbar-btn adm-topbar-btn--secondary">
						<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
							<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line>
						</svg>
						<span>Export {reportsTab === 'timesheets' ? 'Timesheets' : reportsTab === 'weekly' ? 'Weekly Reports' : 'Reports'}</span>
					</button>
				{/if}
				<!-- QB button -->
				{#if qbConnected}
					<button
						onclick={() => syncToQB()}
						disabled={qbSyncing}
						class="adm-topbar-btn adm-topbar-btn--qb"
					>
						{#if qbSyncing}
							<svg class="adm-spin" xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="none" viewBox="0 0 24 24"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle><path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"></path></svg>
							Syncing…
						{:else}
							<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="17 1 21 5 17 9"></polyline><path d="M3 11V9a4 4 0 0 1 4-4h14"></path><polyline points="7 23 3 19 7 15"></polyline><path d="M21 13v2a4 4 0 0 1-4 4H3"></path></svg>
							Sync to QB
						{/if}
					</button>
				{:else}
					<a href="/api/qb/connect" class="adm-topbar-btn adm-topbar-btn--qb-connect">
						<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"></path></svg>
						Connect QB
					</a>
				{/if}
			</div>
		</header>

		<!-- Live Map Panel -->
		{#if mapVisible}
			<div class="adm-map-panel">
				<div bind:this={adminMapContainer} class="adm-map-inner"></div>
				<div class="adm-map-legend">
					<div class="adm-map-legend-item"><span class="adm-map-dot adm-map-dot--active"></span> Active</div>
					<div class="adm-map-legend-item"><span class="adm-map-dot adm-map-dot--done"></span> Completed</div>
				</div>
			</div>
		{/if}

		<!-- QB Sync Result Toast -->
		{#if qbSyncResult}
			<div class="adm-toast-wrap">
				<div class="adm-toast {qbSyncResult.failed === -1 ? 'adm-toast--danger' : qbSyncResult.failed > 0 ? 'adm-toast--warning' : 'adm-toast--success'}">
					{#if qbSyncResult.failed === -1}
						QB sync failed. Check your connection or try again.
					{:else}
						Synced {qbSyncResult.synced} record{qbSyncResult.synced !== 1 ? 's' : ''} to QuickBooks.{qbSyncResult.failed > 0 ? ` ${qbSyncResult.failed} failed.` : ''}
					{/if}
					<button onclick={() => qbSyncResult = null} class="adm-toast-close">✕</button>
				</div>
			</div>
		{/if}

		<!-- Scrollable Content -->
		<div class="adm-content">

			<!-- Dashboard View -->
			<!-- Dashboard View -->
			{#if activeView === 'view-dashboard'}
				<div class="space-y-4">
					<div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
						<div class="rounded-[1.5rem] border border-emerald-100 bg-white p-5 shadow-sm">
							<div class="flex items-start justify-between gap-3">
								<div>
									<p class="text-[10px] font-bold uppercase tracking-[0.2em] text-emerald-500">Currently Checked In</p>
									<p class="mt-2 text-3xl font-extrabold text-slate-900">{metrics.activeStaff}</p>
									<p class="mt-1 text-xs font-semibold text-slate-400">
										{metrics.activeStaff === 1 ? '1 crew member online' : `${metrics.activeStaff} crew members online`}
									</p>
								</div>
								<span class="flex h-10 w-10 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600">
									<svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path><circle cx="8.5" cy="7" r="4"></circle><line x1="20" y1="8" x2="20" y2="14"></line><line x1="23" y1="11" x2="17" y2="11"></line></svg>
								</span>
							</div>
						</div>
					</div>

					<div class="bg-white border border-slate-100 rounded-[1.5rem] shadow-sm overflow-hidden">
						<div class="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
							<h3 class="text-sm font-bold text-slate-800">Latest Check-ins</h3>
							<span class="text-xs font-semibold text-slate-400">{records.length} total</span>
						</div>
						{#if records.length === 0}
							<div class="p-12 text-center text-slate-400 text-sm font-semibold">No check-ins yet.</div>
						{:else}
							<table class="w-full text-left border-collapse">
								<thead>
									<tr class="bg-slate-50 border-b border-slate-100 text-[10px] uppercase tracking-widest text-slate-400 font-bold">
										<th class="px-6 py-3">Staff</th>
										<th class="px-6 py-3">Date</th>
										<th class="px-6 py-3">Check In</th>
										<th class="px-6 py-3">Check Out</th>
										<th class="px-6 py-3 hidden md:table-cell">Location</th>
										<th class="px-6 py-3 text-right">Duration</th>
										<th class="px-6 py-3 text-center">Status</th>
									</tr>
								</thead>
								<tbody class="text-sm">
									{#each records.slice(0, 20) as rec}
										<tr class="border-b border-slate-50 hover:bg-slate-50 transition-colors {!rec.checkout ? 'bg-indigo-50/30' : ''}">
											<td class="px-6 py-3.5">
												<div class="flex items-center gap-2.5">
													<span class="font-bold text-slate-800">{rec.user.name}</span>
													{#if !rec.checkout}
														<span class="relative flex h-2 w-2"><span class="animate-ping absolute inline-flex h-full w-full rounded-full bg-indigo-400 opacity-75"></span><span class="relative inline-flex rounded-full h-2 w-2 bg-indigo-500"></span></span>
													{/if}
												</div>
											</td>
											<td class="px-6 py-3.5 text-slate-500 font-medium">{formatDate(rec.checkin.timestamp)}</td>
											<td class="px-6 py-3.5 font-semibold text-slate-700">{formatTime(rec.checkin.timestamp)}</td>
											<td class="px-6 py-3.5 font-semibold {rec.checkout ? 'text-slate-700' : 'text-indigo-400'}">
												{rec.checkout ? formatTime(rec.checkout.timestamp) : 'Active'}
											</td>
											<td class="px-6 py-3.5 text-slate-500 text-xs hidden md:table-cell max-w-[180px] truncate">
												{rec.project.address ?? rec.project.projectName}
											</td>
											<td class="px-6 py-3.5 font-bold text-indigo-600 text-right">{formatDuration(rec.checkout?.durationMins)}</td>
											<td class="px-6 py-3.5 text-center">
												<span class="inline-flex px-2.5 py-1 rounded-md {statusClass(rec)} text-[10px] font-bold uppercase tracking-wider">
													{getStatus(rec)}
												</span>
											</td>
										</tr>
									{/each}
								</tbody>
							</table>
						{/if}
					</div>
				</div>

			<!-- Reports View -->
			{:else if activeView === 'view-reports'}
				<!-- Sub-tabs -->
				<div class="flex gap-1 mb-6 bg-slate-100 rounded-xl p-1 w-fit flex-wrap">
					<button
						onclick={() => reportsTab = 'timesheets'}
						class="px-5 py-2 rounded-lg text-sm font-bold transition-colors {reportsTab === 'timesheets' ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-700'}"
					>Timesheets</button>
					<button
						onclick={() => reportsTab = 'summary'}
						class="px-5 py-2 rounded-lg text-sm font-bold transition-colors {reportsTab === 'summary' ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-700'}"
					>Summary</button>
					<button
						onclick={() => { reportsTab = 'weekly'; }}
						class="px-5 py-2 rounded-lg text-sm font-bold transition-colors {reportsTab === 'weekly' ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-700'}"
					>Weekly Reports</button>
				</div>

				{#if reportsTab === 'timesheets'}
				<div class="space-y-6">
					<div class="bg-white border border-slate-100 rounded-[1.5rem] shadow-sm p-5">
						<div class="flex flex-wrap gap-3 items-end">
							<div class="flex flex-col gap-1">
								<label for="f-from" class="text-[10px] font-bold text-slate-400 uppercase tracking-widest">From</label>
								<input id="f-from" type="date" bind:value={filterDateFrom} class="px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20" />
							</div>
							<div class="flex flex-col gap-1">
								<label for="f-to" class="text-[10px] font-bold text-slate-400 uppercase tracking-widest">To</label>
								<input id="f-to" type="date" bind:value={filterDateTo} class="px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20" />
							</div>
							<div class="flex flex-col gap-1">
								<label for="f-staff" class="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Staff</label>
								<select id="f-staff" bind:value={filterStaff} class="px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:outline-none">
									<option value="">All Staff</option>
									{#each data.staff as s}
										<option value={s.id}>{s.name}</option>
									{/each}
								</select>
							</div>
							<div class="flex flex-col gap-1">
								<label for="f-project" class="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Project</label>
								<select id="f-project" bind:value={filterProject} class="px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:outline-none">
									<option value="">All Projects</option>
									{#each data.allProjects as p}
										<option value={p.id}>{p.clientName} — {p.projectName}</option>
									{/each}
								</select>
							</div>
							<div class="flex flex-col gap-1">
								<label for="f-status" class="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Status</label>
								<select id="f-status" bind:value={filterStatus} class="px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:outline-none">
									<option value="">All Statuses</option>
									<option value="active">Active</option>
									<option value="completed">Completed</option>
								</select>
							</div>
							{#if hasFilters}
								<button onclick={clearFilters} class="px-4 py-2 bg-slate-100 text-slate-600 rounded-lg text-sm font-semibold hover:bg-slate-200 transition-colors">
									Clear filters
								</button>
							{/if}
							<div class="ml-auto text-xs font-semibold text-slate-400 self-end pb-2">
								{filteredRecords.length} of {records.length} records
							</div>
						</div>
					</div>

					<div class="bg-white border border-slate-100 rounded-[1.5rem] shadow-sm overflow-hidden">
						{#if filteredRecords.length === 0}
							<div class="p-10 text-center text-slate-400 text-sm font-semibold">No records match filters.</div>
						{:else}
							<table class="w-full text-left border-collapse">
								<thead>
									<tr class="bg-slate-50 border-b border-slate-100 text-[10px] uppercase tracking-widest text-slate-400 font-bold">
										<th class="px-6 py-4">Date</th>
										<th class="px-6 py-4">Staff</th>
										<th class="px-6 py-4">Client / Site</th>
										<th class="px-6 py-4">Check In</th>
										<th class="px-6 py-4">Check Out</th>
										<th class="px-6 py-4">Tasks</th>
										<th class="px-6 py-4 text-right">Duration</th>
										<th class="px-6 py-4 text-right">Distance</th>
										<th class="px-6 py-4 text-right hidden lg:table-cell">Mileage</th>
										<th class="px-6 py-4 text-center">Status</th>
									</tr>
								</thead>
								<tbody class="text-sm">
									{#each filteredRecords as rec}
										<tr
											onclick={() => { detailRecord = rec; }}
											class="border-b border-slate-50 hover:bg-indigo-50/30 cursor-pointer transition-colors {detailRecord?.checkin.id === rec.checkin.id ? 'bg-indigo-50/50' : ''}"
										>
											<td class="px-6 py-4 font-medium text-slate-600">{formatDate(rec.checkin.timestamp)}</td>
											<td class="px-6 py-4 font-bold text-slate-800">{rec.user.name}</td>
											<td class="px-6 py-4">{rec.project.clientName}<br/><span class="text-xs text-slate-400">{rec.project.address ?? rec.project.projectName}</span></td>
											<td class="px-6 py-4 font-semibold text-slate-700">{formatTime(rec.checkin.timestamp)}</td>
											<td class="px-6 py-4 font-semibold {rec.checkout ? 'text-slate-700' : 'text-indigo-400'}">
												{rec.checkout ? formatTime(rec.checkout.timestamp) : 'Active'}
											</td>
											<td class="px-6 py-4 text-xs text-slate-500 max-w-[180px]">
												{#if rec.tasks.length > 0}
													<span class="inline-flex items-center gap-1 px-2 py-0.5 bg-indigo-50 text-indigo-600 rounded-md font-bold text-[10px]">
														{rec.tasks.length} task{rec.tasks.length !== 1 ? 's' : ''}
													</span>
												{:else}
													<span class="text-slate-300">—</span>
												{/if}
											</td>
											<td class="px-6 py-4 font-bold text-indigo-600 text-right">{formatDuration(rec.checkout?.durationMins)}</td>
											<td class="px-6 py-4 text-right text-slate-500 font-semibold text-xs">
												{rec.checkout?.distanceKm != null ? `${rec.checkout.distanceKm.toFixed(1)} km` : '—'}
											</td>
											<td class="px-6 py-4 text-right text-slate-500 font-semibold text-xs hidden lg:table-cell">
												{#if rec.checkin.startMiles != null && rec.checkin.endMiles != null}
													<span class="text-slate-700">{rec.checkin.endMiles - rec.checkin.startMiles} mi</span>
													<span class="block text-[10px] text-slate-400">{rec.checkin.startMiles}→{rec.checkin.endMiles}</span>
												{:else if rec.checkin.startMiles != null}
													<span class="text-slate-400">Start: {rec.checkin.startMiles}</span>
												{:else}
													<span class="text-slate-300">—</span>
												{/if}
											</td>
											<td class="px-6 py-4 text-center">
												<span class="inline-flex px-2 py-1 rounded-md {statusClass(rec)} text-[10px] font-bold uppercase tracking-wider">
													{getStatus(rec)}
												</span>
											</td>
										</tr>
									{/each}
								</tbody>
							</table>
						{/if}
					</div>
				</div>
				{:else if reportsTab === 'summary'}
				<div class="space-y-6">
					<!-- Per-staff summary -->
					<div class="bg-white border border-slate-100 rounded-[1.5rem] shadow-sm overflow-hidden">
						<div class="p-6 border-b border-slate-100">
							<h3 class="text-lg font-bold text-slate-800">Staff Summary</h3>
							<p class="text-xs text-slate-400 mt-1">Total hours and jobs per staff member across all time.</p>
						</div>
						{#if data.staff.length === 0}
							<div class="p-10 text-center text-slate-400 text-sm font-semibold">No staff yet.</div>
						{:else}
							<table class="w-full text-left border-collapse">
								<thead>
									<tr class="bg-slate-50 border-b border-slate-100 text-[10px] uppercase tracking-widest text-slate-400 font-bold">
										<th class="px-6 py-4">Staff</th>
										<th class="px-6 py-4 text-right">Jobs</th>
										<th class="px-6 py-4 text-right">Total Hours</th>
										<th class="px-6 py-4 text-right">Avg Duration</th>
									</tr>
								</thead>
								<tbody class="text-sm">
									{#each data.staff as member}
										{@const memberRecs = records.filter(r => r.user.id === member.id)}
										{@const totalMins = memberRecs.reduce((s, r) => s + (r.checkout?.durationMins ?? 0), 0)}
										{@const avgMins = memberRecs.length ? totalMins / memberRecs.length : 0}
										<tr class="border-b border-slate-50 hover:bg-slate-50 transition-colors">
											<td class="px-6 py-4">
												<span class="font-bold text-slate-800">{member.name}</span>
											</td>
											<td class="px-6 py-4 text-right font-bold text-slate-700">{memberRecs.length}</td>
											<td class="px-6 py-4 text-right font-bold text-indigo-600">{Math.round(totalMins / 60 * 10) / 10}h</td>
											<td class="px-6 py-4 text-right font-medium text-slate-500">{formatDuration(avgMins || null)}</td>
										</tr>
									{/each}
								</tbody>
							</table>
						{/if}
					</div>
				</div>
				{:else if reportsTab === 'weekly'}
			<!-- Weekly Reports -->
			<div class="space-y-4">
				<div class="flex flex-wrap items-center justify-between gap-3">
					<div>
						<h3 class="text-lg font-bold text-slate-800">Weekly Reports</h3>
						<p class="text-xs text-slate-400 mt-0.5">Task count summaries submitted by field staff.</p>
					</div>
					<div class="flex items-center gap-2 bg-white border border-slate-200 rounded-xl px-4 py-2 shadow-sm">
						<button onclick={() => weeklyWeekOffset--} class="text-slate-400 hover:text-slate-700 active:scale-[0.98] transition-all" aria-label="Previous week">
							<svg xmlns="http://www.w3.org/2000/svg" class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"></polyline></svg>
						</button>
						<span class="text-sm font-bold text-slate-700 min-w-[210px] text-center">{weeklyWeekLabel}</span>
						<button onclick={() => weeklyWeekOffset++} disabled={weeklyWeekOffset >= 0} class="text-slate-400 hover:text-slate-700 disabled:opacity-30 active:scale-[0.98] transition-all" aria-label="Next week">
							<svg xmlns="http://www.w3.org/2000/svg" class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg>
						</button>
					</div>
				</div>

				<div class="bg-white border border-slate-100 rounded-[1.5rem] shadow-sm overflow-hidden">
					{#if weeklyLoading}
						<div class="p-10 text-center text-slate-400 text-sm font-semibold">Loading...</div>
					{:else if weeklyRows.length === 0}
						<div class="p-10 text-center text-slate-400 text-sm font-semibold">No reports submitted for this week.</div>
					{:else}
						<div class="overflow-x-auto">
							<table class="w-full text-left border-collapse text-sm">
								<thead>
									<tr class="bg-slate-50 border-b border-slate-100 text-[10px] uppercase tracking-widest text-slate-400 font-bold">
										<th class="px-6 py-4 sticky left-0 bg-slate-50">Staff</th>
										{#each weeklyTasks as t}
											<th class="px-4 py-4 text-right">{t.name}</th>
										{/each}
									</tr>
								</thead>
								<tbody>
									{#each [...weeklyPivot.entries()] as [, u]}
										<tr class="border-b border-slate-50 hover:bg-slate-50 transition-colors">
											<td class="px-6 py-4 font-bold text-slate-800 sticky left-0 bg-white">{u.name}</td>
											{#each weeklyTasks as t}
												<td class="px-4 py-4 text-right font-medium text-slate-700">{u.byTask.has(t.id) ? u.byTask.get(t.id) : '—'}</td>
											{/each}
										</tr>
									{/each}
								</tbody>
							</table>
						</div>
					{/if}
				</div>

				<div class="flex flex-wrap gap-3 items-center">
					<button
						onclick={exportWeeklyCSV}
						disabled={weeklyRows.length === 0}
						class="flex items-center gap-2 px-5 py-2.5 bg-indigo-600 text-white rounded-xl text-sm font-bold hover:bg-indigo-700 transition-colors shadow-sm shadow-indigo-200 disabled:opacity-40"
					>
						<svg xmlns="http://www.w3.org/2000/svg" class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
						Download CSV
					</button>
					<button
						onclick={sendWeeklyToSheets}
						disabled={!sheetsWebhookUrl || weeklyRows.length === 0 || weeklySending}
						class="flex items-center gap-2 px-5 py-2.5 bg-emerald-600 text-white rounded-xl text-sm font-bold hover:bg-emerald-700 transition-colors shadow-sm shadow-emerald-200 disabled:opacity-40"
					>
						<svg xmlns="http://www.w3.org/2000/svg" class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline></svg>
						{weeklySending ? 'Sending...' : 'Send to Sheet'}
					</button>
					<button
						onclick={sendWeeklyToExcel}
						disabled={weeklyRows.length === 0 || weeklyExcelSending}
						class="flex items-center gap-2 px-5 py-2.5 bg-teal-600 text-white rounded-xl text-sm font-bold hover:bg-teal-700 transition-colors shadow-sm shadow-teal-200 disabled:opacity-40"
					>
						<svg xmlns="http://www.w3.org/2000/svg" class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 21V9"/></svg>
						{weeklyExcelSending ? 'Sending...' : 'Send to Excel'}
					</button>
					{#if !sheetsWebhookUrl}
						<p class="text-xs text-amber-500 font-semibold">No Sheet URL — <button onclick={() => setView('view-settings')} class="underline font-bold">add it in Settings</button>.</p>
					{/if}
					{#if weeklySendResult}
						<p class="text-sm font-semibold {weeklySendResult.ok ? 'text-emerald-600' : 'text-rose-500'}">{weeklySendResult.message}</p>
					{/if}
					{#if weeklyExcelResult}
						<p class="text-sm font-semibold {weeklyExcelResult.ok ? 'text-emerald-600' : 'text-rose-500'}">{weeklyExcelResult.message}</p>
					{/if}
					<button
						onclick={previewWeeklyJson}
						disabled={weeklyRows.length === 0 || weeklyJsonLoading}
						class="flex items-center gap-2 px-5 py-2.5 bg-slate-700 text-white rounded-xl text-sm font-bold hover:bg-slate-800 transition-colors shadow-sm disabled:opacity-40"
					>
						<svg xmlns="http://www.w3.org/2000/svg" class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"></polyline><polyline points="8 6 2 12 8 18"></polyline></svg>
						{weeklyJsonLoading ? 'Loading...' : 'Preview JSON'}
					</button>
				</div>

				{#if weeklyJsonPreview}
					<div class="bg-slate-900 rounded-2xl p-5">
						<div class="flex items-center justify-between mb-3">
							<span class="text-xs font-bold text-slate-400 uppercase tracking-widest">JSON Preview — Power Automate payload</span>
							<button
								onclick={() => weeklyJsonPreview = null}
								class="text-slate-500 hover:text-slate-300 transition-colors text-xs font-bold"
							>✕ Close</button>
						</div>
						<pre class="text-xs text-emerald-400 overflow-x-auto whitespace-pre-wrap break-all leading-relaxed">{JSON.stringify(weeklyJsonPreview, null, 2)}</pre>
					</div>
				{/if}
			</div>
			{/if}

			<!-- Data View -->
			{:else if activeView === 'view-data'}
				<!-- Data sub-tabs -->
				<div class="flex gap-1 p-1 bg-slate-100 rounded-2xl w-fit mb-6">
					{#each ([['team', 'Team'], ['builders', 'Builders'], ['jobs', 'Jobs'], ['tasks', 'Tasks']] as const) as [tab, label]}
						<button
							onclick={() => activeDataTab = tab}
							class="px-4 py-2 rounded-xl text-sm font-bold transition-colors {activeDataTab === tab ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'}"
						>
							{label}
						</button>
					{/each}
				</div>

				{#if activeDataTab === 'team'}
				<div class="space-y-6">

					<!-- Header + controls -->
					<div class="flex flex-wrap items-center gap-3 justify-between">
						<div>
							<h3 class="text-lg font-bold text-slate-800">Team Members ({visibleUsers.length}{showArchived ? '' : ` of ${teamUsers.length}`})</h3>
							<p class="text-xs text-slate-400 mt-0.5">Manage field staff and admin accounts.</p>
						</div>
						<div class="flex items-center gap-3">
							{#if teamUsers.some(u => u.archivedAt)}
								<button
									onclick={() => showArchived = !showArchived}
									class="flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold border transition-colors {showArchived ? 'bg-amber-50 border-amber-200 text-amber-700' : 'bg-slate-100 border-slate-200 text-slate-500 hover:bg-slate-200'}"
								>
									<svg xmlns="http://www.w3.org/2000/svg" class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="21 8 21 21 3 21 3 8"></polyline><rect x="1" y="3" width="22" height="5"></rect><line x1="10" y1="12" x2="14" y2="12"></line></svg>
									{showArchived ? 'Hide Archived' : `Show Archived (${teamUsers.filter(u => u.archivedAt).length})`}
								</button>
							{/if}
							<button
								onclick={() => { userModal = { mode: 'create', name: '', email: '', phone: '', role: 'field', password: '', error: '' }; }}
								class="flex items-center gap-2 px-5 py-2.5 bg-indigo-600 text-white rounded-xl text-sm font-bold hover:bg-indigo-700 transition-colors shadow-sm shadow-indigo-200"
							>
								<svg xmlns="http://www.w3.org/2000/svg" class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
								Add User
							</button>
						</div>
					</div>

					<!-- Users table -->
					<div class="bg-white border border-slate-100 rounded-[1.5rem] shadow-sm overflow-hidden">
						{#if visibleUsers.length === 0}
							<div class="p-10 text-center text-slate-400 text-sm font-semibold">No team members yet.</div>
						{:else}
							<table class="w-full text-left border-collapse">
								<thead>
									<tr class="bg-slate-50 border-b border-slate-100 text-[10px] uppercase tracking-widest text-slate-400 font-bold">
										<th class="px-6 py-4">Member</th>
										<th class="px-6 py-4 hidden sm:table-cell">Email</th>
										<th class="px-6 py-4 hidden md:table-cell">Phone</th>
										<th class="px-6 py-4">Role</th>
										<th class="px-6 py-4">Status</th>
										<th class="px-6 py-4 text-right hidden sm:table-cell">Jobs</th>
										<th class="px-6 py-4"></th>
									</tr>
								</thead>
								<tbody class="text-sm">
									{#each visibleUsers as member}
										{@const jobCount = records.filter(r => r.user.id === member.id).length}
										{@const isArchived = !!member.archivedAt}
										<tr class="border-b border-slate-50 transition-colors {isArchived ? 'opacity-60 bg-slate-50/50' : 'hover:bg-slate-50'}">
											<td class="px-6 py-4">
												<span class="font-bold text-slate-800">{member.name}</span>
											</td>
											<td class="px-6 py-4 text-slate-500 hidden sm:table-cell">{member.email}</td>
											<td class="px-6 py-4 text-slate-500 hidden md:table-cell">{member.phone ?? '—'}</td>
											<td class="px-6 py-4">
												<span class="inline-flex px-2.5 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider {member.role === 'admin' || member.role === 'supervisor' ? 'bg-indigo-50 text-indigo-600' : member.role === 'sales' ? 'bg-sky-50 text-sky-600' : member.role === 'builder' ? 'bg-amber-50 text-amber-700' : 'bg-slate-100 text-slate-500'}">
													{member.role}
												</span>
											</td>
											<td class="px-6 py-4">
												{#if isArchived}
													<span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider bg-amber-50 text-amber-600">
														<svg xmlns="http://www.w3.org/2000/svg" class="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="21 8 21 21 3 21 3 8"></polyline><rect x="1" y="3" width="22" height="5"></rect></svg>
														Archived
													</span>
												{:else}
													<span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider bg-emerald-50 text-emerald-600">
														<svg xmlns="http://www.w3.org/2000/svg" class="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>
														Active
													</span>
												{/if}
											</td>
											<td class="px-6 py-4 font-bold text-slate-700 text-right hidden sm:table-cell">{jobCount}</td>
											<td class="px-6 py-4">
												<div class="flex items-center justify-end gap-2">
													{#if isArchived}
														<button
															onclick={() => restoreUser(member.id)}
															class="px-3 py-1.5 rounded-lg bg-emerald-50 text-emerald-600 text-xs font-semibold hover:bg-emerald-100 transition-colors"
														>Restore</button>
														<button
															onclick={() => deleteUser(member.id, member.name)}
															class="px-3 py-1.5 rounded-lg bg-rose-50 text-rose-500 text-xs font-semibold hover:bg-rose-100 transition-colors"
														>Delete</button>
													{:else}
														<button
															onclick={() => openEditUser(member)}
															class="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-600 text-xs font-semibold hover:bg-slate-200 transition-colors"
														>Edit</button>
														{#if member.id !== data.user.id}
															<button
																onclick={() => archiveUser(member.id, member.name)}
																class="px-3 py-1.5 rounded-lg bg-amber-50 text-amber-600 text-xs font-semibold hover:bg-amber-100 transition-colors"
															>Archive</button>
														{/if}
													{/if}
												</div>
											</td>
										</tr>
									{/each}
								</tbody>
							</table>
						{/if}
					</div>
				</div>

				{:else if activeDataTab === 'builders'}
				<div class="space-y-6">
					<div class="bg-white border border-slate-100 rounded-[1.5rem] shadow-sm overflow-hidden">
						<div class="px-6 py-4 border-b border-slate-100">
							<h3 class="text-base font-bold text-slate-800">Builders</h3>
							<p class="text-xs text-slate-400 mt-0.5">Companies or clients who own the jobs.</p>
						</div>

						<!-- Add Builder Form -->
						<div class="px-6 py-4 border-b border-slate-100 bg-slate-50 flex items-center gap-3">
							<input
								type="text"
								bind:value={newBuilderName}
								placeholder="New builder name…"
								class="flex-1 px-4 py-2 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300 max-w-sm"
								onkeydown={(e) => e.key === 'Enter' && addBuilder()}
							/>
							<button
								onclick={addBuilder}
								disabled={addingBuilder || !newBuilderName.trim()}
								class="px-4 py-2 rounded-xl bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 transition-colors disabled:opacity-50 active:scale-[0.98]"
							>{addingBuilder ? 'Adding…' : 'Add Builder'}</button>
						</div>

						<table class="w-full text-left border-collapse">
							<thead>
								<tr class="bg-slate-50 border-b border-slate-100 text-[10px] uppercase tracking-widest text-slate-400 font-bold">
									<th class="px-6 py-3">Builder Name</th>
									<th class="px-6 py-3 hidden sm:table-cell w-24 text-center">Jobs</th>
									<th class="px-6 py-3 hidden md:table-cell w-36">Added</th>
									<th class="px-6 py-3 w-44"></th>
								</tr>
							</thead>
							<tbody class="text-sm">
								{#each buildersData as builder (builder.id)}
									{@const isRenaming = renamingBuilderId === builder.id}
									<tr class="border-b border-slate-50 hover:bg-slate-50 transition-colors">
										<td class="px-6 py-3 font-semibold text-slate-800">
											{#if isRenaming}
												<input
													type="text"
													bind:value={renameBuilderValue}
													class="px-3 py-1.5 rounded-xl border border-indigo-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-200 w-full max-w-xs"
													onkeydown={(e) => { if (e.key === 'Enter') renameBuilder(builder.id); if (e.key === 'Escape') { renamingBuilderId = null; } }}
												/>
											{:else}
												{builder.name}
											{/if}
										</td>
										<td class="px-6 py-3 text-center text-slate-500 hidden sm:table-cell">{builder.projectCount ?? 0}</td>
										<td class="px-6 py-3 text-slate-400 text-xs hidden md:table-cell">{new Date(builder.createdAt).toLocaleDateString()}</td>
										<td class="px-6 py-3">
											<div class="flex items-center justify-end gap-2">
												{#if isRenaming}
													<button onclick={() => renameBuilder(builder.id)} class="px-3 py-1.5 rounded-lg bg-indigo-50 text-indigo-600 text-xs font-semibold hover:bg-indigo-100 transition-colors">Save</button>
													<button onclick={() => { renamingBuilderId = null; }} class="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-500 text-xs font-semibold hover:bg-slate-200 transition-colors">Cancel</button>
												{:else}
													<button onclick={() => { renamingBuilderId = builder.id; renameBuilderValue = builder.name; }} class="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-600 text-xs font-semibold hover:bg-slate-200 transition-colors">Rename</button>
													<button onclick={() => deleteBuilder(builder.id, builder.name)} class="px-3 py-1.5 rounded-lg bg-rose-50 text-rose-500 text-xs font-semibold hover:bg-rose-100 transition-colors">Delete</button>
												{/if}
											</div>
										</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
				</div>

				{:else if activeDataTab === 'jobs'}
				<div class="space-y-6">

					<!-- Add Job Card -->
					<div class="bg-white border border-slate-100 rounded-[1.5rem] shadow-sm overflow-hidden">
						<div class="px-6 py-4 border-b border-slate-100">
							<h3 class="text-base font-bold text-slate-800">Add Job</h3>
						</div>
						<div class="px-6 py-5 flex flex-wrap items-end gap-3">
							<div class="flex flex-col gap-1">
								<label class="text-xs font-semibold text-slate-500 uppercase tracking-widest" for="job-builder-select">Builder</label>
								<select
									id="job-builder-select"
									bind:value={newJobBuilderId}
									class="px-4 py-2 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300 bg-white min-w-[180px]"
								>
									<option value="">— Select builder —</option>
									{#each buildersData as b (b.id)}
										<option value={b.id}>{b.name}</option>
									{/each}
								</select>
							</div>
							<div class="flex flex-col gap-1 flex-1 min-w-[160px]">
								<label class="text-xs font-semibold text-slate-500 uppercase tracking-widest" for="job-name-input">Job Name</label>
								<input
									id="job-name-input"
									type="text"
									bind:value={newProjectName}
									placeholder="e.g. Carols Countryside"
									class="px-4 py-2 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300"
									onkeydown={(e) => e.key === 'Enter' && addJob()}
								/>
							</div>
							<button
								onclick={addJob}
								disabled={addingJob || !newProjectName.trim() || !newJobBuilderId}
								class="px-5 py-2 rounded-xl bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 transition-colors disabled:opacity-50 active:scale-[0.98]"
							>{addingJob ? 'Adding…' : 'Add Job'}</button>
						</div>
					</div>

					<!-- Jobs Table -->
					<div class="bg-white border border-slate-100 rounded-[1.5rem] shadow-sm overflow-hidden">
						<div class="px-6 py-4 border-b border-slate-100">
							<h3 class="text-base font-bold text-slate-800">All Jobs</h3>
							<p class="text-xs text-slate-400 mt-0.5">{allJobsList.length} job{allJobsList.length !== 1 ? 's' : ''} total</p>
						</div>

						{#if !jobsLoaded}
							<div class="px-6 py-8 text-center text-slate-400 text-sm">Loading…</div>
						{:else if allJobsList.length === 0}
							<div class="px-6 py-8 text-center text-slate-400 text-sm">No jobs yet. Add one above.</div>
						{:else}
							<table class="w-full text-left border-collapse">
								<thead>
									<tr class="bg-slate-50 border-b border-slate-100 text-[10px] uppercase tracking-widest text-slate-400 font-bold">
										<th class="px-6 py-3">Job Name</th>
										<th class="px-6 py-3 hidden sm:table-cell">Builder</th>
										<th class="px-6 py-3 hidden md:table-cell w-28">Status</th>
										<th class="px-6 py-3 w-48"></th>
									</tr>
								</thead>
								<tbody class="text-sm">
									{#each allJobsList as job (job.id)}
										{@const isRenaming = renamingProjectId === job.id}
										<tr class="border-b border-slate-50 hover:bg-slate-50 transition-colors">
											<td class="px-6 py-3 font-medium text-slate-800">
												{#if isRenaming}
													<input
														type="text"
														bind:value={renameProjectValue}
														class="px-3 py-1.5 rounded-xl border border-indigo-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-200 w-full max-w-xs"
														onkeydown={(e) => { if (e.key === 'Enter') renameProject(job.id, job.builderId ?? ''); if (e.key === 'Escape') { renamingProjectId = null; } }}
													/>
												{:else}
													{job.projectName}
												{/if}
											</td>
											<td class="px-6 py-3 text-slate-500 hidden sm:table-cell">{job.builderName ?? '—'}</td>
											<td class="px-6 py-3 hidden md:table-cell">
												<span class="px-2 py-0.5 rounded-full text-[10px] font-semibold {job.status === 'active' ? 'bg-emerald-50 text-emerald-600' : 'bg-slate-100 text-slate-400'}">
													{job.status === 'active' ? 'Active' : 'Archived'}
												</span>
											</td>
											<td class="px-6 py-3">
												<div class="flex items-center justify-end gap-2">
													{#if isRenaming}
														<button onclick={() => renameProject(job.id, job.builderId ?? '')} class="px-3 py-1.5 rounded-lg bg-indigo-50 text-indigo-600 text-xs font-semibold hover:bg-indigo-100 transition-colors">Save</button>
														<button onclick={() => { renamingProjectId = null; }} class="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-500 text-xs font-semibold hover:bg-slate-200 transition-colors">Cancel</button>
													{:else}
														<button onclick={() => { renamingProjectId = job.id; renameProjectValue = job.projectName; }} class="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-600 text-xs font-semibold hover:bg-slate-200 transition-colors">Rename</button>
														{#if job.status === 'active'}
															<button onclick={() => archiveProject(job.id, job.builderId ?? '')} class="px-3 py-1.5 rounded-lg bg-amber-50 text-amber-600 text-xs font-semibold hover:bg-amber-100 transition-colors">Archive</button>
														{:else}
															<button onclick={() => restoreProject(job.id, job.builderId ?? '')} class="px-3 py-1.5 rounded-lg bg-emerald-50 text-emerald-600 text-xs font-semibold hover:bg-emerald-100 transition-colors">Restore</button>
														{/if}
														<button onclick={() => deleteProject(job.id, job.builderId ?? '', job.projectName)} class="px-3 py-1.5 rounded-lg bg-rose-50 text-rose-500 text-xs font-semibold hover:bg-rose-100 transition-colors">Delete</button>
													{/if}
												</div>
											</td>
										</tr>
									{/each}
								</tbody>
							</table>
						{/if}
					</div>

					<!-- CSV Import Card -->
					<div class="bg-white border border-slate-100 rounded-[1.5rem] shadow-sm overflow-hidden">
						<div class="px-6 py-4 border-b border-slate-100">
							<h3 class="text-base font-bold text-slate-800">CSV Bulk Import</h3>
							<p class="text-xs text-slate-400 mt-0.5">Two columns: <code class="bg-slate-100 px-1 rounded text-slate-600">Builder Name, Job Name</code> — one per line. No header needed.</p>
						</div>
						<div class="px-6 py-5 space-y-4">
							<textarea
								bind:value={csvText}
								placeholder={"Harley Construction,Carols Countryside\nJ2 Construction,Abbott"}
								rows="6"
								class="w-full px-4 py-3 rounded-xl border border-slate-200 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-indigo-300 resize-y"
							></textarea>

							{#if csvPreview.length > 0}
								<div class="overflow-x-auto">
									<table class="w-full text-xs border-collapse">
										<thead>
											<tr class="text-[10px] uppercase tracking-widest text-slate-400 font-bold border-b border-slate-200">
												<th class="pb-2 pr-4 text-left">Builder</th>
												<th class="pb-2 text-left">Job</th>
											</tr>
										</thead>
										<tbody>
											{#each csvPreview as row}
												<tr class="border-b border-slate-50">
													<td class="py-1.5 pr-4 font-medium text-slate-700">{row.builderName}</td>
													<td class="py-1.5 text-slate-700">{row.projectName}</td>
												</tr>
											{/each}
										</tbody>
									</table>
									<p class="mt-2 text-xs text-slate-400">{csvPreview.length} row{csvPreview.length !== 1 ? 's' : ''} parsed</p>
								</div>
							{/if}

							<div class="flex items-center gap-4">
								<button
									onclick={importCSV}
									disabled={importing || csvPreview.length === 0}
									class="px-5 py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 transition-colors disabled:opacity-50 active:scale-[0.98]"
								>{importing ? 'Importing…' : 'Import'}</button>
								{#if importResult}
									<p class="text-sm text-emerald-600 font-medium">Imported {importResult.imported} job{importResult.imported !== 1 ? 's' : ''}{importResult.skipped > 0 ? `, skipped ${importResult.skipped}` : ''}.</p>
								{/if}
							</div>
						</div>
					</div>

				</div>

				{:else if activeDataTab === 'tasks'}
				<div class="space-y-6">
					<div>
						<h3 class="text-lg font-bold text-slate-800">Task Billing Rates</h3>
						<p class="text-xs text-slate-400 mt-0.5">Set the dollar rate per task used in invoice exports.</p>
					</div>
					<div class="bg-white border border-slate-100 rounded-[1.5rem] shadow-sm overflow-hidden">
						<table class="w-full text-left border-collapse">
							<thead>
								<tr class="bg-slate-50 border-b border-slate-100 text-[10px] uppercase tracking-widest text-slate-400 font-bold">
									<th class="px-6 py-4">Task</th>
									<th class="px-6 py-4 hidden sm:table-cell">Unit</th>
									<th class="px-6 py-4 w-40">Rate ($/unit)</th>
									<th class="px-6 py-4 w-20"></th>
								</tr>
							</thead>
							<tbody class="text-sm">
								{#each taskRates as task}
									<tr class="border-b border-slate-50 hover:bg-slate-50 transition-colors">
										<td class="px-6 py-3 font-semibold text-slate-800">{task.name}</td>
										<td class="px-6 py-3 text-slate-500 hidden sm:table-cell">{task.unitLabel ?? '—'}</td>
										<td class="px-6 py-3">
											<div class="relative flex items-center">
												<span class="absolute left-3 text-slate-400 text-sm font-semibold">$</span>
												<input
													type="number"
													min="0"
													step="0.01"
													placeholder="0.00"
													bind:value={task.rate}
													class="w-full pl-7 pr-3 py-1.5 rounded-xl border border-slate-200 text-sm font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-300 focus:border-indigo-400"
												/>
											</div>
										</td>
										<td class="px-6 py-3">
											<div class="flex items-center gap-2">
												<button
													onclick={() => saveTaskRate(task)}
													disabled={taskRateSaving[task.id]}
													class="px-3 py-1.5 rounded-lg text-xs font-bold transition-colors {taskRateSaved[task.id] ? 'bg-emerald-50 text-emerald-600' : 'bg-indigo-50 text-indigo-600 hover:bg-indigo-100'}"
												>
													{taskRateSaved[task.id] ? 'Saved' : taskRateSaving[task.id] ? '...' : 'Save'}
												</button>
												<button
													onclick={() => deleteTask(task.id)}
													aria-label="Delete task"
													class="w-7 h-7 rounded-lg flex items-center justify-center bg-rose-50 text-rose-400 hover:bg-rose-100 transition-colors"
												>
													<svg xmlns="http://www.w3.org/2000/svg" class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path><path d="M10 11v6"></path><path d="M14 11v6"></path><path d="M9 6V4h6v2"></path></svg>
												</button>
											</div>
										</td>
									</tr>
								{/each}
							</tbody>
						</table>
						<!-- Add new task -->
						<div class="px-6 py-4 border-t border-slate-100 bg-slate-50/50 flex flex-wrap items-end gap-3">
							<div class="flex flex-col gap-1 flex-1 min-w-32">
								<label class="text-[10px] font-bold uppercase tracking-widest text-slate-400">Task Name</label>
								<input
									type="text"
									bind:value={newTaskName}
									placeholder="e.g. Silt Fence Install"
									class="px-3 py-1.5 rounded-xl border border-slate-200 text-sm font-semibold text-slate-800 placeholder:text-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-300"
								/>
							</div>
							<div class="flex flex-col gap-1 w-28">
								<label class="text-[10px] font-bold uppercase tracking-widest text-slate-400">Unit Label</label>
								<input
									type="text"
									bind:value={newTaskUnit}
									placeholder="hours / units"
									class="px-3 py-1.5 rounded-xl border border-slate-200 text-sm font-semibold text-slate-800 placeholder:text-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-300"
								/>
							</div>
							<div class="flex items-center gap-2 pb-1.5">
								<input type="checkbox" id="new-task-qty" bind:checked={newTaskRequiresQty} class="rounded accent-indigo-600" />
								<label for="new-task-qty" class="text-xs font-semibold text-slate-600 whitespace-nowrap">Requires qty</label>
							</div>
							<button
								onclick={addTask}
								disabled={newTaskSaving || !newTaskName.trim()}
								class="px-4 py-1.5 rounded-xl text-sm font-bold bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-40 transition-colors whitespace-nowrap"
							>
								{newTaskSaving ? 'Adding...' : '+ Add Task'}
							</button>
						</div>
					</div>
				</div>
				{/if}

			<!-- Settings View -->
			{:else if activeView === 'view-settings'}
				<div class="space-y-6">

					<!-- Google Sheets Integration -->
					<div>
						<h3 class="text-lg font-bold text-slate-800">Google Sheets Integration</h3>
						<p class="text-xs text-slate-400 mt-0.5">Save your Apps Script Web App URL once — used automatically when sending invoice exports to Google Sheets.</p>
					</div>
					<div class="bg-white border border-slate-100 rounded-[1.5rem] shadow-sm p-6 space-y-4">
						<div class="flex flex-col gap-1">
							<label class="text-[10px] font-bold uppercase tracking-widest text-slate-400">Apps Script Web App URL</label>
							<input
								type="url"
								bind:value={sheetsWebhookUrl}
								placeholder="https://script.google.com/macros/s/.../exec"
								class="w-full px-4 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold text-slate-700 placeholder:text-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-300"
							/>
						</div>
						<div class="flex flex-col gap-1">
							<label class="text-[10px] font-bold uppercase tracking-widest text-slate-400">Spreadsheet URL <span class="normal-case text-slate-300 font-normal">(for Open Sheet button)</span></label>
							<input
								type="url"
								bind:value={sheetsSpreadsheetUrl}
								placeholder="https://docs.google.com/spreadsheets/d/..."
								class="w-full px-4 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold text-slate-700 placeholder:text-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-300"
							/>
						</div>
						<button
							onclick={saveSettings}
							disabled={settingsSaving}
							class="px-5 py-2.5 rounded-xl text-sm font-bold transition-colors {settingsSaved ? 'bg-emerald-50 text-emerald-600' : 'bg-indigo-50 text-indigo-600 hover:bg-indigo-100'} disabled:opacity-40"
						>
							{settingsSaved ? 'Saved' : settingsSaving ? 'Saving...' : 'Save URL'}
						</button>
					</div>

					<!-- Microsoft Excel Integration -->
					<div>
						<h3 class="text-lg font-bold text-slate-800">Microsoft Excel Integration</h3>
						<p class="text-xs text-slate-400 mt-0.5">Connect your Microsoft account to send weekly reports directly to an Excel file on OneDrive/SharePoint.</p>
					</div>
					<div class="bg-white border border-slate-100 rounded-[1.5rem] shadow-sm p-6 space-y-4">
						<!-- Connection status -->
						<div class="flex items-center justify-between">
							<div class="flex items-center gap-2">
								<div class="w-2.5 h-2.5 rounded-full {msConnected ? 'bg-emerald-400' : 'bg-slate-300'}"></div>
								<span class="text-sm font-semibold text-slate-700">{msConnected ? 'Microsoft account connected' : 'Not connected'}</span>
							</div>
							<a
								href="/api/auth/microsoft"
								class="px-4 py-2 rounded-xl text-xs font-bold transition-colors {msConnected ? 'bg-slate-100 text-slate-500 hover:bg-slate-200' : 'bg-indigo-600 text-white hover:bg-indigo-700'}"
							>
								{msConnected ? 'Reconnect' : 'Connect Microsoft Account'}
							</a>
						</div>

						{#if msConnected}
							<!-- Selected file -->
							{#if msSelectedFileName}
								<div class="flex items-center gap-3 px-4 py-3 bg-teal-50 border border-teal-100 rounded-xl">
									<svg xmlns="http://www.w3.org/2000/svg" class="w-4 h-4 text-teal-600 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 21V9"/></svg>
									<span class="text-sm font-semibold text-teal-800 truncate">{msSelectedFileName}</span>
								</div>
							{/if}

							<!-- Browse files -->
							<div class="space-y-2">
								<button
									onclick={loadOneDriveFiles}
									disabled={msFilesLoading}
									class="flex items-center gap-2 px-4 py-2 bg-slate-100 text-slate-700 rounded-xl text-sm font-bold hover:bg-slate-200 transition-colors disabled:opacity-40"
								>
									<svg xmlns="http://www.w3.org/2000/svg" class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 15v4c0 1.1.9 2 2 2h14a2 2 0 0 0 2-2v-4M17 9l-5 5-5-5M12 12.8V2.5"/></svg>
									{msFilesLoading ? 'Loading...' : 'Browse OneDrive Files'}
								</button>

								{#if msFilesError}
									<p class="text-xs text-rose-500 font-semibold">{msFilesError}</p>
								{/if}

								{#if msFiles.length > 0}
									<div class="border border-slate-100 rounded-xl overflow-hidden divide-y divide-slate-50">
										{#each msFiles as file}
											<button
												onclick={() => selectExcelFile(file)}
												class="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-slate-50 transition-colors {msSelectedItemId === file.itemId ? 'bg-teal-50' : ''}"
											>
												<svg xmlns="http://www.w3.org/2000/svg" class="w-4 h-4 text-teal-500 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 21V9"/></svg>
												<span class="text-sm font-semibold text-slate-700 truncate">{file.name}</span>
												{#if msSelectedItemId === file.itemId}
													<svg xmlns="http://www.w3.org/2000/svg" class="w-4 h-4 text-teal-500 ml-auto shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
												{/if}
											</button>
										{/each}
									</div>
								{/if}
							</div>

							{#if msSelectedItemId}
								<button
									onclick={saveExcelFile}
									disabled={msFileSaving}
									class="px-5 py-2.5 rounded-xl text-sm font-bold transition-colors {msFileSaved ? 'bg-emerald-50 text-emerald-600' : 'bg-teal-50 text-teal-700 hover:bg-teal-100'} disabled:opacity-40"
								>
									{msFileSaved ? 'Saved' : msFileSaving ? 'Saving...' : 'Save Excel File'}
								</button>
							{/if}
						{/if}
					</div>

					<!-- Change Password -->
					<div>
						<h3 class="text-lg font-bold text-slate-800">Change Password</h3>
						<p class="text-xs text-slate-400 mt-0.5">Update your admin account password.</p>
					</div>
					<div class="bg-white border border-slate-100 rounded-[1.5rem] shadow-sm p-6 space-y-4">
						<div class="flex flex-col gap-1">
							<label for="current-password" class="text-[10px] font-bold uppercase tracking-widest text-slate-400">Current Password</label>
							<input
								id="current-password"
								type="password"
								bind:value={pwCurrent}
								placeholder="••••••••"
								class="w-full px-4 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold text-slate-700 placeholder:text-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-300"
							/>
						</div>
						<div class="flex flex-col gap-1">
							<label for="new-password" class="text-[10px] font-bold uppercase tracking-widest text-slate-400">New Password</label>
							<input
								id="new-password"
								type="password"
								bind:value={pwNew}
								placeholder="••••••••"
								class="w-full px-4 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold text-slate-700 placeholder:text-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-300"
							/>
						</div>
						<div class="flex flex-col gap-1">
							<label for="confirm-password" class="text-[10px] font-bold uppercase tracking-widest text-slate-400">Confirm New Password</label>
							<input
								id="confirm-password"
								type="password"
								bind:value={pwConfirm}
								placeholder="••••••••"
								class="w-full px-4 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold text-slate-700 placeholder:text-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-300"
							/>
						</div>
						{#if pwError}
							<p class="text-xs text-rose-500 font-semibold">{pwError}</p>
						{/if}
						<button
							onclick={changePassword}
							disabled={pwSaving}
							class="px-5 py-2.5 rounded-xl text-sm font-bold transition-colors {pwSaved ? 'bg-emerald-50 text-emerald-600' : 'bg-indigo-50 text-indigo-600 hover:bg-indigo-100'} disabled:opacity-40"
						>
							{pwSaved ? 'Password Updated' : pwSaving ? 'Saving...' : 'Change Password'}
						</button>
					</div>

				</div>

			{/if}

		</div>
	</main>
</div>

<!-- Mobile bottom nav -->
<nav class="lg:hidden fixed bottom-0 left-0 right-0 z-20 bg-white border-t border-slate-100 flex items-stretch" style="padding-bottom: env(safe-area-inset-bottom);">
	{#each [
		{ id: 'view-dashboard', label: 'Dash', icon: 'layout' },
		{ id: 'view-reports', label: 'Reports', icon: 'bar-chart' },
		{ id: 'view-data', label: 'Data', icon: 'database' },
		{ id: 'view-settings', label: 'Settings', icon: 'settings' }
	] as item}
		<button
			onclick={() => {
				if (item.id === 'view-reports') openReports('timesheets');
				else setView(item.id);
				sidebarOpen = false;
			}}
			class="flex-1 flex flex-col items-center justify-center gap-1 py-2 text-[10px] font-bold tracking-wide transition-colors {activeView === item.id ? 'text-indigo-600' : 'text-slate-400'}"
		>
			<svg xmlns="http://www.w3.org/2000/svg" class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
				{#if item.icon === 'layout'}
					<rect x="3" y="3" width="7" height="7"></rect><rect x="14" y="3" width="7" height="7"></rect><rect x="14" y="14" width="7" height="7"></rect><rect x="3" y="14" width="7" height="7"></rect>
				{:else if item.icon === 'briefcase'}
					<rect x="2" y="7" width="20" height="14" rx="2" ry="2"></rect><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"></path>
				{:else if item.icon === 'bar-chart'}
					<line x1="18" y1="20" x2="18" y2="10"></line><line x1="12" y1="20" x2="12" y2="4"></line><line x1="6" y1="20" x2="6" y2="14"></line>
				{:else if item.icon === 'database'}
					<ellipse cx="12" cy="5" rx="9" ry="3"></ellipse><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"></path><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"></path>
				{:else if item.icon === 'settings'}
					<circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path>
				{/if}
			</svg>
			{item.label}
		</button>
	{/each}
</nav>

<!-- Job Detail Slide-over -->
{#if detailRecord}
	<!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
	<div class="fixed inset-0 z-50 flex justify-end" onclick={(e) => { if (e.target === e.currentTarget) detailRecord = null; }}>
		<div class="absolute inset-0 bg-slate-900/30 backdrop-blur-sm" onclick={() => detailRecord = null}></div>
		<div class="relative bg-white w-full max-w-md h-full shadow-2xl flex flex-col overflow-hidden">
			<!-- Header -->
			<div class="px-6 py-5 border-b border-slate-100 flex items-start justify-between gap-4 shrink-0">
				<div>
					<p class="text-[10px] font-bold text-indigo-500 uppercase tracking-widest mb-0.5">{detailRecord.project.clientName}</p>
					<h3 class="text-lg font-extrabold text-slate-900">{detailRecord.project.projectName}</h3>
					<p class="text-xs font-semibold text-slate-400 mt-0.5">{detailRecord.user.name} · {formatDate(detailRecord.checkin.timestamp)}</p>
				</div>
				<button onclick={() => detailRecord = null} class="w-8 h-8 flex items-center justify-center rounded-full hover:bg-slate-100 text-slate-400 transition-colors shrink-0 mt-0.5">
					<svg xmlns="http://www.w3.org/2000/svg" class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
				</button>
			</div>

			<div class="flex-1 overflow-y-auto px-6 py-5 space-y-6">

				<!-- Times -->
				<div class="grid grid-cols-2 gap-3">
					<div class="bg-slate-50 rounded-2xl p-4">
						<p class="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">Check In</p>
						<p class="text-lg font-extrabold text-slate-800">{formatTime(detailRecord.checkin.timestamp)}</p>
						{#if detailRecord.checkin.locationName}
							<p class="text-[11px] text-slate-400 font-semibold mt-1 leading-snug">{detailRecord.checkin.locationName}</p>
						{:else}
							<p class="text-[11px] text-slate-300 font-semibold mt-1">No GPS</p>
						{/if}
					</div>
					<div class="bg-slate-50 rounded-2xl p-4">
						<p class="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">Check Out</p>
						<p class="text-lg font-extrabold {detailRecord.checkout ? 'text-slate-800' : 'text-indigo-400'}">
							{detailRecord.checkout ? formatTime(detailRecord.checkout.timestamp) : 'Active'}
						</p>
						{#if detailRecord.checkout?.locationName}
							<p class="text-[11px] text-slate-400 font-semibold mt-1 leading-snug">{detailRecord.checkout.locationName}</p>
						{:else if detailRecord.checkout}
							<p class="text-[11px] text-slate-300 font-semibold mt-1">No GPS</p>
						{/if}
					</div>
					<div class="bg-indigo-50 rounded-2xl p-4">
						<p class="text-[10px] font-bold text-indigo-400 uppercase tracking-wider mb-1.5">Duration</p>
						<p class="text-lg font-extrabold text-indigo-600">{formatDuration(detailRecord.checkout?.durationMins)}</p>
					</div>
					<div class="bg-slate-50 rounded-2xl p-4">
						<p class="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">Distance</p>
						<p class="text-lg font-extrabold text-slate-800">
							{detailRecord.checkout?.distanceKm != null ? `${detailRecord.checkout.distanceKm.toFixed(1)} km` : '—'}
						</p>
					</div>
					<div class="bg-slate-50 rounded-2xl p-4 col-span-2">
						<p class="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">Mileage</p>
						{#if detailRecord.checkin.startMiles != null || detailRecord.checkin.endMiles != null}
							<div class="flex items-baseline gap-3">
								<div>
									<span class="text-[10px] text-slate-400 font-semibold block">Start</span>
									<span class="text-lg font-extrabold text-slate-800">{detailRecord.checkin.startMiles ?? '—'}</span>
								</div>
								<span class="text-slate-300 font-bold">→</span>
								<div>
									<span class="text-[10px] text-slate-400 font-semibold block">End</span>
									<span class="text-lg font-extrabold text-slate-800">{detailRecord.checkin.endMiles ?? '—'}</span>
								</div>
								{#if detailRecord.checkin.startMiles != null && detailRecord.checkin.endMiles != null}
									<div class="ml-auto">
										<span class="text-[10px] text-slate-400 font-semibold block text-right">Total</span>
										<span class="text-lg font-extrabold text-indigo-600">{detailRecord.checkin.endMiles - detailRecord.checkin.startMiles} mi</span>
									</div>
								{/if}
							</div>
						{:else}
							<p class="text-lg font-extrabold text-slate-300">—</p>
						{/if}
					</div>
				</div>

				<!-- Tasks -->
				<div>
					{#if detailTaskProjects.length > 0}
						<div class="mb-4 rounded-2xl border border-slate-100 bg-slate-50 px-4 py-3">
							<div class="flex items-start justify-between gap-3">
								<div>
									<p class="text-[10px] font-bold uppercase tracking-widest text-indigo-500">
										{detailTaskProjects.length > 1 ? 'Multiple Projects' : 'Project'}
									</p>
									<p class="mt-1 text-sm font-extrabold text-slate-800">
										{detailTaskProjects.length} Selected Project{detailTaskProjects.length !== 1 ? 's' : ''}
									</p>
								</div>
							</div>
							<div class="mt-3 flex flex-wrap gap-2">
								{#each detailTaskProjects as label}
									<span class="rounded-full bg-white px-3 py-1 text-[11px] font-semibold text-slate-600 shadow-sm ring-1 ring-slate-100">
										{label}
									</span>
								{/each}
							</div>
						</div>
					{/if}
					<p class="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-3">Service Tasks</p>
					{#if detailRecord.tasks.length > 0}
						<div class="space-y-2">
							{#each detailRecord.tasks as t}
								<div class="bg-slate-50 rounded-xl px-4 py-3">
									{#if getTaskProjectLabel(t)}
										<p class="mb-1 text-[10px] font-bold uppercase tracking-widest text-indigo-500">
											{getTaskProjectLabel(t)}
										</p>
									{/if}
									<div class="flex items-center justify-between">
										<span class="text-sm font-semibold text-slate-700">{t.taskName}</span>
										{#if t.requiresQuantity && t.quantity != null}
											<span class="text-sm font-bold text-indigo-600">{t.quantity} {t.unitLabel ?? ''}</span>
										{/if}
									</div>
									{#if t.completedAt || t.locationName}
										<div class="mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5">
											{#if t.completedAt}
												<span class="text-[11px] text-slate-400 font-semibold flex items-center gap-1">
													<svg xmlns="http://www.w3.org/2000/svg" class="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>
													{new Date(t.completedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
												</span>
											{/if}
											{#if t.locationName}
												<span class="text-[11px] text-slate-400 font-semibold flex items-center gap-1">
													<svg xmlns="http://www.w3.org/2000/svg" class="w-3 h-3 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"></path><circle cx="12" cy="10" r="3"></circle></svg>
													{t.locationName}
												</span>
											{/if}
										</div>
									{/if}
									{#if t.notes}
										<p class="mt-1 text-[11px] text-slate-500 italic">{t.notes}</p>
									{/if}
								</div>
							{/each}
						</div>
					{:else}
						<p class="text-sm text-slate-300 font-semibold italic">No tasks recorded</p>
					{/if}
				</div>

				<!-- Route Map -->
				<div>
					<div class="flex items-center justify-between mb-3">
						<p class="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Route</p>
						{#if !routeShown}
							<button
								onclick={() => showRoute(detailRecord!)}
								class="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 text-white text-[11px] font-bold rounded-lg hover:bg-indigo-700 transition-colors active:scale-[0.98]"
							>
								<svg xmlns="http://www.w3.org/2000/svg" class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6"></polygon><line x1="8" y1="2" x2="8" y2="18"></line><line x1="16" y1="6" x2="16" y2="22"></line></svg>
								Show Route
							</button>
						{/if}
					</div>
					{#if routeShown}
						<div class="rounded-2xl overflow-hidden border border-slate-100 relative" style="height: 260px;">
							<div bind:this={routeMapContainer} class="absolute inset-0"></div>
							{#if routeLoading}
								<div class="absolute inset-0 bg-white/80 backdrop-blur-sm flex items-center justify-center z-10">
									<div class="flex items-center gap-2 text-sm font-semibold text-slate-500">
										<svg class="w-4 h-4 animate-spin" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle><path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"></path></svg>
										Calculating route…
									</div>
								</div>
							{/if}
							<div class="absolute bottom-2 left-2 z-10 bg-white/90 backdrop-blur-sm rounded-xl px-2.5 py-2 shadow-sm border border-slate-100 flex flex-col gap-1 text-[10px] font-semibold text-slate-600">
								<div class="flex items-center gap-1.5"><span class="w-3 h-3 rounded-full bg-indigo-600 shrink-0 border border-white"></span> Check In</div>
								<div class="flex items-center gap-1.5"><span class="w-3 h-3 rounded-full bg-sky-500 shrink-0 border border-white"></span> Task</div>
								<div class="flex items-center gap-1.5"><span class="w-3 h-3 rounded-full bg-emerald-500 shrink-0 border border-white"></span> Check Out</div>
							</div>
							<button
								onclick={() => { routeMap?.remove(); routeMap = null; routeShown = false; routeError = null; }}
								class="absolute top-2 right-2 z-10 w-7 h-7 bg-white/90 backdrop-blur-sm rounded-full flex items-center justify-center shadow-sm border border-slate-100 text-slate-400 hover:text-slate-600 transition-colors"
							>
								<svg xmlns="http://www.w3.org/2000/svg" class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
							</button>
						</div>
						{#if routeError}
							<p class="mt-2 text-[11px] text-amber-600 font-semibold">{routeError}</p>
						{/if}
					{/if}
				</div>

			<!-- Notes -->
				<div>
					<p class="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-3">Notes</p>
					{#if detailRecord.notes?.generalNotes}
						<div class="bg-slate-50 rounded-xl px-4 py-3 text-sm font-medium text-slate-600 leading-relaxed">
							{detailRecord.notes.generalNotes}
						</div>
					{:else}
						<p class="text-sm text-slate-300 font-semibold italic">No notes recorded</p>
					{/if}
				</div>

				<!-- Photos -->
				<div>
					<p class="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-3">
						Site Photos <span class="text-slate-300 normal-case font-semibold">({detailRecord.photos.length})</span>
					</p>
					{#if detailRecord.photos.length > 0}
						<div class="grid grid-cols-3 gap-2">
							{#each detailRecord.photos as photo}
								<a href={photo.filePath} target="_blank" rel="noopener noreferrer" class="block aspect-square rounded-xl overflow-hidden bg-slate-100 hover:opacity-90 transition-opacity">
									<img src={photo.filePath} alt="site photo" class="w-full h-full object-cover" />
								</a>
							{/each}
						</div>
					{:else}
						<p class="text-sm text-slate-300 font-semibold italic">No photos uploaded</p>
					{/if}
				</div>

			</div>

			<!-- Footer status -->
			<div class="px-6 py-4 border-t border-slate-100 shrink-0 flex items-center justify-between">
				<span class="inline-flex px-3 py-1.5 rounded-lg {statusClass(detailRecord)} text-[11px] font-bold uppercase tracking-wider">
					{getStatus(detailRecord)}
				</span>
				{#if detailRecord.project.address}
					<p class="text-xs text-slate-400 font-semibold truncate max-w-[220px]">{detailRecord.project.address}</p>
				{/if}
			</div>
		</div>
	</div>
{/if}

<!-- User modal (create / edit) -->
{#if userModal}
	<div
		class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-sm"
		onclick={(e) => { if (e.target === e.currentTarget) userModal = null; }}
	>
		<div class="bg-white rounded-[1.5rem] shadow-2xl w-full max-w-md mx-4 overflow-hidden">
			<div class="p-6 border-b border-slate-100 flex items-center justify-between">
				<h3 class="text-lg font-extrabold text-slate-800">{userModal.mode === 'create' ? 'Add Team Member' : 'Edit User'}</h3>
				<button onclick={() => userModal = null} class="w-8 h-8 flex items-center justify-center rounded-full hover:bg-slate-100 text-slate-400 text-lg font-bold transition-colors">✕</button>
			</div>
			<form onsubmit={submitUserModal} class="p-6 space-y-4">
				{#if userModal.error}
					<div class="bg-rose-50 border border-rose-200 text-rose-600 text-sm font-semibold px-4 py-3 rounded-xl">{userModal.error}</div>
				{/if}

				<div class="grid grid-cols-2 gap-4">
					<div class="col-span-2 flex flex-col gap-1">
						<label for="um-name" class="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Full Name</label>
						<input id="um-name" type="text" bind:value={userModal.name} required placeholder="Jane Smith" class="px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20" />
					</div>
					<div class="col-span-2 flex flex-col gap-1">
						<label for="um-email" class="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Email</label>
						<input id="um-email" type="email" bind:value={userModal.email} required placeholder="jane@company.com" class="px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20" />
					</div>
					<div class="flex flex-col gap-1">
						<label for="um-phone" class="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Phone</label>
						<input id="um-phone" type="tel" bind:value={userModal.phone} placeholder="+1 555 000 0000" class="px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20" />
					</div>
					<div class="flex flex-col gap-1">
						<label for="um-role" class="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Role</label>
						<select id="um-role" bind:value={userModal.role} class="px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none">
							<option value="field">Field</option>
							<option value="admin">Admin</option>
							<option value="supervisor">Supervisor</option>
							<option value="sales">Sales</option>
							<option value="builder">Builder</option>
						</select>
					</div>
					<div class="col-span-2 flex flex-col gap-1">
						<label for="um-password" class="text-[10px] font-bold text-slate-400 uppercase tracking-widest">
							{userModal.mode === 'create' ? 'Password' : 'New Password (leave blank to keep)'}
						</label>
						<input id="um-password" type="password" bind:value={userModal.password} placeholder={userModal.mode === 'create' ? 'Min 6 characters' : 'Leave blank to keep current'} class="px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20" />
					</div>
				</div>

				<div class="flex gap-3 pt-2">
					<button type="button" onclick={() => userModal = null} class="flex-1 py-3 rounded-xl bg-slate-100 text-slate-600 text-sm font-bold hover:bg-slate-200 transition-colors">Cancel</button>
					<button type="submit" disabled={userModalSaving} class="flex-1 py-3 rounded-xl bg-indigo-600 text-white text-sm font-bold hover:bg-indigo-700 transition-colors shadow-md shadow-indigo-200 disabled:opacity-60">
						{userModalSaving ? 'Saving…' : userModal.mode === 'create' ? 'Create User' : 'Save Changes'}
					</button>
				</div>
			</form>
		</div>
	</div>
{/if}

<style>
/* ── DESIGN TOKENS ─────────────────────────────────── */
:global(.adm-root) {
	--adm-primary: #0F172A;
	--adm-accent: #2563EB;
	--adm-accent-hover: #1D4ED8;
	--adm-teal: #0D9488;
	--adm-bg: #F1F5F9;
	--adm-surface: #FFFFFF;
	--adm-border: #E2E8F0;
	--adm-text: #0F172A;
	--adm-muted: #64748B;
	--adm-light: #94A3B8;
	--adm-success: #10B981;
	--adm-sidebar-w: 260px;
	--adm-header-h: 64px;
	font-family: 'Plus Jakarta Sans', sans-serif;
	display: flex;
	height: 100vh;
	overflow: hidden;
	background: var(--adm-bg);
	color: var(--adm-text);
}

/* ── BACKDROP ──────────────────────────────────────── */
:global(.adm-backdrop) {
	position: fixed;
	inset: 0;
	z-index: 30;
	background: rgba(15,23,42,.45);
	backdrop-filter: blur(3px);
}

/* ── SIDEBAR ───────────────────────────────────────── */
:global(.adm-sidebar) {
	width: var(--adm-sidebar-w);
	background: var(--adm-primary);
	color: #CBD5E1;
	display: flex;
	flex-direction: column;
	flex-shrink: 0;
	height: 100vh;
	position: fixed;
	left: 0;
	top: 0;
	z-index: 40;
	overflow-y: auto;
	transition: transform 0.3s ease;
	transform: translateX(-100%);
}
@media (min-width: 1024px) {
	:global(.adm-sidebar) {
		position: static;
		transform: none;
	}
}
:global(.adm-sidebar--open) {
	transform: translateX(0) !important;
}

/* Brand */
:global(.adm-brand) {
	display: flex;
	align-items: center;
	gap: 11px;
	padding: 0 20px;
	height: var(--adm-header-h);
	border-bottom: 1px solid rgba(255,255,255,.07);
	flex-shrink: 0;
}
:global(.adm-brand-icon) {
	width: 34px;
	height: 34px;
	background: linear-gradient(135deg, #2563EB, #0D9488);
	border-radius: 8px;
	display: flex;
	align-items: center;
	justify-content: center;
	color: white;
	font-size: 13px;
	font-weight: 800;
	flex-shrink: 0;
}
:global(.adm-brand-text) {
	font-size: .85rem;
	font-weight: 700;
	color: #F8FAFC;
	line-height: 1.3;
}
:global(.adm-brand-text small) {
	display: block;
	font-size: .68rem;
	font-weight: 400;
	color: #64748B;
}

/* Nav */
:global(.adm-nav-section) {
	padding: 16px 12px 4px;
}
:global(.adm-nav-label) {
	font-size: .62rem;
	font-weight: 700;
	letter-spacing: .09em;
	text-transform: uppercase;
	color: #475569;
	padding: 0 8px;
	margin-bottom: 4px;
}
:global(.adm-nav-item) {
	display: flex;
	align-items: center;
	gap: 10px;
	width: 100%;
	padding: 9px 10px;
	border-radius: 8px;
	cursor: pointer;
	font-size: .84rem;
	font-weight: 500;
	color: #94A3B8;
	transition: background .15s, color .15s;
	margin-bottom: 1px;
	text-decoration: none;
	border: none;
	background: transparent;
	text-align: left;
	font-family: inherit;
}
:global(.adm-nav-item:hover) {
	background: rgba(255,255,255,.06);
	color: #E2E8F0;
}
:global(.adm-nav-item--active) {
	background: rgba(37,99,235,.22) !important;
	color: #93C5FD !important;
	font-weight: 600;
}
:global(.adm-nav-icon) {
	width: 17px;
	height: 17px;
	flex-shrink: 0;
}

/* Sidebar footer */
:global(.adm-sidebar-footer) {
	margin-top: auto;
	border-top: 1px solid rgba(255,255,255,.07);
	padding: 14px 16px;
	display: flex;
	align-items: center;
	gap: 10px;
	flex-shrink: 0;
}
:global(.adm-sf-info) {
	overflow: hidden;
}
:global(.adm-sf-info b) {
	display: block;
	font-size: .8rem;
	color: #F1F5F9;
	white-space: nowrap;
	overflow: hidden;
	text-overflow: ellipsis;
}
:global(.adm-sf-info small) {
	font-size: .7rem;
	color: #64748B;
	text-transform: capitalize;
}
:global(.adm-sf-logout) {
	color: #475569;
	cursor: pointer;
	background: transparent;
	border: none;
	display: flex;
	align-items: center;
	padding: 4px;
	border-radius: 6px;
	transition: color .15s, background .15s;
}
:global(.adm-sf-logout:hover) {
	color: #94A3B8;
	background: rgba(255,255,255,.06);
}

/* ── MAIN ─────────────────────────────────────────── */
:global(.adm-main) {
	margin-left: 0;
	flex: 1;
	display: flex;
	flex-direction: column;
	height: 100vh;
	overflow: hidden;
}
@media (min-width: 1024px) {
	:global(.adm-main) {
		margin-left: 0;
	}
}

/* ── TOPBAR ───────────────────────────────────────── */
:global(.adm-topbar) {
	height: var(--adm-header-h);
	background: var(--adm-surface);
	border-bottom: 1px solid var(--adm-border);
	display: flex;
	align-items: center;
	justify-content: space-between;
	padding: 0 24px;
	flex-shrink: 0;
	gap: 12px;
}
:global(.adm-topbar-left) {
	display: flex;
	align-items: center;
	gap: 14px;
}
:global(.adm-hamburger) {
	display: flex;
	align-items: center;
	justify-content: center;
	width: 34px;
	height: 34px;
	border-radius: 8px;
	border: 1px solid var(--adm-border);
	background: transparent;
	cursor: pointer;
	color: var(--adm-muted);
	transition: background .15s;
}
:global(.adm-hamburger:hover) {
	background: var(--adm-bg);
}
@media (min-width: 1024px) {
	:global(.adm-hamburger) {
		display: none;
	}
}
:global(.adm-page-title) {
	font-size: 1rem;
	font-weight: 700;
	color: var(--adm-text);
}
:global(.adm-page-sub) {
	font-size: .75rem;
	color: var(--adm-muted);
	margin-top: 1px;
}
:global(.adm-live-badge) {
	display: flex;
	align-items: center;
	gap: 5px;
	padding: 3px 9px;
	border-radius: 99px;
	background: #F0FDF4;
	border: 1px solid #BBF7D0;
}
:global(.adm-live-dot) {
	width: 7px;
	height: 7px;
	border-radius: 50%;
	background: var(--adm-success);
	flex-shrink: 0;
}
:global(.adm-live-dot--ping) {
	animation: adm-ping .8s ease-out;
	box-shadow: 0 0 0 4px rgba(16,185,129,.3);
}
@keyframes adm-ping {
	from { box-shadow: 0 0 0 0 rgba(16,185,129,.5); }
	to   { box-shadow: 0 0 0 8px rgba(16,185,129,0); }
}
:global(.adm-live-label) {
	font-size: .65rem;
	font-weight: 700;
	color: #065F46;
}
:global(.adm-topbar-right) {
	display: flex;
	align-items: center;
	gap: 8px;
}
:global(.adm-topbar-btn) {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	padding: 7px 14px;
	font-size: .8rem;
	font-weight: 600;
	border-radius: 8px;
	cursor: pointer;
	border: 1px solid var(--adm-border);
	background: var(--adm-surface);
	color: var(--adm-text);
	transition: all .15s;
	text-decoration: none;
	white-space: nowrap;
	font-family: inherit;
}
:global(.adm-topbar-btn:hover) {
	background: var(--adm-bg);
}
:global(.adm-topbar-btn--active) {
	background: var(--adm-accent) !important;
	border-color: var(--adm-accent) !important;
	color: white !important;
}
:global(.adm-topbar-btn--secondary) {
	background: var(--adm-bg);
}
:global(.adm-topbar-btn--sheet) {
	background: #059669;
	border-color: #059669;
	color: white;
}
:global(.adm-topbar-btn--sheet:hover) {
	background: #047857;
}
:global(.adm-topbar-btn--qb) {
	background: #059669;
	border-color: #059669;
	color: white;
}
:global(.adm-topbar-btn--qb:disabled) {
	opacity: .6;
}
:global(.adm-topbar-btn--qb-connect) {
	background: #2CA01C;
	border-color: #2CA01C;
	color: white;
}
:global(.adm-spin) {
	animation: spin 1s linear infinite;
}
@keyframes spin {
	to { transform: rotate(360deg); }
}

/* ── MAP PANEL ────────────────────────────────────── */
:global(.adm-map-panel) {
	flex-shrink: 0;
	border-bottom: 1px solid var(--adm-border);
	position: relative;
	height: 260px;
}
:global(.adm-map-inner) {
	position: absolute;
	inset: 0;
	z-index: 0;
}
:global(.adm-map-legend) {
	position: absolute;
	top: 10px;
	right: 10px;
	z-index: 10;
	background: rgba(255,255,255,.95);
	border: 1px solid var(--adm-border);
	border-radius: 10px;
	padding: 8px 12px;
	display: flex;
	flex-direction: column;
	gap: 5px;
	font-size: .72rem;
	font-weight: 600;
	color: var(--adm-muted);
}
:global(.adm-map-legend-item) {
	display: flex;
	align-items: center;
	gap: 7px;
}
:global(.adm-map-dot) {
	width: 10px;
	height: 10px;
	border-radius: 50%;
	flex-shrink: 0;
}
:global(.adm-map-dot--active) { background: var(--adm-accent); }
:global(.adm-map-dot--done) { background: var(--adm-light); }

/* ── TOAST ────────────────────────────────────────── */
:global(.adm-toast-wrap) {
	flex-shrink: 0;
	padding: 12px 24px 0;
}
:global(.adm-toast) {
	display: flex;
	align-items: center;
	gap: 10px;
	padding: 10px 16px;
	border-radius: 8px;
	font-size: .83rem;
	font-weight: 600;
	border: 1px solid transparent;
}
:global(.adm-toast--success) {
	background: #D1FAE5;
	border-color: #A7F3D0;
	color: #065F46;
}
:global(.adm-toast--warning) {
	background: #FEF3C7;
	border-color: #FDE68A;
	color: #92400E;
}
:global(.adm-toast--danger) {
	background: #FEE2E2;
	border-color: #FECACA;
	color: #B91C1C;
}
:global(.adm-toast-close) {
	margin-left: auto;
	background: transparent;
	border: none;
	cursor: pointer;
	color: inherit;
	opacity: .6;
	font-size: .9rem;
}
:global(.adm-toast-close:hover) { opacity: 1; }

/* ── CONTENT ──────────────────────────────────────── */
:global(.adm-content) {
	flex: 1;
	overflow-y: auto;
	padding: 24px;
	padding-bottom: 40px;
}
@media (min-width: 1024px) {
	:global(.adm-content) {
		padding: 28px 32px;
	}
}

/* ── SCROLLBAR ────────────────────────────────────── */
:global(.adm-content::-webkit-scrollbar) { width: 5px; }
:global(.adm-content::-webkit-scrollbar-track) { background: transparent; }
:global(.adm-content::-webkit-scrollbar-thumb) { background: #CBD5E1; border-radius: 99px; }
</style>
