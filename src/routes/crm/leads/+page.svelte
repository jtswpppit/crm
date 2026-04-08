<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/stores';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	// ── Tab state ─────────────────────────────────────────────────────────────
	const TABS = ['leads', 'controls', 'runs', 'settings'] as const;
	type Tab = typeof TABS[number];
	let activeTab = $state<Tab>((TABS.includes(data.tab as Tab) ? data.tab : 'leads') as Tab);

	function setTab(t: Tab) {
		activeTab = t;
		goto(`?tab=${t}`, { replaceState: true, keepFocus: true, noScroll: true });
	}

	// ── Leads tab state ───────────────────────────────────────────────────────
	let leads = $state(data.leads);
	let total = $state(data.total);
	let currentPage = $state(data.page);
	let search = $state(data.search);
	let stageFilter = $state(data.stage);
	let cityFilter = $state(data.city);
	let typeFilter = $state(data.type);
	let leadsLoading = $state(false);

	const totalPages = $derived(Math.ceil(total / data.pageSize));

	async function fetchLeads(p = currentPage) {
		leadsLoading = true;
		const params = new URLSearchParams({ tab: 'leads', page: String(p) });
		if (search) params.set('search', search);
		if (stageFilter) params.set('stage', stageFilter);
		if (cityFilter) params.set('city', cityFilter);
		if (typeFilter) params.set('type', typeFilter);
		const res = await fetch(`/crm/leads?${params}`, { headers: { 'accept': 'application/json' } });
		// SvelteKit returns HTML for page routes — use load function instead via invalidate
		goto(`?${params}`, { replaceState: true, keepFocus: true, noScroll: true });
		leadsLoading = false;
	}

	// Sync server data back to state when page data changes (after navigation)
	$effect(() => {
		leads = data.leads;
		total = data.total;
		currentPage = data.page;
	});

	function applyFilters() {
		const params = new URLSearchParams({ tab: 'leads', page: '1' });
		if (search) params.set('search', search);
		if (stageFilter) params.set('stage', stageFilter);
		if (cityFilter) params.set('city', cityFilter);
		if (typeFilter) params.set('type', typeFilter);
		goto(`?${params}`, { keepFocus: true, noScroll: true });
	}

	function goPage(p: number) {
		if (p < 1 || p > totalPages) return;
		const params = new URLSearchParams($page.url.searchParams);
		params.set('page', String(p));
		goto(`?${params}`, { keepFocus: true, noScroll: true });
	}

	function fmtDate(d: Date | string | null) {
		if (!d) return '—';
		return new Date(d).toLocaleDateString([], { month: 'short', day: 'numeric', year: '2-digit' });
	}

	const STAGE_COLORS: Record<string, string> = {
		scraped:   'bg-slate-100 text-slate-500',
		new:       'bg-blue-50 text-blue-600',
		contacted: 'bg-yellow-50 text-yellow-600',
		qualified: 'bg-indigo-50 text-indigo-600',
		proposal:  'bg-purple-50 text-purple-600',
		won:       'bg-emerald-50 text-emerald-700',
		lost:      'bg-rose-50 text-rose-500',
	};

	// ── Controls tab state ────────────────────────────────────────────────────
	const US_STATES = ['AL','AK','AZ','AR','CA','CO','CT','DE','FL','GA','HI','ID','IL','IN','IA','KS','KY','LA','ME','MD','MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY','NC','ND','OH','OK','OR','PA','RI','SC','SD','TN','TX','UT','VT','VA','WA','WV','WI','WY'];
	const STATE_NAMES: Record<string, string> = {AL:'Alabama',AK:'Alaska',AZ:'Arizona',AR:'Arkansas',CA:'California',CO:'Colorado',CT:'Connecticut',DE:'Delaware',FL:'Florida',GA:'Georgia',HI:'Hawaii',ID:'Idaho',IL:'Illinois',IN:'Indiana',IA:'Iowa',KS:'Kansas',KY:'Kentucky',LA:'Louisiana',ME:'Maine',MD:'Maryland',MA:'Massachusetts',MI:'Michigan',MN:'Minnesota',MS:'Mississippi',MO:'Missouri',MT:'Montana',NE:'Nebraska',NV:'Nevada',NH:'New Hampshire',NJ:'New Jersey',NM:'New Mexico',NY:'New York',NC:'North Carolina',ND:'North Dakota',OH:'Ohio',OK:'Oklahoma',OR:'Oregon',PA:'Pennsylvania',RI:'Rhode Island',SC:'South Carolina',SD:'South Dakota',TN:'Tennessee',TX:'Texas',UT:'Utah',VT:'Vermont',VA:'Virginia',WA:'Washington',WV:'West Virginia',WI:'Wisconsin',WY:'Wyoming'};

	let selectedStates = $state<string[]>(['UT']);
	let stateSearch = $state('');
	let stateDropdownOpen = $state(false);
	let cityTags = $state<string[]>([]);
	let cityInput = $state('');
	let keywords = $state(['general contractor', 'home builder', 'residential builder']);
	let kwInput = $state('');
	let sourceSerp = $state(true);
	let sourceGoogle = $state(false);
	let sourceYelp = $state(false);
	let maxLeads = $state(50);
	let alertEmail = $state('');
	let scheduleEnabled = $state(false);
	let scheduleLoading = $state(false);

	const filteredStateList = $derived(
		US_STATES.filter(s =>
			!stateSearch || s.includes(stateSearch.toUpperCase()) || STATE_NAMES[s].toLowerCase().includes(stateSearch.toLowerCase())
		)
	);

	function toggleState(s: string) {
		if (selectedStates.includes(s)) selectedStates = selectedStates.filter(x => x !== s);
		else selectedStates = [...selectedStates, s];
	}

	function addCity() {
		const v = cityInput.trim();
		if (v && !cityTags.includes(v)) cityTags = [...cityTags, v];
		cityInput = '';
	}

	function addKeyword() {
		const v = kwInput.trim().toLowerCase();
		if (v && !keywords.includes(v)) keywords = [...keywords, v];
		kwInput = '';
	}

	// ── Run state ─────────────────────────────────────────────────────────────
	let running = $state(false);
	let runId = $state<number | null>(null);
	let logs = $state<string[]>([]);
	let progress = $state(0);
	let leadsFound = $state(0);
	let logOpen = $state(false);
	let runDone = $state(false);
	let syncResult = $state<{ imported: number } | null>(null);
	let eventSource: EventSource | null = null;

	async function startRun() {
		if (running) return;
		const sources = [];
		if (sourceSerp) sources.push('serp');
		if (sourceGoogle) sources.push('google');
		if (sourceYelp) sources.push('yelp');
		if (!sources.length) { alert('Select at least one source.'); return; }
		if (!selectedStates.length) { alert('Select at least one state.'); return; }

		running = true;
		logs = [];
		progress = 0;
		leadsFound = 0;
		runDone = false;
		syncResult = null;
		logOpen = true;

		try {
			const res = await fetch('/api/scraper/run', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					states: selectedStates,
					keywords,
					cities: cityTags,
					sources,
					max_leads: maxLeads,
					alert_email: alertEmail || null
				})
			});
			if (!res.ok) { logs = ['Error: Could not start run — is the scraper running?']; running = false; return; }
			const body = await res.json();
			runId = body.run_id;
			connectSSE(body.run_id);
		} catch {
			logs = ['Error: Could not connect to scraper service.'];
			running = false;
		}
	}

	function connectSSE(id: number) {
		eventSource?.close();
		eventSource = new EventSource(`/api/scraper/run/${id}/stream`);
		eventSource.onmessage = async (e) => {
			const msg = JSON.parse(e.data);
			if (msg.type === 'log') {
				logs = [...logs, msg.text];
			} else if (msg.type === 'progress') {
				progress = msg.pct ?? 0;
				leadsFound = msg.leads ?? 0;
			} else if (msg.type === 'done') {
				leadsFound = msg.total_new ?? leadsFound;
				progress = 100;
				runDone = true;
				running = false;
				eventSource?.close();
				// Auto-sync new leads into Postgres
				const sr = await fetch('/api/scraper/sync', { method: 'POST' });
				if (sr.ok) syncResult = await sr.json();
			}
		};
		eventSource.onerror = () => {
			if (!runDone) logs = [...logs, 'Connection lost.'];
			running = false;
			eventSource?.close();
		};
	}

	async function cancelRun() {
		if (!runId) return;
		await fetch(`/api/scraper/run/${runId}/cancel`, { method: 'POST' });
		running = false;
		eventSource?.close();
	}

	async function toggleSchedule() {
		scheduleLoading = true;
		const res = await fetch('/api/scraper/schedule', { method: 'POST' });
		if (res.ok) {
			const body = await res.json();
			scheduleEnabled = body.cron_enabled ?? !scheduleEnabled;
		}
		scheduleLoading = false;
	}

	// ── Stats ─────────────────────────────────────────────────────────────────
	let stats = $state<{ total_leads: number; last_run_new: number; last_run_at: string | null; runs_count: number; next_run: string | null } | null>(null);
	let statsError = $state(false);

	async function loadStats() {
		try {
			const res = await fetch('/api/scraper/stats');
			if (res.ok) {
				stats = await res.json();
			} else {
				statsError = true;
			}
		} catch {
			statsError = true;
		}
	}

	// ── Settings tab ──────────────────────────────────────────────────────────
	let settingsSaving = $state(false);
	let settingsSaved = $state(false);
	let serpKey = $state('');
	let googleKey = $state('');
	let yelpKey = $state('');
	let notifyEmail = $state('admin@jtswppp.com');
	let notifyEnabled = $state(true);
	let filterEnabled = $state(true);
	let filterTerms = $state('plumbing,electrical,hvac,pest control,landscaping,painting,roofing,flooring,cleaning,janitorial');

	async function saveSettings() {
		settingsSaving = true;
		settingsSaved = false;
		const res = await fetch('/api/scraper/settings', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				serp_key: serpKey,
				google_key: googleKey,
				yelp_key: yelpKey,
				notify_email: notifyEmail,
				notify_email_enabled: notifyEnabled ? 'true' : 'false',
				business_filter_enabled: filterEnabled ? 'true' : 'false',
				business_filter_terms: filterTerms,
			})
		});
		settingsSaving = false;
		if (res.ok) { settingsSaved = true; setTimeout(() => settingsSaved = false, 3000); }
	}

	onMount(() => {
		if (activeTab === 'controls' || activeTab === 'runs') loadStats();
	});

	$effect(() => {
		if (activeTab === 'controls' || activeTab === 'runs') loadStats();
	});
