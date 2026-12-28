
<script lang="ts">
	import { onMount } from 'svelte';
	import DetailedTag from '#lib/components/kurosearch/tag-detailed/DetailedTag.svelte';
	import {
		activeTags,
		activeSupertags,
		sort,
		filter,
		blockedContent,
		createTagFromName
	} from '#lib/store';
	import { addOrReplace } from '#lib/logic/array-ops';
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
	let lastRandomId = $state('');

	function displayTag(tag: { modifier: kurosearch.TagModifier; name: string }): kurosearch.ModifiedTag {
		return {
			modifier: tag.modifier,
			name: tag.name,
			count: 0,
			type: 'general'
		};
	}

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

	async function addSavedTag(tag: { modifier: kurosearch.TagModifier; name: string }) {
		try {
			const fullTag = await createTagFromName(tag.name, tag.modifier);

			// Show individual tags in the normal active-tag area.
			activeSupertags.value = [];
			addOrReplace(activeTags.value, fullTag);

			message = `Added "${tag.name}" to your active tags.`;
		} catch (error) {
			console.error('Could not add saved tag:', error);
			message = `Could not add "${tag.name}".`;
		}
	}

	async function loadSupertag(item: CloudSupertag) {
		if (busy) return;

		busy = true;
		message = `Loading "${item.name}"...`;

		try {
			const restoredTags = await Promise.all(
				item.tags.map((tag) => createTagFromName(tag.name, tag.modifier))
			);

			// Restore every saved tag as an individual normal active tag.
			activeTags.value = restoredTags;
			activeSupertags.value = [];

			sort.value = { ...item.sort };
			filter.value = { ...item.filter };
			blockedContent.value = { ...item.blocked_content };

			await getFirstPage();

			message = `Loaded "${item.name}" with ${restoredTags.length} individual tags.`;
		} catch (error) {
			console.error('Could not load cloud Supertag:', error);
			message =
				error instanceof Error
					? error.message
					: `Could not load "${item.name}".`;
		} finally {
			busy = false;
		}
	}

	async function loadRandomSupertag() {
		if (busy || supertags.length === 0) return;

		let choices = supertags;

		if (supertags.length > 1 && lastRandomId) {
			choices = supertags.filter((item) => item.id !== lastRandomId);
		}

		const selected = choices[Math.floor(Math.random() * choices.length)];

		if (!selected) return;

		lastRandomId = selected.id;
		await loadSupertag(selected);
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

		<div class="heading-actions">
			<button
				type="button"
				onclick={loadRandomSupertag}
				disabled={loading || busy || supertags.length === 0}
			>
				<span class="codicon codicon-shuffle" aria-hidden="true"></span>
				Random
			</button>

			<button type="button" onclick={refresh} disabled={loading || busy}>
				<span class="codicon codicon-refresh" aria-hidden="true"></span>
				Refresh
			</button>
		</div>
	</div>

	<p>Click an individual tag to add it to your active tags, or load the entire Supertag.</p>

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
				<article class="search-item">
					<div class="item-heading">
						<div class="item-info">
							<strong>{item.name}</strong>
							{#if item.description}
								<small>{item.description}</small>
							{/if}
						</div>

						<small class="tag-count">{item.tags.length} tags</small>
					</div>

					<div class="saved-tags">
						{#each item.tags as tag}
							<DetailedTag
								tag={displayTag(tag)}
								onclick={() => void addSavedTag(tag)}
								active={activeTags.value.some((active) => active.name === tag.name)}
							/>
						{/each}
					</div>

					<div class="item-actions">
						<button
							type="button"
							class="load-button"
							onclick={() => void loadSupertag(item)}
							disabled={busy}
						>
							Load all
						</button>

						<button
							type="button"
							class="delete-button"
							title={`Delete ${item.name}`}
							aria-label={`Delete ${item.name}`}
							onclick={() => void removeSupertag(item)}
							disabled={busy}
						>
							Delete
						</button>
					</div>
				</article>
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
	.item-heading,
	.item-actions,
	.heading-actions {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	.heading {
		justify-content: space-between;
	}

	.heading > div:first-child,
	.item-info {
		display: flex;
		min-width: 0;
		flex-direction: column;
		gap: 3px;
	}

	.heading small,
	.item-info small {
		opacity: 0.7;
	}

	.heading-actions {
		flex-wrap: wrap;
		justify-content: flex-end;
	}

	.heading button,
	.load-button,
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
		gap: 10px;
	}

	.search-item {
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 12px;
		border: 1px solid var(--background-2);
		border-radius: var(--border-radius-small);
	}

	.item-heading {
		justify-content: space-between;
	}

	.item-info {
		overflow-wrap: anywhere;
	}

	.tag-count {
		white-space: nowrap;
		opacity: 0.7;
	}

	.saved-tags {
		display: flex;
		flex-wrap: wrap;
		gap: var(--small-gap);
	}

	.item-actions {
		justify-content: flex-end;
	}

	.load-button {
		background: var(--accent);
		color: white;
	}

	.delete-button {
		background: transparent;
	}

	.message {
		overflow-wrap: anywhere;
	}

	button:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}
</style>
