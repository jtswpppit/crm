<script lang="ts">
	import { onMount } from 'svelte';
	import type { PageData } from './$types';
	let { data }: { data: PageData } = $props();

	let weekOffset = $state(0);
	let quantities = $state<Record<string, number>>({});
	let submitting = $state(false);
	let submitted = $state(false);
	let loading = $state(false);
	let mounted = $state(false);

	let weekStart = $derived((() => {
		const d = new Date();
		const day = d.getDay(); // 0=Sun
		const diff = (day === 0 ? -6 : 1 - day) + weekOffset * 7;
		d.setDate(d.getDate() + diff);
		return d.toISOString().slice(0, 10);
	})());

	let weekLabel = $derived((() => {
		const mon = new Date(weekStart + 'T00:00:00');
		const sun = new Date(mon);
		sun.setDate(mon.getDate() + 6);
		const fmt = (d: Date) => d.toLocaleDateString([], { month: 'short', day: 'numeric' });
		const fmtYear = (d: Date) => d.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
		return `${fmt(mon)} – ${fmtYear(sun)}`;
	})());

	onMount(() => {
		mounted = true;
	});

	async function loadWeekReport(ws: string) {
		loading = true;
		submitted = false;
		const initial: Record<string, number> = {};
		for (const t of data.tasks) initial[t.id] = 0;
		quantities = initial;

		try {
			const r = await fetch(`/api/weekly-report?weekStart=${ws}`);
			const body = await r.json();
			for (const row of body.rows) {
				quantities[row.taskId] = row.quantity;
			}
		} finally {
			loading = false;
		}
	}

	$effect(() => {
		if (!mounted) return;
		loadWeekReport(weekStart);
	});

	$effect(() => {
		if (!submitted) return;
		const t = setTimeout(() => { submitted = false; }, 3000);
		return () => clearTimeout(t);
	});

	async function handleSubmit() {
		submitting = true;
		submitted = false;
		const entries = data.tasks.map((t) => ({ taskId: t.id, quantity: quantities[t.id] ?? 0 }));
		const res = await fetch('/api/weekly-report', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ weekStart, entries })
		});
		submitting = false;
		if (res.ok) submitted = true;
	}
</script>

<svelte:head>
	<title>JT SWPPP | Weekly Summary</title>
</svelte:head>

<div class="text-slate-900 min-h-screen bg-[#fcfcfd] pb-24" style="font-family: 'Plus Jakarta Sans', sans-serif;">

	<!-- Header -->
	<header class="px-6 pt-8 pb-4 bg-white sticky top-0 z-10 shadow-sm border-b border-slate-100">
		<div class="flex justify-between items-center">
			<div>
				<h1 class="text-2xl font-extrabold tracking-tight text-slate-900">Weekly Summary</h1>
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

	<section class="px-4 pt-3 space-y-3">

		<!-- Week navigation -->
		<div class="bg-white border border-slate-100 rounded-2xl shadow-sm flex items-center justify-between px-4 py-2">
			<button
				onclick={() => weekOffset--}
				class="h-9 w-9 rounded-xl bg-slate-100 flex items-center justify-center text-slate-500 hover:bg-slate-200 active:scale-[0.98] transition-all"
				aria-label="Previous week"
			>
				<svg xmlns="http://www.w3.org/2000/svg" class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"></polyline></svg>
			</button>
			<div class="text-center">
				<p class="text-xs font-bold uppercase tracking-widest text-indigo-500">Week</p>
				<p class="text-sm font-bold text-slate-800 mt-0.5">{weekLabel}</p>
			</div>
			<button
				onclick={() => weekOffset++}
				disabled={weekOffset >= 0}
				class="h-9 w-9 rounded-xl bg-slate-100 flex items-center justify-center text-slate-500 hover:bg-slate-200 active:scale-[0.98] transition-all disabled:opacity-30 disabled:cursor-not-allowed"
				aria-label="Next week"
			>
				<svg xmlns="http://www.w3.org/2000/svg" class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg>
			</button>
		</div>

		<!-- Success banner -->
		{#if submitted}
			<div class="bg-emerald-50 border border-emerald-200 rounded-2xl px-4 py-3 flex items-center gap-3">
				<svg xmlns="http://www.w3.org/2000/svg" class="w-5 h-5 text-emerald-500 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>
				<p class="text-sm font-bold text-emerald-700">Summary saved!</p>
			</div>
		{/if}

		<!-- Task form -->
		<div class="bg-white border border-slate-100 rounded-2xl shadow-sm overflow-hidden">
			{#if data.tasks.length === 0}
				<p class="p-6 text-sm text-slate-400 font-semibold text-center">No tasks configured yet.</p>
			{:else}
				{#each data.tasks as task, i}
					<div class="flex items-center justify-between px-4 py-2.5 {i < data.tasks.length - 1 ? 'border-b border-slate-50' : ''}">
						<span class="text-sm font-semibold text-slate-800">{task.name}</span>
						<input
							type="number"
							min="0"
							inputmode="numeric"
							bind:value={quantities[task.id]}
							disabled={loading}
							class="w-20 text-right text-sm font-bold text-slate-800 bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-indigo-300 disabled:opacity-50"
						/>
					</div>
				{/each}
			{/if}
		</div>

		<!-- Submit -->
		<button
			onclick={handleSubmit}
			disabled={submitting || loading || data.tasks.length === 0}
			class="w-full py-3 rounded-2xl bg-indigo-600 text-white text-sm font-extrabold uppercase tracking-wider shadow-md shadow-indigo-200 hover:bg-indigo-700 active:scale-[0.98] transition-all disabled:opacity-50 disabled:cursor-not-allowed"
		>
			{submitting ? 'Saving...' : 'Submit Summary'}
		</button>

	</section>
</div>

<!-- Bottom Nav -->
<nav class="fixed bottom-0 left-0 right-0 bg-white/90 backdrop-blur-xl border-t border-slate-100 flex z-30">
	<a href="/app/job/quick" class="flex-1 flex flex-col items-center justify-center gap-1 py-3 text-slate-400 hover:text-slate-600 transition-colors">
		<svg xmlns="http://www.w3.org/2000/svg" class="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"></path><circle cx="12" cy="10" r="3"></circle></svg>
		<span class="text-[10px] font-bold uppercase tracking-wider">Check In</span>
	</a>
	<a href="/app/history" class="flex-1 flex flex-col items-center justify-center gap-1 py-3 text-slate-400 hover:text-slate-600 transition-colors">
		<svg xmlns="http://www.w3.org/2000/svg" class="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>
		<span class="text-[10px] font-bold uppercase tracking-wider">History</span>
	</a>
	<a href="/app/summary" class="flex-1 flex flex-col items-center justify-center gap-1 py-3 text-indigo-600 transition-colors">
		<svg xmlns="http://www.w3.org/2000/svg" class="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"></path><rect x="9" y="3" width="6" height="4" rx="1" ry="1"></rect><line x1="9" y1="12" x2="15" y2="12"></line><line x1="9" y1="16" x2="13" y2="16"></line></svg>
		<span class="text-[10px] font-bold uppercase tracking-wider">Summary</span>
	</a>
</nav>
