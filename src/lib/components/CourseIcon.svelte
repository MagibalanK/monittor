<script lang="ts">
	import {
		Atom,
		BookOpen,
		Calculator,
		CircuitBoard,
		Code2,
		Cpu,
		Database,
		FlaskConical,
		Globe,
		Layers,
		PenTool,
		Terminal
	} from 'lucide-svelte';

	let {
		name = 'book-open',
		class: className = 'w-4 h-4'
	}: {
		name?: string | null;
		class?: string;
	} = $props();
</script>

{#if name === 'cpu'}
	<Cpu class={className} />
{:else if name === 'code-2'}
	<Code2 class={className} />
{:else if name === 'flask-conical'}
	<FlaskConical class={className} />
{:else if name === 'calculator'}
	<Calculator class={className} />
{:else if name === 'atom'}
	<Atom class={className} />
{:else if name === 'database'}
	<Database class={className} />
{:else if name === 'circuit-board'}
	<CircuitBoard class={className} />
{:else if name === 'globe'}
	<Globe class={className} />
{:else if name === 'pen-tool'}
	<PenTool class={className} />
{:else if name === 'layers'}
	<Layers class={className} />
{:else if name === 'terminal'}
	<Terminal class={className} />
{:else}
	<BookOpen class={className} />
{/if}
