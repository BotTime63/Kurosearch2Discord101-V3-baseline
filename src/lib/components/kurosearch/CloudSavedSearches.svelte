
<script lang="ts">
	import { onMount } from 'svelte';
	import {
		activeTags,
		activeSupertags,
		sort,
		filter,
		blockedContent
	} from '#lib/store';
	import { getFirstPage } from '#lib/logic/search.svelte';
	import {
		loadKurosearchLibrary,
		deleteLibraryItem,
		type CloudSupertag
	} from '#lib/github-library';

	let supertags = $state<CloudSupertag[]>([]);
	let loading = $state(true);
	let busy = $state(false);
	let message = $state('');

	async function refresh() {
		loading = true;

		try {
			const library = await loadKurosearchLibrary();
			supertags = library.supertags;
			message = '';
		} catch (error) {
			console.error('Could not load cloud Supertags:', error);
			message = 'Could not load Supertags. Check your connection.';
		} finally {
			loading = false;
		}
	}

	function loadSupertag(item: CloudSupertag) {
		// Restore the complete saved search configuration.
		activeTags.value = [];
		activeSupertags.value = [item];

		sort.value = JSON.parse(JSON.stringify(item.sort));
		filter.value = JSON.parse(JSON.stringify(item.filter));
		blockedContent.value = JSON.parse(JSON.stringify(item.blocked_content));

		message = `Loaded "${item.name}".`;
		void getFirstPage();
	}

	async function removeSupertag(item: CloudSupertag) {
		if (busy) return;

		if (!window.confirm(`Delete "${item.name}" from your cloud Supertags?`)) {
			return;
		}

		busy = true;
		message = 'Sending delete request to GitHub...';

		try {
			const success = await deleteLibraryItem('supertags', item.id);

			if (success) {
				message = 'Delete request accepted. Refreshing shortly...';
				window.setTimeout(() => void refresh(), 5000);
			} else {
				message = 'Could not start the delete request. Check your GitHub token.';
			}
		} catch (error) {
			console.error('Cloud Supertag deletion failed:', error);
			message = 'Delete failed. Check the console for details.';
		} finally {
			busy = false;
		}
	}

	onMount(() => {
		void refresh();
	});
</script>

<section class="cloud-supertags">
	<div class="heading">
		<div>
			<strong>My Supertags</strong>
			<small>{supertags.length} saved</small>
		</div>

		<button
			type="button"
			onclick={refresh}
			disabled={loading || busy}
		>
			Refresh
		</button>
	</div>

	<p>Load a saved Supertag to restore its tags, sorting and filters.</p>

	{#if message}
		<p class="message" aria-live="polite">{message}</p>
	{/if}

	{#if loading}
		<p>Loading your Supertags...</p>
	{:else if supertags.length === 0}
		<p>No cloud Supertags yet. Create one using the star beside your active tags.</p>
	{:else}
		<div class="supertag-list">
			{#each supertags as item (item.id)}
				<div class="supertag-item">
					<button
						type="button"
						class="load-button"
						onclick={() => loadSupertag(item)}
					>
						<span class="item-name">{item.name}</span>
						<span class="item-description">{item.description || 'No description'}</span>
						<small>{item.tags.length} tags</small>
					</button>

					<button
						type="button"
						class="delete-button"
						title={`Delete ${item.name}`}
						aria-label={`Delete ${item.name}`}
						onclick={() => removeSupertag(item)}
						disabled={busy}
					>
						×
					</button>
				</div>
			{/each}
		</div>
	{/if}
</section>

<style>
	.cloud-supertags {
		width: 100%;
		max-width: 560px;
		box-sizing: border-box;
		padding: 14px;
		border: 1px solid var(--background-2);
		border-radius: var(--border-radius-small);
		background: var(--background-1);
	}

	.heading,
	.supertag-item {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	.heading {
		justify-content: space-between;
	}

	.heading > div {
		display: flex;
		align-items: baseline;
		gap: 9px;
	}

	.heading small,
	.supertag-item small {
		opacity: 0.7;
	}

	.heading button,
	.delete-button {
		min-height: 40px;
		padding: 8px 12px;
		border: 1px solid var(--background-2);
		border-radius: var(--border-radius-small);
		background: var(--background-2);
		color: var(--text);
		cursor: pointer;
	}

	.supertag-list {
		display: flex;
		flex-direction: column;
		gap: 7px;
	}

	.supertag-item {
		width: 100%;
	}

	.load-button {
		display: flex;
		flex: 1;
		min-width: 0;
		flex-direction: column;
		align-items: flex-start;
		gap: 4px;
		padding: 10px;
		border: 1px solid var(--background-2);
		border-radius: var(--border-radius-small);
		background: var(--background-2);
		color: var(--text);
		text-align: left;
		cursor: pointer;
	}

	.item-name {
		font-weight: 600;
		overflow-wrap: anywhere;
	}

	.item-description {
		font-size: var(--text-size-small);
		opacity: 0.8;
		overflow-wrap: anywhere;
	}

	.delete-button {
		width: 40px;
		flex-shrink: 0;
		font-size: 20px;
	}

	.message {
		overflow-wrap: anywhere;
	}

	button:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}
</style>
