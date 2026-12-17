<script lang="ts">
	/** Controlled pill toggle switch synced with the `checked` prop (prevents checkbox desync when gated by async prompts). */
	interface Props {
		checked: boolean;
		onChange: (next: boolean) => void;
		ariaLabel: string;
		disabled?: boolean;
	}

	let { checked, onChange, ariaLabel, disabled = false }: Props = $props();

	function handleChange(e: Event & { currentTarget: HTMLInputElement }) {
		const next = e.currentTarget.checked;
		e.currentTarget.checked = checked;
		onChange(next);
	}
</script>

<span class="relative inline-flex items-center shrink-0">
	<input
		type="checkbox"
		role="switch"
		aria-checked={checked}
		aria-label={ariaLabel}
		{checked}
		{disabled}
		onchange={handleChange}
		class="sr-only peer"
	/>
	<span
		aria-hidden="true"
		class="w-11 h-6 rounded-full border-[1.5px] border-edge transition-colors duration-150 peer-focus-visible:ring-2 peer-focus-visible:ring-ink-ring peer-focus-visible:ring-offset-1 peer-focus-visible:ring-offset-surface-raised peer-disabled:opacity-50 flex items-center px-0.5 select-none {checked
			? 'bg-present'
			: 'bg-surface-track'}"
	>
		<span
			class="switch-thumb block shrink-0 size-[17px] rounded-full border border-edge transition-transform duration-150 {checked
				? 'translate-x-5'
				: 'translate-x-0'}"
		></span>
	</span>
</span>

<style>
	.switch-thumb {
		background-color: var(--t-switch-thumb);
	}
</style>
