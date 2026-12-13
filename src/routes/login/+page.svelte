<script lang="ts">
	import { AlertTriangle } from "lucide-svelte";
	import MonittorLogo from "$lib/components/MonittorLogo.svelte";
	import type { PageData } from "./$types";

	let { data }: { data: PageData } = $props();

	const ERROR_MESSAGES: Record<string, string> = {
		db_not_configured:
			"PostgreSQL DATABASE_URL is not configured yet in .env.",
		google_not_configured:
			"Google OAuth credentials (GOOGLE_CLIENT_ID / SECRET) are missing in .env.",
		dauth_not_configured:
			"DAuth credentials (DAUTH_CLIENT_ID / SECRET) are missing in .env.",
		invalid_oauth_state:
			"Sign-in session expired or state mismatch. Please try again.",
		google_token_failed:
			"Google token exchange failed. Check client secret & redirect URI.",
		google_userinfo_failed: "Could not retrieve your Google profile.",
		google_unverified_email:
			"Please use a Google account with a verified email address.",
		dauth_token_failed:
			"DAuth token exchange failed. Check DAuth credentials & redirect URI.",
		dauth_userinfo_failed:
			"Could not retrieve NIT Trichy profile from DAuth.",
		access_denied: "Sign-in was cancelled.",
	};

	const errorMessage = $derived(
		data.errorCode
			? (ERROR_MESSAGES[data.errorCode] ??
					`Authentication error: ${data.errorCode}`)
			: null,
	);
</script>

<div class="min-h-screen flex items-center justify-center p-4 sm:p-6">
	<div class="w-full max-w-md space-y-5">
		<div class="paper-card p-7 sm:p-8 space-y-6">
			<!-- Header / Brand -->
			<div class="space-y-2.5 text-center">
				<h1 class="sr-only">Monittor</h1>
				<div class="flex justify-center">
					<MonittorLogo
						variant="full"
						class="h-9 sm:h-10 w-auto"
					/>
				</div>
				<p class="text-sm text-ink-muted">
					Your attendance so you bunk without stress
				</p>
			</div>

			{#if !data.dbConfigured}
				<div
					class="rounded-xl border-[1.5px] border-warning-border bg-warning-bg p-3.5 text-[13px] text-od-ink flex gap-2.5 items-start"
				>
					<AlertTriangle
						class="w-4 h-4 shrink-0 mt-0.5 text-od-text"
					/>
					<div>
						<p class="font-bold">
							Setup needed: Database not connected
						</p>
						<p class="mt-0.5 leading-relaxed">
							Add your PostgreSQL <code
								class="font-mono-num bg-warning-chip px-1 rounded"
								>DATABASE_URL</code
							>
							and OAuth keys to
							<code
								class="font-mono-num bg-warning-chip px-1 rounded"
								>.env</code
							> to sign in.
						</p>
					</div>
				</div>
			{/if}

			{#if errorMessage}
				<div
					class="rounded-xl border-[1.5px] border-absent-border bg-absent-subtle p-3.5 text-[13px] text-absent-ink flex gap-2.5 items-start"
				>
					<AlertTriangle
						class="w-4 h-4 shrink-0 mt-0.5 text-absent-text"
					/>
					<p class="font-medium leading-relaxed">{errorMessage}</p>
				</div>
			{/if}

			<!-- Login Options -->
			<div class="space-y-3">
				<a
					href="/auth/google"
					rel="external"
					class="paper-btn w-full flex items-center justify-between gap-3 px-4 py-3.5 rounded-xl bg-surface hover:bg-info-subtle text-ink font-bold text-sm"
				>
					<span class="flex items-center gap-3">
						<span
							class="w-8 h-8 rounded-lg bg-info-subtle border border-edge flex items-center justify-center shrink-0"
						>
							<!-- Official Google OAuth trademark mark -->
							<svg
								class="w-4 h-4"
								viewBox="0 0 24 24"
								aria-hidden="true"
							>
								<path
									fill="#4285F4"
									d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
								/>
								<path
									fill="#34A853"
									d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
								/>
								<path
									fill="#FBBC05"
									d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
								/>
								<path
									fill="#EA4335"
									d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
								/>
							</svg>
						</span>
						<span class="text-left">
							<span class="block leading-tight"
								>Continue with Google</span
							>
						</span>
					</span>
				</a>
				<div class="relative flex items-center py-1">
					<div class="grow border-t border-edge-subtle"></div>
					<span
						class="mx-3 text-xs font-semibold uppercase tracking-wider text-ink-subtle"
					>
						or
					</span>
					<div class="grow border-t border-edge-subtle"></div>
				</div>
				<a
					href="/auth/dauth"
					rel="external"
					class="paper-btn w-full flex items-center justify-between gap-3 px-4 py-3.5 rounded-xl bg-surface hover:bg-present-soft text-ink font-bold text-sm"
				>
					<span class="flex items-center gap-3">
						<span
							class="w-8 h-8 rounded-lg bg-surface border border-edge flex items-center justify-center shrink-0 overflow-hidden"
						>
							<img
								src="/dauth.png"
								alt="DAuth"
								class="w-5 h-5 object-contain"
							/>
						</span>
						<span class="text-left">
							<span class="block leading-tight"
								>Continue with DAuth</span
							>
							<span
								class="block text-[12.5px] font-medium text-ink-secondary"
							>
								(@nitt.edu)
							</span>
						</span>
					</span>
				</a>
			</div>
		</div>

		{#if !data.googleConfigured || !data.dauthConfigured}
			<div
				class="paper-card-sm bg-surface-raised p-4 text-[12.5px] text-ink-muted space-y-1.5"
			>
				<p class="font-bold text-ink-strong">
					OAuth Callback URLs for Setup:
				</p>
				<p>
					DAuth: <code
						class="font-mono-num bg-surface-subtle-hover px-1.5 py-0.5 rounded select-all"
						>{data.dauthRedirectUri}</code
					>
				</p>
				<p>
					Google: <code
						class="font-mono-num bg-surface-subtle-hover px-1.5 py-0.5 rounded select-all"
						>{data.googleRedirectUri}</code
					>
				</p>
			</div>
		{/if}
	</div>
</div>
