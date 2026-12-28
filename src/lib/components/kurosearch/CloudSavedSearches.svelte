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
		message = '';

		try {
			const library = await loadKurosearchLibrary();
			supertags = library.supertags;
		} catch (error) {
			console.error('Could not load cloud Supertags:', error);
			message =
				error instanceof Error
					? error.message
					: 'Could not load Supertags. Check your connection.';
		} finally {
			loading = false;
		}
	}

	function loadSupertag(item: CloudSupertag) {
		activeTags.value = [];
		activeSupertags.value = [
			{
				name: item.name,
				description: item.description,
				tags: JSON.parse(JSON.stringify(item.tags))
			}
		];

		sort.value = JSON.parse(JSON.stringify(item.sort));
		filter.value = JSON.parse(JSON.stringify(item.filter));
		blockedContent.value = JSON.parse(
			JSON.stringify(item.blocked_content)
		);

		message = `Loaded "${item.name}".`;
		void getFirstPage();
	}

	async function removeSupertag(item: CloudSupertag) {
		if (busy) return;

		if (!window.confirm(`Delete "${item.name}" from My Supertags?`)) {
			return;
		}

		busy = true;
		message = `Deleting "${item.name}"...`;

		try {
			const success = await deleteLibraryItem('supertags', item.id);

			if (!success) {
				message = 'Could not start the delete request. Check your GitHub token.';
				return;
			}

			message = 'Delete request accepted. Waiting for GitHub...';

			for (let attempt = 0; attempt < 30; attempt++) {
				await new Promise((resolve) => setTimeout(resolve, 2000));

				const library = await loadKurosearchLibrary();

				if (!library.supertags.some((saved) => saved.id === item.id)) {
					supertags = library.supertags;
					message = `"${item.name}" was successfully deleted.`;
					return;
				}
			}

			message = 'GitHub accepted the delete request, but it is still processing.';
		} catch (error) {
			console.error('Could not delete cloud Supertag:', error);
			message =
				error instanceof Error ? error.message : 'Could not delete Supertag.';
		} finally {
			busy = false;
		}
	}

	onMount(() => {
		void refresh();
	});
</script>

<section class="cloud-searches">
	<div class="heading">
		<div>
			<strong>My Supertags</strong>
			<small>{supertags.length} saved</small>
		</div>

		<button type="button" onclick={refresh} disabled={loading || busy}>
			Refresh
		</button>
	</div>

	<p>Load a saved Supertag to restore its tags, sorting and filters.</p>

	{#if message}
		<p class="message" aria-live="polite">{message}</p>
	{/if}

	{#if loading}
		<p>Loading your cloud Supertags...</p>
	{:else if message && supertags.length === 0}
		<p class="message" role="alert">{message}</p>
	{:else if supertags.length === 0}
		<p>No cloud Supertags yet. Create one using the star beside your active tags.</p>
	{:else}
		<div class="search-list">
			{#each supertags as item (item.id)}
				<div class="search-item">
					<button
						type="button"
						class="load-button"
						onclick={() => loadSupertag(item)}
						disabled={busy}
					>
						<span class="item-info">
							<strong>{item.name}</strong>
							{#if item.description}
								<small>{item.description}</small>
							{/if}
						</span>

						<small class="tag-count">
							{item.tags.length} tags
						</small>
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
	.cloud-searches {
		width: 100%;
		max-width: 560px;
		box-sizing: border-box;
		padding: 14px;
		border: 1px solid var(--background-2);
		border-radius: var(--border-radius-small);
		background: var(--background-1);
	}

	.heading,
	.search-item {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	.heading {
		justify-content: space-between;
	}

	.heading > div {
		display: flex;
		flex-direction: column;
		gap: 3px;
	}

	.heading small,
	.item-info small {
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

	.search-list {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.search-item {
		width: 100%;
	}

	.load-button {
		display: flex;
		flex: 1;
		min-width: 0;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		padding: 10px;
		border: 1px solid var(--background-2);
		border-radius: var(--border-radius-small);
		background: var(--background-2);
		color: var(--text);
		text-align: left;
		cursor: pointer;
	}

	.item-info {
		display: flex;
		min-width: 0;
		flex-direction: column;
		gap: 4px;
		overflow-wrap: anywhere;
	}

	.tag-count {
		white-space: nowrap;
		opacity: 0.7;
	}

	.delete-button {
		width: 40px;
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
