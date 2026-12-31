<script lang="ts">
	let { class: className = "w-48 sm:w-52 h-auto shrink-0" }: { class?: string } =
		$props();
</script>

<svg viewBox="0 0 228 108" class={className} aria-hidden="true">
	<!-- Subtle stacked card behind the timetable -->
	<rect
		x="10"
		y="18"
		width="84"
		height="72"
		rx="10"
		fill="var(--t-empty-sheet-back)"
		stroke="var(--t-border-subtle)"
		stroke-width="1.25"
	/>
	<!-- Main shared timetable card -->
	<rect
		x="16"
		y="12"
		width="84"
		height="72"
		rx="10"
		fill="var(--t-surface-primary)"
		stroke="var(--t-border-strong)"
		stroke-width="1.5"
	/>
	<!-- Header bar -->
	<rect
		x="25"
		y="22"
		width="28"
		height="6"
		rx="3"
		fill="var(--t-ink-primary)"
		opacity="0.78"
	/>
	<circle
		cx="87"
		cy="25"
		r="3"
		fill="var(--t-present-fill)"
		stroke="var(--t-border-strong)"
		stroke-width="1"
	/>
	<!-- Timetable slots grid -->
	<rect
		x="25"
		y="36"
		width="18"
		height="10"
		rx="3"
		fill="var(--t-present-fill)"
		stroke="var(--t-border-subtle)"
		stroke-width="1"
	/>
	<rect
		x="47"
		y="36"
		width="22"
		height="10"
		rx="3"
		fill="var(--t-info-fill)"
		stroke="var(--t-border-subtle)"
		stroke-width="1"
	/>
	<rect
		x="73"
		y="36"
		width="18"
		height="10"
		rx="3"
		fill="var(--t-surface-empty-cell)"
		stroke="var(--t-border-subtle)"
		stroke-width="1"
		stroke-dasharray="2 2"
	/>

	<rect
		x="25"
		y="51"
		width="26"
		height="10"
		rx="3"
		fill="var(--t-od-fill)"
		stroke="var(--t-border-subtle)"
		stroke-width="1"
	/>
	<rect
		x="55"
		y="51"
		width="15"
		height="10"
		rx="3"
		fill="var(--t-present-fill)"
		stroke="var(--t-border-subtle)"
		stroke-width="1"
	/>
	<rect
		x="74"
		y="51"
		width="17"
		height="10"
		rx="3"
		fill="var(--t-info-fill)"
		stroke="var(--t-border-subtle)"
		stroke-width="1"
	/>

	<rect
		x="25"
		y="66"
		width="16"
		height="10"
		rx="3"
		fill="var(--t-surface-empty-cell)"
		stroke="var(--t-border-subtle)"
		stroke-width="1"
		stroke-dasharray="2 2"
	/>
	<rect
		x="45"
		y="66"
		width="24"
		height="10"
		rx="3"
		fill="var(--t-present-fill)"
		stroke="var(--t-border-subtle)"
		stroke-width="1"
	/>
	<rect
		x="73"
		y="66"
		width="18"
		height="10"
		rx="3"
		fill="var(--t-od-fill)"
		stroke="var(--t-border-subtle)"
		stroke-width="1"
	/>

	<!-- Subtle dashed sync paths fanning out to classmates -->
	<path
		d="M 100 48 C 124 48, 128 21, 152 21"
		fill="none"
		stroke="var(--t-border-hover)"
		stroke-width="1.4"
		stroke-dasharray="3.5 3.5"
		stroke-linecap="round"
	/>
	<path
		d="M 100 48 C 124 48, 128 53, 152 53"
		fill="none"
		stroke="var(--t-border-hover)"
		stroke-width="1.4"
		stroke-dasharray="3.5 3.5"
		stroke-linecap="round"
	/>
	<path
		d="M 100 48 C 124 48, 128 85, 152 85"
		fill="none"
		stroke="var(--t-border-hover)"
		stroke-width="1.4"
		stroke-dasharray="3.5 3.5"
		stroke-linecap="round"
	/>

	<!-- Minimal share-code node on the connector -->
	<rect
		x="108"
		y="40"
		width="28"
		height="16"
		rx="8"
		fill="var(--t-surface-raised)"
		stroke="var(--t-border-strong)"
		stroke-width="1.25"
	/>
	<circle cx="115.5" cy="48" r="1.4" fill="var(--t-ink-secondary)" />
	<circle cx="122" cy="48" r="1.4" fill="var(--t-ink-secondary)" />
	<circle cx="128.5" cy="48" r="1.4" fill="var(--t-ink-secondary)" />

	<!-- Classmate node 1 (present) -->
	<rect
		x="152"
		y="8"
		width="66"
		height="26"
		rx="9"
		fill="var(--t-surface-primary)"
		stroke="var(--t-border-strong)"
		stroke-width="1.35"
	/>
	<circle
		cx="166"
		cy="21"
		r="7.5"
		fill="var(--t-present-subtle)"
		stroke="var(--t-present-border)"
		stroke-width="1"
	/>
	<circle cx="166" cy="18.7" r="2.2" fill="var(--t-ink-secondary)" />
	<path
		d="M 161.8 25.5 C 162.6 22.8, 169.4 22.8, 170.2 25.5"
		fill="none"
		stroke="var(--t-ink-secondary)"
		stroke-width="1.4"
		stroke-linecap="round"
	/>
	<rect x="179" y="16" width="21" height="4" rx="2" fill="var(--t-surface-track)" />
	<rect x="179" y="23" width="14" height="3.5" rx="1.75" fill="var(--t-present-fill)" />
	<path
		d="M 205.5 21.5 l 2.2 2.2 l 4.2 -4.8"
		fill="none"
		stroke="var(--t-present-text)"
		stroke-width="1.6"
		stroke-linecap="round"
		stroke-linejoin="round"
	/>

	<!-- Classmate node 2 (info) -->
	<rect
		x="152"
		y="40"
		width="66"
		height="26"
		rx="9"
		fill="var(--t-surface-primary)"
		stroke="var(--t-border-strong)"
		stroke-width="1.35"
	/>
	<circle
		cx="166"
		cy="53"
		r="7.5"
		fill="var(--t-info-subtle)"
		stroke="var(--t-border-subtle)"
		stroke-width="1"
	/>
	<circle cx="166" cy="50.7" r="2.2" fill="var(--t-ink-secondary)" />
	<path
		d="M 161.8 57.5 C 162.6 54.8, 169.4 54.8, 170.2 57.5"
		fill="none"
		stroke="var(--t-ink-secondary)"
		stroke-width="1.4"
		stroke-linecap="round"
	/>
	<rect x="179" y="48" width="24" height="4" rx="2" fill="var(--t-surface-track)" />
	<rect x="179" y="55" width="18" height="3.5" rx="1.75" fill="var(--t-info-fill)" />
	<circle cx="209" cy="53" r="2.5" fill="var(--t-info-text)" opacity="0.7" />

	<!-- Classmate node 3 (od) -->
	<rect
		x="152"
		y="72"
		width="66"
		height="26"
		rx="9"
		fill="var(--t-surface-primary)"
		stroke="var(--t-border-strong)"
		stroke-width="1.35"
	/>
	<circle
		cx="166"
		cy="85"
		r="7.5"
		fill="var(--t-od-subtle)"
		stroke="var(--t-border-subtle)"
		stroke-width="1"
	/>
	<circle cx="166" cy="82.7" r="2.2" fill="var(--t-ink-secondary)" />
	<path
		d="M 161.8 89.5 C 162.6 86.8, 169.4 86.8, 170.2 89.5"
		fill="none"
		stroke="var(--t-ink-secondary)"
		stroke-width="1.4"
		stroke-linecap="round"
	/>
	<rect x="179" y="80" width="18" height="4" rx="2" fill="var(--t-surface-track)" />
	<rect x="179" y="87" width="22" height="3.5" rx="1.75" fill="var(--t-od-fill)" />
	<circle cx="209" cy="85" r="2.5" fill="var(--t-od-text)" opacity="0.75" />
</svg>
