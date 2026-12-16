<script lang="ts">
	import { keyParts, keySeparator } from './commands.ts';

	let { keys }: { keys: string } = $props();

	const separator = keySeparator();
</script>

<span class="keys">
	{#each keyParts(keys) as key, at (at)}
		{#if at > 0 && separator}<span class="separator">{separator}</span>{/if}<kbd>{key}</kbd>
	{/each}
</span>

<style>
	.keys {
		display: flex;
		gap: 2px;
		align-items: center;
	}

	.separator {
		text-box: trim-both cap alphabetic;
	}

	kbd {
		box-sizing: border-box;
		min-width: 12px;
		height: 18px;
		padding: 0 4px;
		font: inherit;
		font-size: 11px;
		text-align: center;
		text-box: trim-both cap alphabetic;
		align-content: center;
		border: 1px solid var(--color-raised-line);
		border-radius: var(--radius-key);
	}
</style>