</script>

<svelte:head><title>Leads — JTSWPPP CRM</title></svelte:head>

<div class="crm-root">

	<!-- Sidebar -->
	<aside class="crm-sidebar">
		<div class="crm-logo">
			<span class="crm-logo-mark">CRM</span>
			<span class="crm-logo-name">JTSWPPP</span>
		</div>

		<nav class="crm-nav">
			{#each TABS as t}
				<button
					onclick={() => setTab(t)}
					class="crm-nav-item {activeTab === t ? 'crm-nav-item--active' : ''}"
				>
					{#if t === 'leads'}
						<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
					{:else if t === 'controls'}
						<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="5 3 19 12 5 21 5 3"/></svg>
					{:else if t === 'runs'}
						<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>
					{:else if t === 'settings'}
						<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
					{/if}
					{t.charAt(0).toUpperCase() + t.slice(1)}
				</button>
			{/each}
		</nav>

		<div class="crm-sidebar-footer">
			<div class="crm-sf-info">
				<b>{data.user.name}</b>
				<small>{data.user.role}</small>
			</div>
			<form method="POST" action="/logout">
				<button type="submit" class="crm-sf-logout" title="Log out">
					<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
				</button>
			</form>
		</div>
	</aside>

	<!-- Main -->
	<main class="crm-main">

		<!-- ── LEADS TAB ──────────────────────────────────────────────────── -->
		{#if activeTab === 'leads'}
		<div class="crm-panel">
			<div class="crm-panel-header">
				<div>
					<h1 class="crm-panel-title">Leads</h1>
					<p class="crm-panel-sub">{total.toLocaleString()} total</p>
				</div>
			</div>

			<!-- Filters bar -->
			<div class="crm-filter-bar">
				<input
					type="search"
					bind:value={search}
					onkeydown={(e) => e.key === 'Enter' && applyFilters()}
					placeholder="Search company, email, phone…"
					class="crm-search"
				/>
				<select bind:value={stageFilter} onchange={applyFilters} class="crm-select">
					<option value="">All stages</option>
					<option value="scraped">Scraped</option>
					<option value="new">New</option>
					<option value="contacted">Contacted</option>
					<option value="qualified">Qualified</option>
					<option value="proposal">Proposal</option>
					<option value="won">Won</option>
					<option value="lost">Lost</option>
				</select>
				<select bind:value={typeFilter} onchange={applyFilters} class="crm-select">
					<option value="">All types</option>
					<option value="general contractor">General Contractor</option>
					<option value="home builder">Home Builder</option>
					<option value="residential builder">Residential Builder</option>
				</select>
				<select bind:value={cityFilter} onchange={applyFilters} class="crm-select">
					<option value="">All cities</option>
					{#each data.cities as c}<option value={c}>{c}</option>{/each}
				</select>
				<button onclick={applyFilters} class="crm-btn-primary">Search</button>
			</div>

			<!-- Table -->
			<div class="crm-table-wrap">
				<table class="crm-table">
					<thead>
						<tr>
							<th>Company</th>
							<th>Contact</th>
							<th>Location</th>
							<th>Source</th>
							<th>Stage</th>
							<th>Rating</th>
							<th>Scraped</th>
						</tr>
					</thead>
					<tbody>
						{#each leads as lead}
						<tr>
							<td>
								<div class="crm-co-name">{lead.companyName}</div>
								{#if lead.projectType}
									<div class="crm-co-type">{lead.projectType}</div>
								{/if}
							</td>
							<td>
								{#if lead.contactName}<div class="crm-cell-main">{lead.contactName}</div>{/if}
								{#if lead.email}<div class="crm-cell-sub">{lead.email}</div>{/if}
								{#if lead.phone}<div class="crm-cell-sub">{lead.phone}</div>{/if}
							</td>
							<td>
								<div class="crm-cell-main">{lead.city ?? '—'}</div>
								{#if lead.state}<div class="crm-cell-sub">{lead.state}</div>{/if}
							</td>
							<td><span class="crm-badge crm-badge--neutral">{lead.source ?? '—'}</span></td>
							<td>
								<span class="crm-badge {STAGE_COLORS[lead.stage ?? ''] ?? 'bg-slate-100 text-slate-400'}">
									{lead.stage ?? '—'}
								</span>
							</td>
							<td>
								{#if lead.rating}
									<span class="crm-rating">★ {lead.rating}</span>
									{#if lead.reviewCount}<span class="crm-rating-count">({lead.reviewCount})</span>{/if}
								{:else}—{/if}
							</td>
							<td>
								<div class="crm-cell-sub">{fmtDate(lead.scrapedAt)}</div>
								{#if lead.downloadedAt}
									<span class="crm-badge crm-badge--downloaded">DL</span>
								{/if}
							</td>
						</tr>
						{:else}
						<tr><td colspan="7" class="crm-empty">No leads found.</td></tr>
						{/each}
					</tbody>
				</table>
			</div>

			<!-- Pagination -->
			{#if totalPages > 1}
			<div class="crm-pagination">
				<button onclick={() => goPage(currentPage - 1)} disabled={currentPage <= 1} class="crm-page-btn">← Prev</button>
				<span class="crm-page-info">Page {currentPage} of {totalPages}</span>
				<button onclick={() => goPage(currentPage + 1)} disabled={currentPage >= totalPages} class="crm-page-btn">Next →</button>
			</div>
			{/if}
		</div>
		{/if}

		<!-- ── CONTROLS TAB ───────────────────────────────────────────────── -->
		{#if activeTab === 'controls'}
		<div class="crm-panel">
			<div class="crm-panel-header">
				<div>
					<h1 class="crm-panel-title">Scraper Controls</h1>
					<p class="crm-panel-sub">Configure and run a lead scrape</p>
				</div>
				<!-- Schedule toggle -->
				<button
					onclick={toggleSchedule}
					disabled={scheduleLoading}
					class="crm-schedule-btn {scheduleEnabled ? 'crm-schedule-btn--on' : ''}"
				>
					<span class="crm-schedule-dot"></span>
					{scheduleLoading ? '…' : scheduleEnabled ? 'Auto ON — Sundays 8AM' : 'Auto OFF'}
				</button>
			</div>

			<!-- Stats strip -->
			{#if stats && !statsError}
			<div class="crm-stats-strip">
				<div class="crm-stat"><span class="crm-stat-val">{stats.total_leads?.toLocaleString() ?? '—'}</span><span class="crm-stat-lbl">Total leads</span></div>
				<div class="crm-stat"><span class="crm-stat-val">+{stats.last_run_new ?? 0}</span><span class="crm-stat-lbl">Last run</span></div>
				<div class="crm-stat"><span class="crm-stat-val">{stats.runs_count ?? '—'}</span><span class="crm-stat-lbl">Total runs</span></div>
				<div class="crm-stat"><span class="crm-stat-val">{stats.next_run ? new Date(stats.next_run).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }) : 'Off'}</span><span class="crm-stat-lbl">Next auto-run</span></div>
			</div>
			{:else if statsError}
			<div class="crm-offline-banner">Scraper service offline — controls will work once it's running.</div>
			{/if}

			<div class="crm-controls-grid">
				<!-- States -->
				<div class="crm-field">
					<label class="crm-label">States</label>
					<div class="crm-state-picker">
						<div class="crm-state-tags">
							{#each selectedStates as s}
								<span class="crm-tag">{s} <button onclick={() => toggleState(s)}>×</button></span>
							{/each}
							<button onclick={() => stateDropdownOpen = !stateDropdownOpen} class="crm-tag-add">+ Add state</button>
						</div>
						{#if stateDropdownOpen}
						<div class="crm-state-dropdown">
							<input bind:value={stateSearch} placeholder="Search states…" class="crm-state-search" />
							<div class="crm-state-list">
								{#each filteredStateList as s}
									<label class="crm-state-opt">
										<input type="checkbox" checked={selectedStates.includes(s)} onchange={() => toggleState(s)} />
										<span>{s} — {STATE_NAMES[s]}</span>
									</label>
								{/each}
							</div>
							<button onclick={() => stateDropdownOpen = false} class="crm-state-done">Done</button>
						</div>
						{/if}
					</div>
				</div>

				<!-- Keywords -->
				<div class="crm-field">
					<label class="crm-label">Keywords</label>
					<div class="crm-tags-input">
						{#each keywords as kw}
							<span class="crm-tag">{kw} <button onclick={() => keywords = keywords.filter(k => k !== kw)}>×</button></span>
						{/each}
						<input
							bind:value={kwInput}
							onkeydown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addKeyword(); } }}
							placeholder="Add keyword…"
							class="crm-tag-inline-input"
						/>
					</div>
				</div>

				<!-- Cities (optional) -->
				<div class="crm-field">
					<label class="crm-label">Cities <span class="crm-label-opt">(optional)</span></label>
					<div class="crm-tags-input">
						{#each cityTags as c}
							<span class="crm-tag">{c} <button onclick={() => cityTags = cityTags.filter(x => x !== c)}>×</button></span>
						{/each}
						<input
							bind:value={cityInput}
							onkeydown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addCity(); } }}
							placeholder="Type city, press Enter…"
							class="crm-tag-inline-input"
						/>
					</div>
				</div>

				<!-- Sources -->
				<div class="crm-field">
					<label class="crm-label">Sources</label>
					<div class="crm-source-row">
						<button
							onclick={() => sourceSerp = !sourceSerp}
							class="crm-source-btn {sourceSerp ? 'crm-source-btn--on' : ''}"
						>SerpAPI (Google Maps)</button>
						<button
							onclick={() => sourceGoogle = !sourceGoogle}
							class="crm-source-btn {sourceGoogle ? 'crm-source-btn--on' : ''}"
						>Google Places</button>
						<button
							onclick={() => sourceYelp = !sourceYelp}
							class="crm-source-btn {sourceYelp ? 'crm-source-btn--on' : ''}"
						>Yelp</button>
					</div>
				</div>

				<!-- Max leads + alert email -->
				<div class="crm-field">
					<label class="crm-label">Max Leads: <b>{maxLeads}</b></label>
					<input type="range" min="10" max="500" step="10" bind:value={maxLeads} class="crm-slider" />
				</div>

				<div class="crm-field">
					<label class="crm-label">Alert Email <span class="crm-label-opt">(optional)</span></label>
					<input type="email" bind:value={alertEmail} placeholder="notify@example.com" class="crm-input" />
				</div>
			</div>

			<!-- Run button -->
			<div class="crm-run-row">
				{#if running}
					<button onclick={cancelRun} class="crm-btn-danger">Cancel Run</button>
					<div class="crm-run-progress">
						<div class="crm-progress-bar" style="width: {progress}%"></div>
					</div>
					<span class="crm-run-status">{leadsFound} leads found ({progress}%)</span>
				{:else}
					<button onclick={startRun} class="crm-btn-run">
						<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><polygon points="5 3 19 12 5 21 5 3"/></svg>
						Run Now
					</button>
					{#if runDone}
						<span class="crm-run-done">
							✓ Done — {leadsFound} new leads scraped
							{#if syncResult} · {syncResult.imported} imported to CRM{/if}
						</span>
					{/if}
				{/if}
				{#if logs.length}
					<button onclick={() => logOpen = !logOpen} class="crm-btn-ghost">
						{logOpen ? 'Hide' : 'Show'} logs
					</button>
				{/if}
			</div>

			<!-- Log panel -->
			{#if logOpen && logs.length}
			<div class="crm-log-panel">
				{#each logs as line}<div class="crm-log-line">{line}</div>{/each}
			</div>
			{/if}
		</div>
		{/if}

		<!-- ── RUNS TAB ───────────────────────────────────────────────────── -->
		{#if activeTab === 'runs'}
		<div class="crm-panel">
			<div class="crm-panel-header">
				<div>
					<h1 class="crm-panel-title">Run History</h1>
					<p class="crm-panel-sub">All scraper runs</p>
				</div>
			</div>

			{#if statsError}
				<div class="crm-offline-banner">Scraper service offline.</div>
			{:else if stats}
				<div class="crm-stats-strip">
					<div class="crm-stat"><span class="crm-stat-val">{stats.runs_count ?? '—'}</span><span class="crm-stat-lbl">Total runs</span></div>
					<div class="crm-stat"><span class="crm-stat-val">{stats.total_leads?.toLocaleString() ?? '—'}</span><span class="crm-stat-lbl">Total leads</span></div>
					<div class="crm-stat"><span class="crm-stat-val">+{stats.last_run_new ?? 0}</span><span class="crm-stat-lbl">Last run new</span></div>
					<div class="crm-stat"><span class="crm-stat-val">{stats.last_run_at ? fmtDate(stats.last_run_at) : '—'}</span><span class="crm-stat-lbl">Last run date</span></div>
				</div>
				<div class="crm-info-box">
					Full run history table requires a JSON runs endpoint on the scraper service (<code>/api/runs</code>).
					Switch to <button onclick={() => setTab('controls')} class="crm-link">Controls</button> to start a new run.
				</div>
			{:else}
				<div class="crm-loading">Loading…</div>
			{/if}
		</div>
		{/if}

		<!-- ── SETTINGS TAB ───────────────────────────────────────────────── -->
		{#if activeTab === 'settings'}
		<div class="crm-panel">
			<div class="crm-panel-header">
				<div>
					<h1 class="crm-panel-title">Scraper Settings</h1>
					<p class="crm-panel-sub">API keys and behavior config</p>
				</div>
			</div>

			<div class="crm-settings-grid">
				<!-- API Keys -->
				<section class="crm-settings-section">
					<h2 class="crm-settings-heading">API Keys</h2>
					<div class="crm-field">
						<label class="crm-label">SerpAPI Key</label>
						<input type="password" bind:value={serpKey} placeholder="sk-…" class="crm-input" />
					</div>
					<div class="crm-field">
						<label class="crm-label">Google Places Key <span class="crm-label-opt">(optional)</span></label>
						<input type="password" bind:value={googleKey} placeholder="AIza…" class="crm-input" />
					</div>
					<div class="crm-field">
						<label class="crm-label">Yelp API Key <span class="crm-label-opt">(optional)</span></label>
						<input type="password" bind:value={yelpKey} placeholder="Bearer …" class="crm-input" />
					</div>
				</section>

				<!-- Notifications -->
				<section class="crm-settings-section">
					<h2 class="crm-settings-heading">Notifications</h2>
					<div class="crm-field">
						<label class="crm-label">Email results after each run</label>
						<label class="crm-toggle">
							<input type="checkbox" bind:checked={notifyEnabled} />
							<span class="crm-toggle-track"></span>
						</label>
					</div>
					<div class="crm-field">
						<label class="crm-label">Recipient email</label>
						<input type="email" bind:value={notifyEmail} class="crm-input" />
					</div>
				</section>

				<!-- Business filter -->
				<section class="crm-settings-section">
					<h2 class="crm-settings-heading">Business Filter</h2>
					<div class="crm-field">
						<label class="crm-label">Enable filter</label>
						<label class="crm-toggle">
							<input type="checkbox" bind:checked={filterEnabled} />
							<span class="crm-toggle-track"></span>
						</label>
					</div>
					<div class="crm-field">
						<label class="crm-label">Excluded terms <span class="crm-label-opt">(comma-separated)</span></label>
						<textarea bind:value={filterTerms} rows="3" class="crm-textarea"></textarea>
					</div>
				</section>
			</div>

			<div class="crm-settings-footer">
				{#if settingsSaved}<span class="crm-saved-msg">✓ Saved</span>{/if}
				<button onclick={saveSettings} disabled={settingsSaving} class="crm-btn-primary">
					{settingsSaving ? 'Saving…' : 'Save Settings'}
				</button>
			</div>
		</div>
		{/if}

	</main>
</div>

<style>
:global(.crm-root) {
	--crm-accent: #2563EB;
	--crm-bg: #F1F5F9;
	--crm-surface: #FFFFFF;
	--crm-border: #E2E8F0;
	--crm-text: #0F172A;
	--crm-muted: #64748B;
	--crm-sidebar-w: 220px;
	font-family: 'Plus Jakarta Sans', sans-serif;
	display: flex;
	height: 100vh;
	overflow: hidden;
	background: var(--crm-bg);
}

/* ── Sidebar ── */
:global(.crm-sidebar) {
	width: var(--crm-sidebar-w);
	background: var(--crm-text);
	color: #fff;
	display: flex;
	flex-direction: column;
	flex-shrink: 0;
	padding: 1.25rem 0;
}
:global(.crm-logo) { display: flex; align-items: center; gap: 0.5rem; padding: 0 1.25rem 1.5rem; }
:global(.crm-logo-mark) { background: var(--crm-accent); color: #fff; font-size: 10px; font-weight: 900; padding: 3px 6px; border-radius: 6px; letter-spacing: 0.05em; }
:global(.crm-logo-name) { font-size: 13px; font-weight: 700; color: #CBD5E1; }
:global(.crm-nav) { flex: 1; display: flex; flex-direction: column; gap: 2px; padding: 0 0.75rem; }
:global(.crm-nav-item) { display: flex; align-items: center; gap: 10px; padding: 0.625rem 0.75rem; border-radius: 10px; font-size: 13px; font-weight: 600; color: #94A3B8; background: transparent; border: none; cursor: pointer; transition: background 0.15s, color 0.15s; text-align: left; width: 100%; }
:global(.crm-nav-item:hover) { background: rgba(255,255,255,0.06); color: #E2E8F0; }
:global(.crm-nav-item--active) { background: rgba(37,99,235,0.2); color: #fff !important; }
:global(.crm-sidebar-footer) { display: flex; align-items: center; padding: 1rem 1.25rem 0; border-top: 1px solid rgba(255,255,255,0.08); margin-top: auto; }
:global(.crm-sf-info) { display: flex; flex-direction: column; font-size: 12px; color: #94A3B8; }
:global(.crm-sf-info b) { color: #E2E8F0; font-weight: 700; font-size: 13px; }
:global(.crm-sf-logout) { margin-left: auto; background: none; border: none; color: #64748B; cursor: pointer; padding: 6px; border-radius: 8px; display: flex; }
:global(.crm-sf-logout:hover) { color: #E2E8F0; background: rgba(255,255,255,0.06); }

/* ── Main ── */
:global(.crm-main) { flex: 1; overflow-y: auto; }
:global(.crm-panel) { max-width: 1100px; margin: 0 auto; padding: 2rem 1.5rem; }
:global(.crm-panel-header) { display: flex; align-items: flex-start; justify-content: space-between; margin-bottom: 1.5rem; gap: 1rem; }
:global(.crm-panel-title) { font-size: 1.375rem; font-weight: 800; color: var(--crm-text); }
:global(.crm-panel-sub) { font-size: 13px; color: var(--crm-muted); margin-top: 2px; }

/* ── Filter bar ── */
:global(.crm-filter-bar) { display: flex; gap: 0.625rem; flex-wrap: wrap; margin-bottom: 1.25rem; }
:global(.crm-search) { flex: 1; min-width: 200px; padding: 0.5rem 0.875rem; border: 1.5px solid var(--crm-border); border-radius: 10px; font-size: 13px; background: var(--crm-surface); outline: none; }
:global(.crm-search:focus) { border-color: var(--crm-accent); }
:global(.crm-select) { padding: 0.5rem 0.875rem; border: 1.5px solid var(--crm-border); border-radius: 10px; font-size: 13px; background: var(--crm-surface); outline: none; cursor: pointer; }

/* ── Table ── */
:global(.crm-table-wrap) { background: var(--crm-surface); border-radius: 14px; border: 1px solid var(--crm-border); overflow: hidden; }
:global(.crm-table) { width: 100%; border-collapse: collapse; font-size: 13px; }
:global(.crm-table th) { padding: 0.75rem 1rem; text-align: left; font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: var(--crm-muted); background: #F8FAFC; border-bottom: 1px solid var(--crm-border); }
:global(.crm-table td) { padding: 0.75rem 1rem; border-bottom: 1px solid #F1F5F9; vertical-align: top; }
:global(.crm-table tbody tr:last-child td) { border-bottom: none; }
:global(.crm-table tbody tr:hover td) { background: #F8FAFC; }
:global(.crm-co-name) { font-weight: 700; color: var(--crm-text); }
:global(.crm-co-type) { font-size: 11px; color: var(--crm-muted); margin-top: 1px; }
:global(.crm-cell-main) { font-weight: 600; color: var(--crm-text); }
:global(.crm-cell-sub) { font-size: 11px; color: var(--crm-muted); margin-top: 1px; }
:global(.crm-rating) { font-weight: 700; color: #D97706; font-size: 12px; }
:global(.crm-rating-count) { font-size: 11px; color: var(--crm-muted); }
:global(.crm-empty) { text-align: center; padding: 3rem; color: var(--crm-muted); font-size: 14px; }

/* ── Badges ── */
:global(.crm-badge) { display: inline-flex; padding: 2px 8px; border-radius: 6px; font-size: 10px; font-weight: 700; letter-spacing: 0.05em; text-transform: uppercase; white-space: nowrap; }
:global(.crm-badge--neutral) { background: #F1F5F9; color: #64748B; }
:global(.crm-badge--downloaded) { background: #ECFDF5; color: #059669; margin-left: 4px; }

/* ── Pagination ── */
:global(.crm-pagination) { display: flex; align-items: center; justify-content: center; gap: 1rem; margin-top: 1.25rem; }
:global(.crm-page-btn) { padding: 0.5rem 1rem; border-radius: 8px; border: 1.5px solid var(--crm-border); background: var(--crm-surface); font-size: 13px; font-weight: 600; cursor: pointer; }
:global(.crm-page-btn:disabled) { opacity: 0.4; cursor: default; }
:global(.crm-page-info) { font-size: 13px; color: var(--crm-muted); font-weight: 600; }

/* ── Buttons ── */
:global(.crm-btn-primary) { padding: 0.5rem 1.125rem; background: var(--crm-accent); color: #fff; border: none; border-radius: 10px; font-size: 13px; font-weight: 700; cursor: pointer; }
:global(.crm-btn-primary:hover) { background: #1D4ED8; }
:global(.crm-btn-primary:disabled) { opacity: 0.6; cursor: default; }
:global(.crm-btn-ghost) { padding: 0.5rem 1rem; background: transparent; color: var(--crm-muted); border: 1.5px solid var(--crm-border); border-radius: 10px; font-size: 13px; font-weight: 600; cursor: pointer; }
:global(.crm-btn-danger) { padding: 0.5rem 1.125rem; background: #EF4444; color: #fff; border: none; border-radius: 10px; font-size: 13px; font-weight: 700; cursor: pointer; }
:global(.crm-btn-run) { display: inline-flex; align-items: center; gap: 6px; padding: 0.625rem 1.5rem; background: #10B981; color: #fff; border: none; border-radius: 10px; font-size: 14px; font-weight: 700; cursor: pointer; box-shadow: 0 4px 12px rgba(16,185,129,0.3); }
:global(.crm-btn-run:hover) { background: #059669; }

/* ── Controls ── */
:global(.crm-stats-strip) { display: flex; gap: 1rem; margin-bottom: 1.5rem; flex-wrap: wrap; }
:global(.crm-stat) { background: var(--crm-surface); border: 1px solid var(--crm-border); border-radius: 12px; padding: 0.875rem 1.25rem; display: flex; flex-direction: column; gap: 2px; flex: 1; min-width: 120px; }
:global(.crm-stat-val) { font-size: 1.375rem; font-weight: 800; color: var(--crm-text); }
:global(.crm-stat-lbl) { font-size: 11px; font-weight: 600; color: var(--crm-muted); text-transform: uppercase; letter-spacing: 0.06em; }
:global(.crm-offline-banner) { background: #FEF3C7; border: 1px solid #FDE68A; color: #92400E; padding: 0.75rem 1rem; border-radius: 10px; font-size: 13px; font-weight: 600; margin-bottom: 1.25rem; }
:global(.crm-controls-grid) { display: grid; grid-template-columns: 1fr 1fr; gap: 1.25rem; margin-bottom: 1.5rem; }
@media (max-width: 700px) { :global(.crm-controls-grid) { grid-template-columns: 1fr; } }
:global(.crm-field) { display: flex; flex-direction: column; gap: 0.5rem; }
:global(.crm-label) { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.07em; color: var(--crm-muted); }
:global(.crm-label-opt) { font-weight: 500; text-transform: none; letter-spacing: 0; color: #94A3B8; }
:global(.crm-input) { padding: 0.5rem 0.875rem; border: 1.5px solid var(--crm-border); border-radius: 10px; font-size: 13px; background: var(--crm-surface); outline: none; }
:global(.crm-input:focus) { border-color: var(--crm-accent); }
:global(.crm-textarea) { padding: 0.5rem 0.875rem; border: 1.5px solid var(--crm-border); border-radius: 10px; font-size: 13px; background: var(--crm-surface); outline: none; resize: vertical; font-family: inherit; }
:global(.crm-slider) { width: 100%; accent-color: var(--crm-accent); }

/* ── Tags input ── */
:global(.crm-tags-input) { display: flex; flex-wrap: wrap; gap: 6px; padding: 0.5rem; border: 1.5px solid var(--crm-border); border-radius: 10px; background: var(--crm-surface); min-height: 44px; align-items: center; }
:global(.crm-tag) { display: inline-flex; align-items: center; gap: 4px; background: #EFF6FF; color: var(--crm-accent); border-radius: 6px; padding: 2px 8px; font-size: 12px; font-weight: 600; }
:global(.crm-tag button) { background: none; border: none; cursor: pointer; color: #93C5FD; font-size: 14px; line-height: 1; padding: 0; }
:global(.crm-tag-inline-input) { flex: 1; min-width: 120px; border: none; outline: none; font-size: 13px; background: transparent; }
:global(.crm-tag-add) { font-size: 12px; color: var(--crm-muted); border: 1.5px dashed var(--crm-border); border-radius: 6px; padding: 2px 8px; background: none; cursor: pointer; font-weight: 600; }
:global(.crm-tag-add:hover) { border-color: var(--crm-accent); color: var(--crm-accent); }

/* ── State dropdown ── */
:global(.crm-state-picker) { position: relative; }
:global(.crm-state-tags) { display: flex; flex-wrap: wrap; gap: 6px; padding: 0.5rem; border: 1.5px solid var(--crm-border); border-radius: 10px; background: var(--crm-surface); min-height: 44px; align-items: center; }
:global(.crm-state-dropdown) { position: absolute; z-index: 50; top: calc(100% + 4px); left: 0; right: 0; background: var(--crm-surface); border: 1.5px solid var(--crm-border); border-radius: 12px; box-shadow: 0 8px 24px rgba(0,0,0,0.1); padding: 0.75rem; }
:global(.crm-state-search) { width: 100%; padding: 0.375rem 0.625rem; border: 1.5px solid var(--crm-border); border-radius: 8px; font-size: 12px; margin-bottom: 0.5rem; outline: none; }
:global(.crm-state-list) { max-height: 200px; overflow-y: auto; display: flex; flex-direction: column; gap: 2px; margin-bottom: 0.5rem; }
:global(.crm-state-opt) { display: flex; align-items: center; gap: 8px; font-size: 12px; padding: 3px 4px; cursor: pointer; border-radius: 6px; }
:global(.crm-state-opt:hover) { background: #F8FAFC; }
:global(.crm-state-done) { width: 100%; padding: 0.375rem; border-radius: 8px; background: var(--crm-accent); color: #fff; border: none; font-size: 12px; font-weight: 700; cursor: pointer; }

/* ── Sources ── */
:global(.crm-source-row) { display: flex; gap: 8px; flex-wrap: wrap; }
:global(.crm-source-btn) { padding: 0.375rem 0.875rem; border: 1.5px solid var(--crm-border); border-radius: 8px; font-size: 12px; font-weight: 600; color: var(--crm-muted); background: var(--crm-surface); cursor: pointer; transition: all 0.15s; }
:global(.crm-source-btn--on) { border-color: var(--crm-accent); background: #EFF6FF; color: var(--crm-accent); }

/* ── Schedule button ── */
:global(.crm-schedule-btn) { display: inline-flex; align-items: center; gap: 8px; padding: 0.5rem 1rem; border: 1.5px solid var(--crm-border); border-radius: 10px; background: var(--crm-surface); font-size: 12px; font-weight: 700; color: var(--crm-muted); cursor: pointer; white-space: nowrap; }
:global(.crm-schedule-btn--on) { border-color: #10B981; color: #059669; background: #ECFDF5; }
:global(.crm-schedule-dot) { width: 8px; height: 8px; border-radius: 50%; background: currentColor; }

/* ── Run row / progress / logs ── */
:global(.crm-run-row) { display: flex; align-items: center; gap: 1rem; flex-wrap: wrap; margin-bottom: 1rem; }
:global(.crm-run-progress) { flex: 1; min-width: 120px; height: 6px; background: #E2E8F0; border-radius: 99px; overflow: hidden; }
:global(.crm-progress-bar) { height: 100%; background: #10B981; border-radius: 99px; transition: width 0.3s ease; }
:global(.crm-run-status) { font-size: 13px; color: var(--crm-muted); font-weight: 600; }
:global(.crm-run-done) { font-size: 13px; color: #059669; font-weight: 700; }
:global(.crm-log-panel) { background: #0F172A; border-radius: 12px; padding: 1rem; max-height: 280px; overflow-y: auto; display: flex; flex-direction: column; gap: 2px; }
:global(.crm-log-line) { font-family: 'Menlo', 'Monaco', monospace; font-size: 11px; color: #94A3B8; line-height: 1.6; }

/* ── Settings ── */
:global(.crm-settings-grid) { display: grid; grid-template-columns: 1fr 1fr; gap: 1.5rem; margin-bottom: 1.5rem; }
@media (max-width: 700px) { :global(.crm-settings-grid) { grid-template-columns: 1fr; } }
:global(.crm-settings-section) { background: var(--crm-surface); border: 1px solid var(--crm-border); border-radius: 14px; padding: 1.25rem; display: flex; flex-direction: column; gap: 1rem; }
:global(.crm-settings-heading) { font-size: 13px; font-weight: 800; color: var(--crm-text); margin-bottom: 0.25rem; }
:global(.crm-settings-footer) { display: flex; align-items: center; justify-content: flex-end; gap: 1rem; }
:global(.crm-saved-msg) { font-size: 13px; color: #059669; font-weight: 700; }

/* ── Toggle ── */
:global(.crm-toggle) { display: inline-flex; align-items: center; cursor: pointer; position: relative; }
:global(.crm-toggle input) { opacity: 0; width: 0; height: 0; position: absolute; }
:global(.crm-toggle-track) { width: 36px; height: 20px; background: #CBD5E1; border-radius: 99px; position: relative; transition: background 0.2s; }
:global(.crm-toggle-track::after) { content: ''; position: absolute; width: 14px; height: 14px; border-radius: 50%; background: #fff; top: 3px; left: 3px; transition: transform 0.2s; box-shadow: 0 1px 3px rgba(0,0,0,0.2); }
:global(.crm-toggle input:checked + .crm-toggle-track) { background: var(--crm-accent); }
:global(.crm-toggle input:checked + .crm-toggle-track::after) { transform: translateX(16px); }

/* ── Misc ── */
:global(.crm-info-box) { background: #F0F9FF; border: 1px solid #BAE6FD; border-radius: 10px; padding: 1rem 1.25rem; font-size: 13px; color: #0369A1; line-height: 1.6; }
:global(.crm-link) { background: none; border: none; color: var(--crm-accent); font-weight: 700; cursor: pointer; font-size: inherit; text-decoration: underline; padding: 0; }
:global(.crm-loading) { text-align: center; color: var(--crm-muted); padding: 3rem; font-size: 14px; }
</style>
