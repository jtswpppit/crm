<script lang="ts">
	import type { PageData } from './$types';
	let { data }: { data: PageData } = $props();

	const PAGE_SIZE = 10;
	let page = $state(1);
	let expandedEntry = $state<string | null>(null);

	let visible = $derived(data.history.slice(0, page * PAGE_SIZE));
	let hasMore = $derived(data.history.length > page * PAGE_SIZE);

	function formatDate(d: Date | string | null) {
		if (!d) return '—';
		return new Date(d).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
	}

	function formatTime(d: Date | string | null) {
		if (!d) return '—';
		return new Date(d).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
	}

	function formatDuration(mins: number | null) {
		if (!mins) return null;
		const h = Math.floor(mins / 60);
		const m = Math.round(mins % 60);
		if (h > 0) return `${h}h ${m}m`;
		return `${m}m`;
	}
</script>

<svelte:head>
	<title>JT SWPPP | History</title>
</svelte:head>

<div class="text-slate-900 min-h-screen bg-[#fcfcfd] pb-24" style="font-family: 'Plus Jakarta Sans', sans-serif;">

	<!-- Header -->
	<header class="px-6 pt-8 pb-4 bg-white sticky top-0 z-10 shadow-sm border-b border-slate-100">
		<div class="flex justify-between items-center">
			<div>
				<h1 class="text-2xl font-extrabold tracking-tight text-slate-900">History</h1>
				<p class="text-[11px] font-bold text-indigo-500 uppercase tracking-widest mt-0.5">Hi, {data.user.name}</p>
			</div>
			<form method="POST" action="/logout">
				<button type="submit" aria-label="Log out" class="h-10 w-10 rounded-full bg-slate-100 flex items-center justify-center text-slate-500 hover:bg-slate-200 transition-colors">
					<svg xmlns="http://www.w3.org/2000/svg" class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
						<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path><polyline points="16 17 21 12 16 7"></polyline><line x1="21" y1="12" x2="9" y2="12"></line>
					</svg>
				</button>
			</form>
		</div>
	</header>

	<section class="px-4 py-5 space-y-2.5">

		{#if data.history.length === 0}
			<div class="text-center py-20">
				<div class="h-14 w-14 rounded-2xl bg-slate-100 flex items-center justify-center mx-auto mb-4">
					<svg xmlns="http://www.w3.org/2000/svg" class="w-7 h-7 text-slate-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>
				</div>
				<p class="text-slate-400 font-semibold text-sm">No check-ins yet</p>
				<p class="text-slate-300 text-xs mt-1">Your shift history will appear here</p>
			</div>
		{:else}
			{#each visible as entry}
				<div class="bg-white border border-slate-100 rounded-[1.5rem] overflow-hidden shadow-sm">
					<!-- Tap row to expand -->
					<button
						type="button"
						onclick={() => { expandedEntry = expandedEntry === entry.checkinId ? null : entry.checkinId; }}
						class="w-full px-5 py-4 flex items-center justify-between gap-3 active:bg-slate-50 transition-colors text-left"
					>
						<div class="flex-1 min-w-0">
							<div class="flex items-center gap-2 mb-0.5">
								<p class="text-[10px] font-bold text-indigo-500 uppercase tracking-widest">{entry.clientName ?? 'FieldOps'}</p>
								{#if entry.checkoutTime}
									<span class="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-emerald-50 text-emerald-600">Complete</span>
								{:else}
									<span class="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-amber-50 text-amber-600">In Progress</span>
								{/if}
							</div>
							<h2 class="text-sm font-extrabold text-slate-900 leading-tight truncate">{entry.projectName ?? 'General'}</h2>
							<p class="text-xs font-semibold text-slate-400 mt-1 flex items-center gap-2">
								<span>{formatDate(entry.checkinTime)}</span>
								<span>·</span>
								<span>{formatTime(entry.checkinTime)}{entry.checkoutTime ? ` → ${formatTime(entry.checkoutTime)}` : ''}</span>
								{#if entry.durationMins}
									<span class="text-indigo-500 font-bold">{formatDuration(entry.durationMins)}</span>
								{/if}
							</p>
						</div>
						<svg
							xmlns="http://www.w3.org/2000/svg"
							class="w-4 h-4 text-slate-300 shrink-0 transition-transform duration-200 {expandedEntry === entry.checkinId ? 'rotate-180' : ''}"
							viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"
						>
							<polyline points="6 9 12 15 18 9"></polyline>
						</svg>
					</button>

					<!-- Expanded detail -->
					{#if expandedEntry === entry.checkinId}
						<div class="border-t border-slate-100 px-5 py-4 bg-slate-50/60 space-y-3">

							<!-- Times -->
							<div class="flex gap-4">
								<div class="flex-1">
									<p class="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">Check In</p>
									<p class="text-sm font-bold text-slate-800">{formatTime(entry.checkinTime)}</p>
									<p class="text-[11px] text-slate-400 font-semibold">{formatDate(entry.checkinTime)}</p>
								</div>
								{#if entry.checkoutTime}
									<div class="flex-1">
										<p class="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">Check Out</p>
										<p class="text-sm font-bold text-slate-800">{formatTime(entry.checkoutTime)}</p>
										<p class="text-[11px] text-slate-400 font-semibold">{formatDate(entry.checkoutTime)}</p>
									</div>
								{/if}
								{#if entry.durationMins}
									<div class="flex-1">
										<p class="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">Duration</p>
										<p class="text-sm font-bold text-indigo-600">{formatDuration(entry.durationMins)}</p>
										<p class="text-[11px] text-slate-400 font-semibold">on site</p>
									</div>
								{/if}
							</div>

							<!-- Tasks -->
							{#if entry.tasks.length > 0}
								<div class="bg-white rounded-xl border border-slate-100 overflow-hidden">
									<p class="text-[10px] font-bold text-slate-400 uppercase tracking-wider px-4 pt-3 pb-2">Service Tasks</p>
									<div class="divide-y divide-slate-50">
										{#each entry.tasks as t}
											<div class="px-4 py-2.5">
												<div class="flex items-center justify-between">
													<div class="flex items-center gap-2">
														<span class="w-4 h-4 rounded-full bg-emerald-100 flex items-center justify-center shrink-0">
															<svg xmlns="http://www.w3.org/2000/svg" class="w-2.5 h-2.5 text-emerald-600" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>
														</span>
														<span class="text-xs font-semibold text-slate-700">{t.name}</span>
													</div>
													{#if t.requiresQuantity && t.quantity != null}
														<span class="text-xs font-bold text-indigo-500">{t.quantity} {t.unitLabel ?? ''}</span>
													{/if}
												</div>
												{#if t.completedAt || t.locationName}
													<div class="ml-6 mt-1 flex flex-wrap gap-x-3 gap-y-0.5">
														{#if t.completedAt}
															<span class="text-[11px] text-slate-400 font-semibold flex items-center gap-1">
																<svg xmlns="http://www.w3.org/2000/svg" class="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>
																{formatTime(t.completedAt)}
															</span>
														{/if}
														{#if t.locationName}
															<span class="text-[11px] text-slate-400 font-semibold flex items-center gap-1 truncate">
																<svg xmlns="http://www.w3.org/2000/svg" class="w-3 h-3 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"></path><circle cx="12" cy="10" r="3"></circle></svg>
																{t.locationName}
															</span>
														{/if}
													</div>
												{/if}
												{#if t.notes}
													<p class="ml-6 mt-1 text-[11px] text-slate-500 italic">{t.notes}</p>
												{/if}
											</div>
										{/each}
									</div>
								</div>
							{/if}

							<!-- Notes -->
							{#if entry.notes}
								<div class="bg-white rounded-xl px-4 py-3 border border-slate-100">
									<p class="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">Notes</p>
									<p class="text-xs font-medium text-slate-600 leading-relaxed">{entry.notes}</p>
								</div>
							{:else}
								<p class="text-xs text-slate-300 font-semibold italic">No notes recorded</p>
							{/if}

							{#if !entry.checkoutTime}
								<p class="text-xs font-semibold text-amber-500 flex items-center gap-1.5">
									<svg xmlns="http://www.w3.org/2000/svg" class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>
									No checkout recorded
								</p>
							{/if}
						</div>
					{/if}
				</div>
			{/each}

			{#if hasMore}
				<button
					onclick={() => page++}
					class="w-full mt-2 py-3.5 rounded-2xl bg-white border border-slate-200 text-sm font-bold text-slate-500 hover:bg-slate-50 active:scale-[0.98] transition-all"
				>
					Load more ({data.history.length - page * PAGE_SIZE} remaining)
				</button>
			{/if}
		{/if}

	</section>

</div>

<!-- Bottom Nav -->
<nav class="fixed bottom-0 left-0 right-0 bg-white/90 backdrop-blur-xl border-t border-slate-100 flex z-30">
	<a href="/app/job/quick" class="flex-1 flex flex-col items-center justify-center gap-1 py-3 text-slate-400 hover:text-slate-600 transition-colors">
		<svg xmlns="http://www.w3.org/2000/svg" class="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"></path><circle cx="12" cy="10" r="3"></circle></svg>
		<span class="text-[10px] font-bold uppercase tracking-wider">Check In</span>
	</a>
	<a href="/app/history" class="flex-1 flex flex-col items-center justify-center gap-1 py-3 text-indigo-600 transition-colors">
		<svg xmlns="http://www.w3.org/2000/svg" class="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>
		<span class="text-[10px] font-bold uppercase tracking-wider">History</span>
	</a>
	<a href="/app/summary" class="flex-1 flex flex-col items-center justify-center gap-1 py-3 text-slate-400 hover:text-slate-600 transition-colors">
		<svg xmlns="http://www.w3.org/2000/svg" class="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"></path><rect x="9" y="3" width="6" height="4" rx="1" ry="1"></rect><line x1="9" y1="12" x2="15" y2="12"></line><line x1="9" y1="16" x2="13" y2="16"></line></svg>
		<span class="text-[10px] font-bold uppercase tracking-wider">Summary</span>
	</a>
</nav>
