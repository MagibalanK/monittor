<script lang="ts">
	import { goto } from "$app/navigation";
	import { onMount } from "svelte";
	import { AlertTriangle } from "lucide-svelte";
	import { ApiError, fetchMobileAuthStatusApi } from "$lib/api/client";
	import MonittorLogo from "$lib/components/MonittorLogo.svelte";
	import {
		listenMobileAuthCallback,
		MobileAuthError,
		signInWithNativeGoogle,
		startMobileOAuth,
	} from "$lib/mobile/auth";
	import {
		clearMobileSessionToken,
		isNativeAndroid,
		saveCachedMobileUser,
	} from "$lib/mobile/platform";
	import type { PageData } from "./$types";

	type LoginPageData = PageData & {
		shouldCheckMobileSession?: boolean;
	};

	let { data }: { data: LoginPageData } = $props();

	const nativeAndroid = $derived(isNativeAndroid());
	let mobileErrorCode = $state<string | null>(null);
	let signingInProvider = $state<"google" | "dauth" | null>(null);
	let showGoogleBrowserFallback = $state(false);

	onMount(() => {
		if (!isNativeAndroid()) return;
		let cancelled = false;
		if (data.shouldCheckMobileSession) {
			void fetchMobileAuthStatusApi()
				.then(async (status) => {
					if (cancelled) return;
					if (status.user) {
						saveCachedMobileUser(status.user);
						await goto("/", { replaceState: true });
					} else {
						clearMobileSessionToken();
					}
				})
				.catch((err) => {
					if (cancelled) return;
					if (err instanceof ApiError && err.status === 401) {
						clearMobileSessionToken();
					}
				});
		}
		const cleanup = listenMobileAuthCallback({
			onSuccess: async () => {
				signingInProvider = null;
				await goto("/", { replaceState: true });
			},
			onError: (code) => {
				signingInProvider = null;
				mobileErrorCode = code;
			},
		});
		return () => {
			cancelled = true;
			cleanup();
		};
	});

	async function handleMobileSignIn(
		provider: "google" | "dauth",
		options?: { forceBrowser?: boolean },
	) {
		if (signingInProvider) return;
		mobileErrorCode = null;
		signingInProvider = provider;
		try {
			if (provider === "google" && !options?.forceBrowser) {
				const outcome = await signInWithNativeGoogle();
				if (outcome === "success") {
					signingInProvider = null;
					await goto("/", { replaceState: true });
					return;
				}
				if (outcome === "cancelled") {
					showGoogleBrowserFallback = true;
					signingInProvider = null;
					return;
				}
			}
			await startMobileOAuth(provider);
		} catch (err) {
			signingInProvider = null;
			if (provider === "google") {
				showGoogleBrowserFallback = true;
			}
			if (err instanceof MobileAuthError && err.code in ERROR_MESSAGES) {
				mobileErrorCode = err.code;
			} else {
				console.warn(`Mobile ${provider} sign-in failed:`, err);
				mobileErrorCode = `${provider}_token_failed`;
			}
		}
	}

	const ERROR_MESSAGES: Record<string, string> = {
		db_not_configured:
			"Sign-in is temporarily unavailable. Please try again later.",
		google_not_configured: "Google sign-in is currently unavailable.",
		dauth_not_configured: "DAuth sign-in is currently unavailable.",
		invalid_oauth_state: "Sign-in session expired. Please try again.",
		mobile_exchange_failed: "Could not complete mobile sign-in. Please try again.",
		google_token_failed:
			"Could not complete Google sign-in. Please try again.",
		google_userinfo_failed:
			"Could not retrieve your Google profile. Please try again.",
		google_unverified_email:
			"Please use a Google account with a verified email address.",
		dauth_token_failed:
			"Could not complete DAuth sign-in. Please try again.",
		dauth_userinfo_failed:
			"Could not retrieve your DAuth profile. Please try again.",
		access_denied: "Sign-in was cancelled.",
	};

	const activeErrorCode = $derived(mobileErrorCode ?? data.errorCode);
	const errorMessage = $derived(
		activeErrorCode
			? (ERROR_MESSAGES[activeErrorCode] ??
					"Sign-in failed. Please try again.")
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
					<p class="font-medium leading-relaxed">
						Sign-in is temporarily unavailable. Please try again
						later.
					</p>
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
				{#if nativeAndroid}
					<button
						type="button"
						disabled={signingInProvider !== null}
						onclick={() => void handleMobileSignIn("google")}
						class="paper-btn w-full flex items-center justify-between gap-3 px-4 py-3.5 rounded-xl bg-surface hover:bg-info-subtle text-ink font-bold text-sm disabled:opacity-60"
					>
						<span class="flex items-center gap-3">
							<span
								class="w-8 h-8 rounded-lg bg-info-subtle border border-edge flex items-center justify-center shrink-0"
							>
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
								<span class="block leading-tight">
									{signingInProvider === "google"
										? "Signing in…"
										: "Continue with Google"}
								</span>
							</span>
						</span>
					</button>
					{#if showGoogleBrowserFallback || errorMessage}
						<button
							type="button"
							disabled={signingInProvider !== null}
							onclick={() =>
								void handleMobileSignIn("google", {
									forceBrowser: true,
								})}
							class="w-full text-center text-xs font-bold text-ink-muted hover:text-ink underline underline-offset-2 py-0.5 disabled:opacity-50"
						>
							Trouble signing in? Continue with Google in browser
						</button>
					{/if}
					<div class="relative flex items-center py-1">
						<div class="grow border-t border-edge-subtle"></div>
						<span
							class="mx-3 text-xs font-semibold uppercase tracking-wider text-ink-subtle"
						>
							or
						</span>
						<div class="grow border-t border-edge-subtle"></div>
					</div>
					<button
						type="button"
						disabled={signingInProvider !== null}
						onclick={() => void handleMobileSignIn("dauth")}
						class="paper-btn w-full flex items-center justify-between gap-3 px-4 py-3.5 rounded-xl bg-surface hover:bg-present-soft text-ink font-bold text-sm disabled:opacity-60"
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
								<span class="block leading-tight">
									{signingInProvider === "dauth"
										? "Opening DAuth…"
										: "Continue with DAuth"}
								</span>
								<span
									class="block text-[12.5px] font-medium text-ink-secondary"
								>
									(@nitt.edu)
								</span>
							</span>
						</span>
					</button>
				{:else}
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
				{/if}
			</div>
		</div>

		<p class="mt-4 text-center text-[11.5px] font-medium text-ink-muted">
			By continuing, you agree to the{" "}
			<a
				href="/privacy"
				class="font-bold text-ink-secondary hover:text-ink underline underline-offset-2"
			>
				Privacy Policy
			</a>
			.
		</p>
	</div>
</div>
