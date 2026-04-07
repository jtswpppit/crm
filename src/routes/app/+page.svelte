<script lang="ts">
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	// project list hidden for now — keeping data for future use
	// let search = $state('');
	// let filtered = $derived(...)
</script>

<svelte:head>
	<title>JT SWPPP | My Jobs</title>
</svelte:head>

<div class="text-slate-900 min-h-screen bg-[#fcfcfd]" style="font-family: 'Plus Jakarta Sans', sans-serif;">

	<!-- Header -->
	<header class="px-6 pt-8 pb-4 bg-white sticky top-0 z-10 shadow-sm border-b border-slate-100">
		<div class="flex justify-between items-center mb-4">
			<div>
				<h1 class="text-2xl font-extrabold tracking-tight text-slate-900">Check In</h1>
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

	<section class="px-4 py-5 space-y-3">

		<!-- Quick check-in (no specific project) -->
		<a
			href="/app/job/quick"
			class="flex items-center gap-4 bg-indigo-600 text-white rounded-[1.5rem] px-5 py-4 shadow-lg shadow-indigo-200 active:scale-[0.98] transition-transform"
		>
			<div class="h-10 w-10 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
				<svg xmlns="http://www.w3.org/2000/svg" class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"></path><circle cx="12" cy="10" r="3"></circle></svg>
			</div>
			<div class="flex-1">
				<p class="font-extrabold text-sm tracking-wide">Quick Check-In</p>
				<p class="text-[11px] text-indigo-200 font-semibold mt-0.5">Tap to start your shift</p>
			</div>
			<svg xmlns="http://www.w3.org/2000/svg" class="w-5 h-5 text-indigo-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg>
		</a>

		<!-- PROJECT LIST — hidden for now, re-enable when project selection is needed
		{#if data.projects.length > 0}
			<p class="text-[10px] font-bold text-slate-400 uppercase tracking-widest px-1 pt-2">Active Projects ({filtered.length})</p>
		{/if}

		{#if filtered.length === 0 && search}
			<div class="text-center py-12">
				<p class="text-slate-400 font-semibold text-sm">No projects match "{search}"</p>
			</div>
		{:else}
			{#each filtered as project}
				<a
					href="/app/job/{project.id}"
					class="block bg-white border border-slate-100 rounded-[1.5rem] p-5 shadow-sm active:scale-[0.98] transition-transform"
				>
					<div class="flex items-start justify-between gap-4">
						<div class="flex-1 min-w-0">
							<p class="text-[10px] font-bold text-indigo-500 uppercase tracking-widest mb-1">{project.clientName}</p>
							<h2 class="text-base font-extrabold text-slate-900 leading-tight">{project.projectName}</h2>
							{#if project.address}
								<p class="text-xs font-medium text-slate-400 mt-1 truncate">{project.address}</p>
							{/if}
						</div>
						<div class="flex flex-col items-end gap-2 shrink-0">
							<span class="px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider bg-emerald-50 text-emerald-600">Active</span>
							<svg xmlns="http://www.w3.org/2000/svg" class="w-5 h-5 text-slate-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg>
						</div>
					</div>
				</a>
			{/each}
		{/if}

		{#if data.projects.length === 0}
			<div class="text-center py-12">
				<p class="text-slate-400 font-semibold text-sm">No active projects in the system yet.</p>
				<p class="text-slate-300 text-xs mt-1">Use Quick Check-In above to log your work.</p>
			</div>
		{/if}
		-->

	</section>
</div>
