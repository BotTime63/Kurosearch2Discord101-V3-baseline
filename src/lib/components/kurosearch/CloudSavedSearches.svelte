
<script lang="ts">
	import { onMount } from 'svelte';
	import {
		activeTags,
		activeSupertags,
		sort,
		filter,
		blockedContent,
		type FilterData,
		type SortData
	} from '#lib/store';
	import { getFirstPage } from '#lib/logic/search.svelte';
	import {
		loadKurosearchLibrary,
		saveLibraryItem,
		deleteLibraryItem,
		type CloudSavedSearch
	} from '#lib/github-library';

	let savedSearches = $state<CloudSavedSearch[]>([]);
	let searchName = $state('');
	let loading = $state(true);
	let busy = $state(false);
	let message = $state('');

	async function refresh() {
		loading = true;

		try {
			const library = await loadKurosearchLibrary();
			savedSearches = library.saved_searches;
			message = '';
		} catch (error) {
			console.error('Could not load cloud saved searches:', error);
			message = 'Could not load cloud searches. Check your connection.';
		} finally {
			loading = false;
		}
	}

	async function saveCurrentSearch() {
		const name = searchName.trim();

		if (!name) {
			message = 'Enter a name for this search.';
			return;
		}

		if (busy) return;

		busy = true;
		message = 'Sending saved search to GitHub...';

		const now = new Date().toISOString();

		const item: CloudSavedSearch = {
			id: crypto.randomUUID(),
			name,
			active_tags: JSON.parse(JSON.stringify(activeTags.value)),
			active_supertags: JSON.parse(JSON.stringify(activeSupertags.value)),
			sort: JSON.parse(JSON.stringify(sort.value)) as SortData,
			filter: JSON.parse(JSON.stringify(filter.value)) as FilterData,
			blocked_content: JSON.parse(JSON.stringify(blockedContent.value)),
			created_at: now,
			updated_at: now
		};

		try {
			const success = await saveLibraryItem('saved_searches', item);

			if (success) {
				searchName = '';
				message = 'GitHub accepted the save request. Refresh shortly to verify it.';
				window.setTimeout(() => void refresh(), 5000);
			} else {
				message = 'Could not start the save. Check your GitHub token.';
			}
		} catch (error) {
			console.error(error);
			message = 'Save failed. Check the console for details.';
		} finally {
			busy = false;
		}
	}

	function loadSearch(item: CloudSavedSearch) {
		activeTags.value = JSON.parse(JSON.stringify(item.active_tags));
		activeSupertags.value = JSON.parse(JSON.stringify(item.active_supertags));
		sort.value = JSON.parse(JSON.stringify(item.sort));
		filter.value = JSON.parse(JSON.stringify(item.filter));
		blockedContent.value = JSON.parse(JSON.stringify(item.blocked_content));

		message = `Loaded "${item.name}".`;
		void getFirstPage();
	}

	async function removeSearch(item: CloudSavedSearch) {
		if (busy) return;

		if (!window.confirm(`Delete "${item.name}" from the shared library?`)) {
			return;
		}

		busy = true;
		message = 'Sending delete request to GitHub...';

		try {
			const success = await deleteLibraryItem('saved_searches', item.id);

			if (success) {
				message = 'Delete request accepted. Refreshing shortly...';
				window.setTimeout(() => void refresh(), 5000);
			} else {
				message = 'Could not start the delete request.';
			}
		} catch (error) {
			console.error(error);
			message = 'Delete failed. Check the console for details.';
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
		<strong>Cloud Saved Searches</strong>
		<button type="button" onclick={refresh} disabled={loading || busy}>
			Refresh
		</button>
	</div>

	<p>Save your current tags, Supertags, sorting and filters to GitHub.</p>

	<div class="save-controls">
		<input
			bind:value={searchName}
			maxlength="60"
			placeholder="Name this search..."
			aria-label="Saved search name"
		/>
		<button
			type="button"
			class="primary"
			onclick={saveCurrentSearch}
			disabled={busy}
		>
			Save
		</button>
	</div>

	{#if message}
		<p class="message" aria-live="polite">{message}</p>
	{/if}

	{#if loading}
		<p>Loading cloud searches...</p>
	{:else if savedSearches.length === 0}
		<p>No cloud saved searches yet.</p>
	{:else}
		<div class="search-list">
			{#each savedSearches as item (item.id)}
				<div class="search-item">
					<button
						type="button"
						class="load-button"
						onclick={() => loadSearch(item)}
					>
						<span>{item.name}</span>
						<small>{item.active_tags.length} tags</small>
					</button>

					<button
						type="button"
						class="delete-button"
						title={`Delete ${item.name}`}
						aria-label={`Delete ${item.name}`}
						onclick={() => removeSearch(item)}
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
	.save-controls,
	.search-item {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	.heading {
		justify-content: space-between;
	}

	.heading button,
	.save-controls button,
	.delete-button {
		min-height: 40px;
		padding: 8px 12px;
		border: 1px solid var(--background-2);
		border-radius: var(--border-radius-small);
		background: var(--background-2);
		color: var(--text);
		cursor: pointer;
	}

	.save-controls input {
		flex: 1;
		min-width: 0;
		min-height: 40px;
		padding: 8px;
		border: 1px solid var(--background-2);
		border-radius: var(--border-radius-small);
		background: var(--background);
		color: var(--text);
	}

	.save-controls .primary {
		background: var(--accent);
		color: white;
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

	.load-button span {
		overflow-wrap: anywhere;
	}

	.load-button small {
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
