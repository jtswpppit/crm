<script lang="ts">
	import { enhance } from '$app/forms';
	import type { ActionData } from './$types';

	let { form }: { form: ActionData } = $props();
</script>

<svelte:head>
	<title>JT SWPPP | Login</title>
</svelte:head>

<div class="min-h-screen bg-slate-50 flex items-center justify-center px-4">
	<div class="w-full max-w-sm">
		<!-- Logo -->
		<div class="flex items-center justify-center gap-4 mb-10">
			<img src="/jtswppp-logo.svg" alt="JTSWPPP Logo" class="h-16 w-auto" />
			<div>
				<h1 class="text-xl font-extrabold tracking-tight text-slate-900 leading-tight">JT SWPPP</h1>
				<p class="text-sm font-semibold text-slate-500">Field Ops</p>
			</div>
		</div>

		<!-- Card -->
		<div class="bg-white rounded-3xl border border-slate-100 shadow-sm p-8">
			<h2 class="text-2xl font-extrabold text-slate-900 mb-1">Welcome back</h2>
			<p class="text-sm text-slate-500 font-medium mb-8">Sign in to your account to continue.</p>

			{#if form?.error}
				<div class="mb-6 px-4 py-3 rounded-xl bg-rose-50 border border-rose-100 text-sm font-semibold text-rose-600">
					{form.error}
				</div>
			{/if}

			<form method="POST" use:enhance class="space-y-5">
				<div>
					<label for="email" class="block text-xs font-bold text-slate-500 uppercase tracking-widest mb-2">Email</label>
					<input
						id="email"
						name="email"
						type="email"
						required
						autocomplete="email"
						placeholder="you@example.com"
						class="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm font-medium text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-400 transition"
					/>
				</div>

				<div>
					<label for="password" class="block text-xs font-bold text-slate-500 uppercase tracking-widest mb-2">Password</label>
					<input
						id="password"
						name="password"
						type="password"
						required
						autocomplete="current-password"
						placeholder="••••••••"
						class="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm font-medium text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-400 transition"
					/>
				</div>

				<button
					type="submit"
					class="w-full h-12 rounded-xl bg-indigo-600 text-white text-sm font-bold tracking-wide shadow-lg shadow-indigo-200 hover:bg-indigo-700 active:scale-[0.98] transition-all mt-2"
				>
					Sign In
				</button>
			</form>
		</div>

		<p class="text-center text-xs text-slate-400 font-medium mt-6">FieldOps &copy; 2026</p>
	</div>
</div>
