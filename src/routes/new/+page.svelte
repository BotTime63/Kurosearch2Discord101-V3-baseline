
<script lang="ts">
	import LayoutMobile from '#lib/components/kurosearch/layout-mobile/LayoutMobile.svelte';
	import { keybindsVideo, keybindSearch } from '#lib/logic/keybinds/keyboard-utils';
	import { getFirstPage } from '#lib/logic/search.svelte';
	import { onMount } from 'svelte';
	import LynxMain from '../LynxMain.svelte';
	import {
		pageNavigationEnabled,
		results,
		activeTags,
		activeSupertags,
		sort,
		filter,
		blockedContent
	} from '#lib/store';

	import ResultHeader from '#lib/components/kurosearch/results/ResultHeader.svelte';
	import KurosearchTitle from '#lib/components/kurosearch/kurosearch-title/KurosearchTitle.svelte';
	import ResultsPaged from '#lib/components/kurosearch/results/ResultsPaged.svelte';
	import ResultsInfinite from '#lib/components/kurosearch/results/ResultsInfinite.svelte';
	import CreateSupertagDialog from '#lib/components/kurosearch/dialog-create-supertag/CreateSupertagDialog.svelte';
	import Searchbar from '#lib/components/kurosearch/searchbar/Searchbar.svelte';
	import ActiveTagList from '#lib/components/kurosearch/tag-list/ActiveTagList.svelte';
	import TextButton from '#lib/components/pure/button-text/TextButton.svelte';
	import { activateSuggestion, fetchCombinedSuggestions } from '#lib/logic/suggestions.svelte';
	import Loading from '#lib/components/kurosearch/loading/Loading.svelte';

	import { favouritePostsStore } from '#lib/store/favourite-posts.state.svelte';
	import {
		triggerDiscordSend,
		syncFavouriteWithGitHub
	} from '#lib/github-favourites';

	type DiscordStatus = {
		status: 'idle' | 'running' | 'success' | 'failure';
		queue_count: number;
		last_attempt_at: string | null;
		last_success_at: string | null;
		last_message: string;
		failed_post_id: number | null;
		completed_posts: number;
	};

	type SavedSearch = {
		id: string;
		name: string;
		tags: typeof activeTags.value;
		supertags: typeof activeSupertags.value;
		sort: typeof sort.value;
		filter: typeof filter.value;
		blockedContent: typeof blockedContent.value;
	};

	const SAVED_SEARCHES_KEY = 'kurosearch_saved_searches_v1';

	const defaultDiscordStatus: DiscordStatus = {
		status: 'idle',
		queue_count: 0,
		last_attempt_at: null,
		last_success_at: null,
		last_message: 'No Discord send has been recorded yet.',
		failed_post_id: null,
		completed_posts: 0
	};

	let discordStatus = $state<DiscordStatus>(defaultDiscordStatus);
	let discordStatusLoaded = $state(false);

	let showCreateSupertagDialog = $state(false);
	let actionBusy = $state(false);
	let actionMessage = $state('');

	let showFavourites = $state(false);
	let showSaveSearch = $state(false);
	let showSavedSearches = $state(false);

	let saveSearchName = $state('');
	let savedSearches = $state<SavedSearch[]>([]);

	const discordStatusUrl =
		'https://raw.githubusercontent.com/BotTime63/Kurosearch2Discord101-V3-baseline/main/data/discord-status.json';

	const refreshDiscordStatus = async () => {
		try {
			const response = await fetch(
				`${discordStatusUrl}?t=${Date.now()}`,
				{ cache: 'no-store' }
			);

			if (!response.ok) {
				throw new Error(`GitHub returned ${response.status}`);
			}

			const data = await response.json();

			discordStatus = {
				...defaultDiscordStatus,
				...data
			};

			discordStatusLoaded = true;
		} catch (error) {
			console.error('Could not load Discord status:', error);
		}
	};

	const formatTimestamp = (value: string | null) => {
		if (!value) return 'Never';

		const date = new Date(value);

		if (Number.isNaN(date.getTime())) return 'Unknown';

		return date.toLocaleString();
	};

	const oncreateSupertag = () => {
		showCreateSupertagDialog = true;
	};

	const sendToDiscord = async () => {
		if (actionBusy) return;

		actionBusy = true;
		actionMessage = 'Requesting Discord send...';

		try {
			const success = await triggerDiscordSend();

			actionMessage = success
				? 'Discord workflow accepted. Your queued favourites will be processed shortly.'
				: 'Discord send could not be started. Check your GitHub token and permissions.';

			if (success) {
				void refreshDiscordStatus();
			}
		} catch (error) {
			console.error('Discord send failed:', error);
			actionMessage = 'Discord send failed. Check the console for details.';
		} finally {
			actionBusy = false;
		}
	};

	const syncAllFavourites = async () => {
		if (actionBusy) return;

		const posts = favouritePostsStore.posts;

		if (posts.length === 0) {
			actionMessage = 'You have no favourites to sync.';
			return;
		}

		actionBusy = true;
		actionMessage = `Syncing ${posts.length} favourites to GitHub...`;

		try {
			let synced = 0;

			for (const post of posts) {
				const success = await syncFavouriteWithGitHub('add', post);

				if (success) {
					synced++;
				}
			}

			actionMessage = `${synced} of ${posts.length} favourites synced to GitHub.`;
		} catch (error) {
			console.error('GitHub favourites sync failed:', error);
			actionMessage = 'GitHub sync failed. Check the console for details.';
		} finally {
			actionBusy = false;
		}
	};

	const persistSavedSearches = () => {
		localStorage.setItem(SAVED_SEARCHES_KEY, JSON.stringify(savedSearches));
	};

	const saveCurrentSearch = () => {
		const name = saveSearchName.trim();

		if (!name) {
			actionMessage = 'Give your saved search a name first.';
			return;
		}

		const saved: SavedSearch = {
			id: String(Date.now()),
			name,
			tags: JSON.parse(JSON.stringify(activeTags.value)),
			supertags: JSON.parse(JSON.stringify(activeSupertags.value)),
			sort: JSON.parse(JSON.stringify(sort.value)),
			filter: JSON.parse(JSON.stringify(filter.value)),
			blockedContent: JSON.parse(JSON.stringify(blockedContent.value))
		};

		savedSearches = [...savedSearches, saved];
		persistSavedSearches();

		saveSearchName = '';
		showSaveSearch = false;
		actionMessage = `Saved search "${name}".`;
	};

	const loadSavedSearch = (saved: SavedSearch) => {
		activeTags.value = JSON.parse(JSON.stringify(saved.tags));
		activeSupertags.value = JSON.parse(JSON.stringify(saved.supertags));
		sort.value = JSON.parse(JSON.stringify(saved.sort));
		filter.value = JSON.parse(JSON.stringify(saved.filter));
		blockedContent.value = JSON.parse(JSON.stringify(saved.blockedContent));

		showSavedSearches = false;
		actionMessage = `Loaded "${saved.name}".`;

		void getFirstPage();
	};

	const deleteSavedSearch = (id: string) => {
		savedSearches = savedSearches.filter((saved) => saved.id !== id);
		persistSavedSearches();
		actionMessage = 'Saved search deleted.';
	};

	const onkeydown = (event: KeyboardEvent) => {
		if (keybindSearch(event)) {
			getFirstPage();
		} else {
			keybindsVideo(event);
		}
	};

	onMount(() => {
		try {
			const stored = localStorage.getItem(SAVED_SEARCHES_KEY);

			if (stored) {
				savedSearches = JSON.parse(stored);
			}
		} catch (error) {
			console.error('Could not load saved searches:', error);
			savedSearches = [];
		}

		if (results.value.postCount === 0) {
			getFirstPage();
		}

		void refreshDiscordStatus();

		const interval = window.setInterval(() => {
			void refreshDiscordStatus();
		}, 15_000);

		return () => window.clearInterval(interval);
	});
</script>

<svelte:head>
	<title>Kurosearch - New Edition</title>
	<meta
		name="description"
		content="Kurosearch: simple and powerful browsing with search, tags, filters, favourites and saved searches."
	/>
</svelte:head>

<svelte:window {onkeydown} />

<LayoutMobile>
	<LynxMain />
	<KurosearchTitle />

	<search aria-label="Manage Tags and Search">
		<Searchbar fetchSuggestions={fetchCombinedSuggestions} onpick={activateSuggestion} />

		<div class="search-actions">
			<TextButton
				id="btn-search"
				title="Search with the tags above"
				class="mixin-accent"
				onclick={getFirstPage}
			>
				<Loading loading={results.value.loading}>Search</Loading>
			</TextButton>

			<button
				class="quick-action"
				type="button"
				title="Send favourites to Discord now"
				aria-label="Send favourites to Discord now"
				disabled={actionBusy}
				onclick={sendToDiscord}
			>
				<span class="codicon codicon-send" aria-hidden="true"></span>
			</button>

			<button
				class="quick-action"
				type="button"
				title="Sync favourites to GitHub"
				aria-label="Sync favourites to GitHub"
				disabled={actionBusy}
				onclick={syncAllFavourites}
			>
				<span class="codicon codicon-sync" aria-hidden="true"></span>
			</button>
		</div>

		<div class="utility-actions">
			<button
				class="utility-button"
				type="button"
				aria-expanded={showFavourites}
				onclick={() => {
					showFavourites = !showFavourites;
					showSavedSearches = false;
					showSaveSearch = false;
				}}
			>
				<span class="codicon codicon-star" aria-hidden="true"></span>
				Favourites ({favouritePostsStore.posts.length})
			</button>

			<button
				class="utility-button"
				type="button"
				aria-expanded={showSaveSearch}
				onclick={() => {
					showSaveSearch = !showSaveSearch;
					showFavourites = false;
					showSavedSearches = false;
				}}
			>
				<span class="codicon codicon-save" aria-hidden="true"></span>
				Save search
			</button>

			<button
				class="utility-button"
				type="button"
				aria-expanded={showSavedSearches}
				onclick={() => {
					showSavedSearches = !showSavedSearches;
					showFavourites = false;
					showSaveSearch = false;
				}}
			>
				<span class="codicon codicon-folder-opened" aria-hidden="true"></span>
				Saved ({savedSearches.length})
			</button>
		</div>

		{#if showSaveSearch}
			<div class="feature-panel">
				<strong>Save current search</strong>
				<p>Save your current tags, sorting and filters for later.</p>

				<div class="save-search-controls">
					<input
						bind:value={saveSearchName}
						placeholder="Name this search..."
						maxlength="60"
						aria-label="Saved search name"
					/>

					<button
						class="panel-button primary"
						type="button"
						onclick={saveCurrentSearch}
					>
						Save
					</button>
				</div>
			</div>
		{/if}

		{#if showSavedSearches}
			<div class="feature-panel">
				<strong>Your saved searches</strong>

				{#if savedSearches.length === 0}
					<p>You haven't saved any searches yet.</p>
				{:else}
					<div class="saved-search-list">
						{#each savedSearches as saved (saved.id)}
							<div class="saved-search-item">
								<button
									class="saved-search-load"
									type="button"
									onclick={() => loadSavedSearch(saved)}
								>
									<span class="codicon codicon-search" aria-hidden="true"></span>
									<span>{saved.name}</span>
								</button>

								<button
									class="delete-button"
									type="button"
									title="Delete saved search"
									aria-label={`Delete ${saved.name}`}
									onclick={() => deleteSavedSearch(saved.id)}
								>
									<span class="codicon codicon-trash" aria-hidden="true"></span>
								</button>
							</div>
						{/each}
					</div>
				{/if}
			</div>
		{/if}

		{#if showFavourites}
			<div class="feature-panel favourites-panel">
				<strong>Your favourites ({favouritePostsStore.posts.length})</strong>

				{#if favouritePostsStore.posts.length === 0}
					<p>No favourites saved yet. Use the star on a post to save it.</p>
				{:else}
					<div class="favourites-grid">
						{#each favouritePostsStore.posts as post (post.id)}
							<a
								class="favourite-item"
								href={`https://kurosearch.com/post?id=${post.id}`}
								target="_blank"
								rel="noreferrer"
								title={`Open post ${post.id}`}
							>
								<img
									src={post.preview_url || post.sample_url || post.file_url}
									alt={`Favourite post ${post.id}`}
									loading="lazy"
								/>
								<span>#{post.id}</span>
							</a>
						{/each}
					</div>
				{/if}
			</div>
		{/if}

		{#if actionMessage}
			<p class="action-message" aria-live="polite">{actionMessage}</p>
		{/if}

		<div class="discord-status" aria-live="polite">
			<div class="discord-status-heading">
				<strong>Discord queue</strong>

				<div class="discord-heading-actions">
					<button
						class="refresh-status"
						type="button"
						title="Refresh Discord status"
						aria-label="Refresh Discord status"
						onclick={refreshDiscordStatus}
					>
						<span class="codicon codicon-refresh" aria-hidden="true"></span>
					</button>

					{#if discordStatus.status === 'running'}
						<span class="status-label status-running">Sending</span>
					{:else if discordStatus.status === 'success'}
						<span class="status-label status-success">Success</span>
					{:else if discordStatus.status === 'failure'}
						<span class="status-label status-failure">Failed</span>
					{:else}
						<span class="status-label">Idle</span>
					{/if}
				</div>
			</div>

			{#if discordStatusLoaded}
				<p>
					<strong>{discordStatus.queue_count}</strong>
					favourites waiting
				</p>

				<p>
					Last attempt:
					<strong>{formatTimestamp(discordStatus.last_attempt_at)}</strong>
				</p>

				<p>
					Last successful send:
					<strong>{formatTimestamp(discordStatus.last_success_at)}</strong>
				</p>

				{#if discordStatus.failed_post_id}
					<p>
						Failed post:
						<strong>{discordStatus.failed_post_id}</strong>
					</p>
				{/if}

				<p class="discord-status-message">
					{discordStatus.last_message}
				</p>
			{:else}
				<p class="discord-status-message">Loading Discord status...</p>
			{/if}
		</div>

		<ActiveTagList {oncreateSupertag} />
		<CreateSupertagDialog bind:open={showCreateSupertagDialog} />
	</search>

	<section id="results" aria-live="polite">
		<ResultHeader />
		{#if pageNavigationEnabled.value}
			<ResultsPaged />
		{:else}
			<ResultsInfinite />
		{/if}
	</section>
</LayoutMobile>

<style>
	:global(main) {
		display: flex;
		flex-direction: column;
		gap: var(--grid-gap);
		min-width: 0;
	}

	#results {
		display: flex;
		flex-direction: column;
		gap: var(--small-gap);
		min-width: 0;
		width: 100%;
	}

	search {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: var(--grid-gap);
		width: 100%;
		min-width: 0;
		box-sizing: border-box;
		padding-inline: clamp(10px, 3vw, 16px);
	}

	.search-actions {
		display: flex;
		align-items: stretch;
		justify-content: center;
		gap: 10px;
		width: 100%;
		max-width: 560px;
	}

	.search-actions :global(#btn-search) {
		flex: 1;
		min-width: 0;
		min-height: 44px;
	}

	.quick-action {
		display: flex;
		flex: 0 0 44px;
		align-items: center;
		justify-content: center;
		width: 44px;
		min-width: 44px;
		height: 44px;
		min-height: 44px;
		padding: 0;
		border: 1px solid var(--background-2);
		border-radius: var(--border-radius-small);
		background: var(--background-1);
		color: var(--text);
		font-size: 18px;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
		transition: background 0.15s ease, transform 0.1s ease;
	}

	.quick-action:active:not(:disabled) {
		transform: scale(0.96);
		background: var(--background-2);
	}

	.quick-action:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}

	.quick-action:focus-visible,
	.utility-button:focus-visible,
	.panel-button:focus-visible,
	.refresh-status:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}

	.utility-actions {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		gap: 8px;
		width: 100%;
		max-width: 560px;
	}

	.utility-button {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 7px;
		min-height: 40px;
		padding: 8px 12px;
		border: 1px solid var(--background-2);
		border-radius: var(--border-radius-small);
		background: var(--background-1);
		color: var(--text);
		font-size: var(--text-size-small);
		cursor: pointer;
	}

	.utility-button:hover,
	.panel-button:hover,
	.refresh-status:hover {
		background: var(--background-2);
	}

	.feature-panel {
		width: 100%;
		max-width: 560px;
		min-width: 0;
		box-sizing: border-box;
		padding: 13px;
		border: 1px solid var(--background-2);
		border-radius: var(--border-radius-large);
		background: var(--background-1);
		font-size: var(--text-size-small);
	}

	.feature-panel > strong {
		display: block;
		margin-bottom: 8px;
		font-size: var(--text-size-large);
	}

	.feature-panel p {
		margin: 6px 0;
		opacity: 0.8;
	}

	.save-search-controls {
		display: flex;
		gap: 8px;
		margin-top: 10px;
	}

	.save-search-controls input {
		flex: 1;
		min-width: 0;
		min-height: 42px;
		box-sizing: border-box;
		padding: 8px 10px;
		border: 1px solid var(--background-2);
		border-radius: var(--border-radius-small);
		background: var(--background);
		color: var(--text);
		font-size: 16px;
	}

	.panel-button {
		min-height: 42px;
		padding: 8px 14px;
		border: 1px solid var(--background-2);
		border-radius: var(--border-radius-small);
		background: var(--background-2);
		color: var(--text);
		cursor: pointer;
	}

	.panel-button.primary {
		border-color: var(--accent);
		background: var(--accent);
		color: white;
		font-weight: 600;
	}

	.saved-search-list {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.saved-search-item {
		display: flex;
		align-items: center;
		gap: 8px;
		min-width: 0;
	}

	.saved-search-load {
		display: flex;
		flex: 1;
		align-items: center;
		gap: 9px;
		min-width: 0;
		min-height: 42px;
		padding: 8px 10px;
		border: 1px solid var(--background-2);
		border-radius: var(--border-radius-small);
		background: var(--background);
		color: var(--text);
		text-align: left;
		cursor: pointer;
	}

	.saved-search-load span:last-child {
		overflow-wrap: anywhere;
	}

	.delete-button {
		display: flex;
		align-items: center;
		justify-content: center;
		flex: 0 0 42px;
		width: 42px;
		height: 42px;
		border: 1px solid var(--background-2);
		border-radius: var(--border-radius-small);
		background: var(--background);
		color: var(--text);
		cursor: pointer;
	}

	.delete-button:hover {
		color: #d34b4b;
	}

	.favourites-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(90px, 1fr));
		gap: 9px;
		margin-top: 10px;
	}

	.favourite-item {
		display: flex;
		flex-direction: column;
		gap: 4px;
		min-width: 0;
		color: var(--text);
		text-decoration: none;
		font-size: 0.85em;
	}

	.favourite-item img {
		display: block;
		width: 100%;
		aspect-ratio: 1;
		object-fit: cover;
		border-radius: var(--border-radius-small);
		background: var(--background-2);
	}

	.favourite-item span {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.action-message {
		width: 100%;
		max-width: 560px;
		box-sizing: border-box;
		margin: 0;
		padding: 8px 10px;
		border-radius: var(--border-radius-small);
		background: var(--background-1);
		font-size: var(--text-size-small);
		line-height: 1.5;
		text-align: center;
		overflow-wrap: anywhere;
	}

	.discord-status {
		width: 100%;
		max-width: 560px;
		min-width: 0;
		box-sizing: border-box;
		padding: 12px;
		border: 1px solid var(--background-2);
		border-radius: var(--border-radius-large);
		background: var(--background-1);
		font-size: var(--text-size-small);
		line-height: 1.5;
	}

	.discord-status-heading {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		margin-bottom: 8px;
	}

	.discord-status-heading strong {
		font-size: var(--text-size-large);
	}

	.discord-heading-actions {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	.refresh-status {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 32px;
		height: 32px;
		border: 1px solid var(--background-2);
		border-radius: var(--border-radius-small);
		background: var(--background-1);
		color: var(--text);
		cursor: pointer;
	}

	.discord-status p {
		margin: 6px 0;
		overflow-wrap: anywhere;
	}

	.discord-status p strong {
		overflow-wrap: anywhere;
	}

	.status-label {
		flex-shrink: 0;
		padding: 4px 9px;
		border-radius: var(--border-radius-full);
		background: var(--background-2);
		font-size: 0.85em;
		font-weight: 600;
	}

	.status-running {
		color: var(--accent);
	}

	.status-success {
		color: #299b55;
	}

	.status-failure {
		color: #d34b4b;
	}

	.discord-status-message {
		padding-top: 6px;
		border-top: 1px solid var(--background-2);
		opacity: 0.8;
	}

	search :global(input) {
		font-size: 16px;
	}

	@media (max-width: 480px) {
		:global(main) {
			gap: 14px;
		}

		search {
			gap: 12px;
			padding-inline: 10px;
		}

		.search-actions {
			gap: 8px;
		}

		.utility-actions {
			gap: 6px;
		}

		.utility-button {
			flex: 1 1 auto;
			padding-inline: 9px;
		}

		.discord-status {
			padding: 11px;
		}

		#results {
			gap: 8px;
		}

		.favourites-grid {
			grid-template-columns: repeat(auto-fill, minmax(75px, 1fr));
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.quick-action {
			transition: none;
		}
	}
</style>
