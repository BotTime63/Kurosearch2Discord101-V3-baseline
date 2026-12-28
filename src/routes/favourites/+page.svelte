
<script lang="ts">
	import { onMount } from 'svelte';
	import SingleColumnPost from '#lib/components/kurosearch/post/SingleColumnPost.svelte';
	import SimpleTag from '#lib/components/kurosearch/tag-simple/SimpleTag.svelte';
	import PageGeneric from '#lib/components/pure/page-generic/PageGeneric.svelte';
	import Preference from '#lib/components/pure/preference/Preference.svelte';
	import { favouritePostsStore } from '#lib/store/favourite-posts.state.svelte';
	import Select from '#lib/components/pure/select/Select.svelte';

	import {
		computeFavourteTags as computeFavouriteTags,
		TAG_FILTER_OPTIONS,
		TAG_LIMIT_OPTIONS,
		TAG_SORT_OPTIONS,
		type FavouriteTagLimit,
		type FavouriteTagSort,
		type TagTypeFilter
	} from './favourite-tags';

	import { activeTags } from '#lib/store';
	import { addOrReplace, removeByName } from '#lib/logic/array-ops';

	import {
		triggerDiscordSend,
		syncFavouriteWithGitHub
	} from '#lib/github-favourites';

	type RandomProgress = {
		version: 1;
		enabled: boolean;
		order: number[];
		seen: number[];
	};

	const RANDOM_PROGRESS_KEY = 'kurosearch_favourites_random_progress_v1';

	let tagFilter = $state<TagTypeFilter>('all');
	let tagSort = $state<FavouriteTagSort>('count');
	let tagLimit = $state<FavouriteTagLimit>('20');

	let actionBusy = $state(false);
	let actionMessage = $state('');

	let randomReady = $state(false);
	let randomEnabled = $state(false);
	let randomOrder = $state<number[]>([]);
	let randomSeenIds = $state<number[]>([]);

	// Posts viewed during this visit.
	// They are NOT removed or committed until the user leaves the page.
	let pendingSeenIds = $state<number[]>([]);

	let message = $derived.by(() => {
		if (favouritePostsStore.ids.size === 0) {
			return "You haven't got any favourites yet";
		} else if (favouritePostsStore.ids.size === 1) {
			return 'You have exactly one favourite post';
		} else {
			return `You have ${favouritePostsStore.ids.size} favourite posts`;
		}
	});

	const favouriteTags = $derived(
		computeFavouriteTags(
			favouritePostsStore.posts,
			tagFilter,
			tagSort,
			tagLimit
		)
	);

	const displayedPosts = $derived.by(() => {
		if (!randomEnabled) {
			return favouritePostsStore.posts;
		}

		const postsById = new Map(
			favouritePostsStore.posts.map((post) => [post.id, post])
		);

		// Only previously committed posts are hidden.
		// Pending posts remain visible throughout this visit.
		return randomOrder
			.filter((id) => !randomSeenIds.includes(id))
			.map((id) => postsById.get(id))
			.filter((post) => post !== undefined);
	});

	const randomRemaining = $derived(displayedPosts.length);

	const randomSeenCount = $derived(
		new Set([
			...randomSeenIds,
			...pendingSeenIds
		]).size
	);

	function shuffleIds(ids: number[]): number[] {
		const shuffled = [...ids];

		for (let i = shuffled.length - 1; i > 0; i--) {
			const j = Math.floor(Math.random() * (i + 1));

			[shuffled[i], shuffled[j]] = [
				shuffled[j],
				shuffled[i]
			];
		}

		return shuffled;
	}

	function saveRandomProgress() {
		try {
			const progress: RandomProgress = {
				version: 1,
				enabled: randomEnabled,
				order: randomOrder,
				seen: randomSeenIds
			};

			localStorage.setItem(
				RANDOM_PROGRESS_KEY,
				JSON.stringify(progress)
			);
		} catch (error) {
			console.error('Could not save random browsing progress:', error);
		}
	}

	function reconcileRandomProgress() {
		const currentIds = favouritePostsStore.posts.map(
			(post) => post.id
		);

		const currentIdSet = new Set(currentIds);

		randomSeenIds = randomSeenIds.filter(
			(id) => currentIdSet.has(id)
		);

		randomOrder = randomOrder.filter(
			(id) => currentIdSet.has(id)
		);

		const existingIds = new Set(randomOrder);

		const newIds = currentIds.filter(
			(id) => !existingIds.has(id)
		);

		randomOrder = [
			...randomOrder,
			...shuffleIds(newIds)
		];

		// Also discard temporary progress for removed favourites.
		pendingSeenIds = pendingSeenIds.filter(
			(id) => currentIdSet.has(id)
		);

		saveRandomProgress();
	}

	function toggleRandomMode() {
		if (!randomReady || favouritePostsStore.posts.length === 0) {
			return;
		}

		reconcileRandomProgress();

		randomEnabled = !randomEnabled;

		saveRandomProgress();
	}

	function resetRandomProgress() {
		if (!randomReady) return;

		// Reset both completed and temporary progress.
		randomSeenIds = [];
		pendingSeenIds = [];

		reconcileRandomProgress();

		saveRandomProgress();

		actionMessage = 'Random browsing progress has been reset.';
	}

	// Record a viewed post temporarily.
	// It stays on the page until the user leaves.
	function markRandomPostPending(postId: number) {
		if (
			!randomEnabled ||
			randomSeenIds.includes(postId) ||
			pendingSeenIds.includes(postId)
		) {
			return;
		}

		pendingSeenIds = [
			...pendingSeenIds,
			postId
		];
	}

	// Commit temporary views when leaving the Favourites page.
	function commitPendingSeen() {
		if (pendingSeenIds.length === 0) return;

		const newSeenIds = new Set(randomSeenIds);

		for (const id of pendingSeenIds) {
			newSeenIds.add(id);
		}

		randomSeenIds = [...newSeenIds];
		pendingSeenIds = [];

		saveRandomProgress();
	}

	// Track a post after it has been visible for at least 500 ms
	// with at least 30% of the post inside the viewport.
	function trackRandomSeen(
		node: HTMLElement,
		initial: { id: number; enabled: boolean }
	) {
		let current = initial;
		let visible = false;
		let timer: ReturnType<typeof setTimeout> | undefined;

		function clearTimer() {
			if (timer !== undefined) {
				window.clearTimeout(timer);
				timer = undefined;
			}
		}

		function startTimer() {
			if (
				!current.enabled ||
				!visible ||
				timer !== undefined ||
				randomSeenIds.includes(current.id) ||
				pendingSeenIds.includes(current.id)
			) {
				return;
			}

			timer = window.setTimeout(() => {
				timer = undefined;

				if (visible && current.enabled) {
					markRandomPostPending(current.id);
				}
			}, 500);
		}

		const observer = new IntersectionObserver(
			(entries) => {
				const entry = entries[0];

				visible =
					entry.isIntersecting &&
					entry.intersectionRatio >= 0.3;

				if (visible) {
					startTimer();
				} else {
					clearTimer();
				}
			},
			{
				threshold: [0, 0.3]
			}
		);

		observer.observe(node);

		return {
			update(next: { id: number; enabled: boolean }) {
				current = next;

				if (current.enabled) {
					startTimer();
				} else {
					clearTimer();
				}
			},

			destroy() {
				clearTimer();
				observer.disconnect();
			}
		};
	}

	onMount(() => {
		let cancelled = false;

		// Commit on browser navigation, tab close, or page hide.
		window.addEventListener('pagehide', commitPendingSeen);
		window.addEventListener('beforeunload', commitPendingSeen);

		const initialize = async () => {
			try {
				await favouritePostsStore.loadIdb();
			} catch (error) {
				console.error('Could not load favourites:', error);
			}

			if (cancelled) return;

			try {
				const saved = localStorage.getItem(
					RANDOM_PROGRESS_KEY
				);

				if (saved) {
					const progress = JSON.parse(saved) as Partial<RandomProgress>;

					randomEnabled = progress.enabled === true;

					randomOrder = Array.isArray(progress.order)
						? progress.order.filter(
								(id): id is number =>
									Number.isInteger(id)
							)
						: [];

					randomSeenIds = Array.isArray(progress.seen)
						? progress.seen.filter(
								(id): id is number =>
									Number.isInteger(id)
							)
						: [];
				}
			} catch (error) {
				console.error(
					'Could not restore random browsing progress:',
					error
				);
			}

			reconcileRandomProgress();

			randomReady = true;
		};

		void initialize();

		return () => {
			cancelled = true;

			window.removeEventListener('pagehide', commitPendingSeen);
			window.removeEventListener('beforeunload', commitPendingSeen);

			// Also commit when Svelte navigates away from this route.
			commitPendingSeen();
		};
	});

	async function sendToDiscord() {
		if (actionBusy) return;

		actionBusy = true;
		actionMessage = 'Starting Discord workflow...';

		try {
			const success = await triggerDiscordSend();

			actionMessage = success
				? 'Discord workflow started. Check GitHub Actions for its progress.'
				: 'Discord workflow was not started.';
		} catch (error) {
			console.error(error);
			actionMessage = 'Could not start the Discord workflow.';
		} finally {
			actionBusy = false;
		}
	}

	async function syncAllFavourites() {
		if (actionBusy) return;

		if (favouritePostsStore.posts.length === 0) {
			actionMessage = 'There are no local favourites to sync.';
			return;
		}

		actionBusy = true;

		let successCount = 0;
		let failedCount = 0;

		try {
			for (const post of favouritePostsStore.posts) {
				actionMessage = `Syncing post ${post.id}...`;

				const success = await syncFavouriteWithGitHub(
					'add',
					post
				);

				if (success) {
					successCount++;
				} else {
					failedCount++;
				}
			}

			actionMessage =
				`Sync requests submitted: ${successCount} successful, ` +
				`${failedCount} failed. GitHub Actions will process them.`;
		} catch (error) {
			console.error(error);
			actionMessage = 'The favourites sync encountered an error.';
		} finally {
			actionBusy = false;
		}
	}
</script>

<svelte:head>
	<title>kurosearch - Favourites</title>
	<meta name="description" content="Your favourite posts." />
</svelte:head>

<PageGeneric title="Favourites">
	<Preference title="Info" description={message}></Preference>

	<Preference
		title="Quick Actions"
		description="Quickly sync your favourites or send your queued posts to Discord."
	>
		<div class="quick-actions">
			<button
				class="quick-button discord-button"
				onclick={sendToDiscord}
				disabled={actionBusy}
			>
				<span class="button-title">Send to Discord now</span>
				<span class="button-description">
					Send queued favourites to your Discord channel.
				</span>
			</button>

			<button
				class="quick-button sync-button"
				onclick={syncAllFavourites}
				disabled={actionBusy}
			>
				<span class="button-title">Sync favourites to GitHub</span>
				<span class="button-description">
					Upload your local favourites to the GitHub queue.
				</span>
			</button>
		</div>

		{#if actionMessage}
			<p class="action-message" aria-live="polite">
				{actionMessage}
			</p>
		{/if}
	</Preference>

	<Preference
		title="Random Browse"
		description="Browse your favourites in a random order. Viewed posts stay visible until you leave this page."
	>
		<div class="random-controls">
			<button
				class="random-toggle"
				class:active={randomEnabled}
				type="button"
				aria-pressed={randomEnabled}
				disabled={!randomReady || favouritePostsStore.posts.length === 0}
				onclick={toggleRandomMode}
			>
				<span class="random-indicator"></span>
				{randomEnabled ? 'Random Mode: ON' : 'Random Mode: OFF'}
			</button>

			<button
				class="reset-button"
				type="button"
				disabled={!randomReady || favouritePostsStore.posts.length === 0}
				onclick={resetRandomProgress}
			>
				Reset Random Progress
			</button>
		</div>

		<p class="random-progress" aria-live="polite">
			{#if !randomReady}
				Loading random browsing progress...
			{:else if randomEnabled && randomRemaining === 0 && favouritePostsStore.posts.length > 0}
				You've seen all {favouritePostsStore.posts.length} favourites in this random cycle. Reset progress to see them again.
			{:else}
				{randomSeenCount} of {favouritePostsStore.posts.length} favourites viewed or previously seen in this random cycle.
				{#if randomEnabled}
					{randomRemaining} remaining in this visit.
					{#if pendingSeenIds.length > 0}
						{pendingSeenIds.length} will be marked seen when you leave this page.
					{/if}
				{/if}
			{/if}
		</p>
	</Preference>

	<Preference
		title="Discord & GitHub"
		description="Manage your saved favourites and send your queue to Discord."
	>
		<div class="actions">
			<button onclick={sendToDiscord} disabled={actionBusy}>
				Send to Discord now
			</button>

			<button onclick={syncAllFavourites} disabled={actionBusy}>
				Sync favourites to GitHub
			</button>
		</div>
	</Preference>

	{#if favouritePostsStore.posts.length > 0}
		<Preference
			title="Tags"
			description="Browse tags that appear on your favourite posts."
		>
			<div class="row">
				<label>
					Filter Tags
					<Select
						options={TAG_FILTER_OPTIONS}
						bind:value={tagFilter}
						id="fav-tag-filter"
					/>
				</label>

				<label>
					Order Tags
					<Select
						options={TAG_SORT_OPTIONS}
						bind:value={tagSort}
						id="fav-tag-order"
					/>
				</label>

				<label>
					Limit Tags
					<Select
						options={TAG_LIMIT_OPTIONS}
						bind:value={tagLimit}
						id="fav-tag-limit"
					/>
				</label>

				{#if tagSort === 'ratio'}
					<div class="entry">
						Ratio
						<math>
							<mi>ratio</mi>
							<mo>=</mo>
							<mfrac>
								<mi>Nr favourites with tag</mi>
								<mi>Nr posts with tag</mi>
							</mfrac>
						</math>
					</div>
				{/if}
			</div>

			<ol class="tags">
				{#each favouriteTags as tag}
					{@const active = activeTags.value.some(
						(t) => t.name === tag.name
					)}

					<SimpleTag
						{tag}
						{active}
						onclick={() => {
							if (active) {
								removeByName(activeTags.value, tag.name);
							} else {
								addOrReplace(activeTags.value, {
									...tag,
									modifier: '+'
								});
							}
						}}
						topLevel
					/>
				{/each}
			</ol>
		</Preference>

		<Preference
			title="Posts"
			description={randomEnabled
				? 'Your favourites appear in random order. Viewed posts remain visible until you leave this page.'
				: 'All your favourite posts are listed below in their original order.'}
		>
			{#if randomEnabled && randomRemaining === 0}
				<div class="random-complete">
					<strong>Random cycle complete!</strong>
					<p>You've viewed every favourite in this cycle.</p>
					<button
						type="button"
						class="reset-button"
						onclick={resetRandomProgress}
					>
						Show this random cycle again
					</button>
				</div>
			{:else}
				<ol class="single-column">
					{#each displayedPosts as post (post.id)}
						<li
							use:trackRandomSeen={{
								id: post.id,
								enabled: randomEnabled
							}}
						>
							<SingleColumnPost
								{post}
								onfullscreen={() => {}}
							/>
						</li>
					{/each}
				</ol>
			{/if}
		</Preference>
	{/if}
</PageGeneric>

<style>
	.quick-actions {
		display: grid;
		grid-template-columns: repeat(
			auto-fit,
			minmax(min(100%, 260px), 1fr)
		);
		gap: var(--grid-gap);
	}

	.quick-button {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		justify-content: center;
		gap: 0.5rem;
		min-height: 100px;
		padding: 1.1rem 1.25rem;
		border: 2px solid var(--background-2);
		border-radius: var(--border-radius-small);
		background: var(--background-2);
		color: var(--text);
		text-align: left;
		cursor: pointer;
		transition:
			filter 0.15s ease,
			transform 0.15s ease;
	}

	.quick-button:hover:not(:disabled) {
		filter: brightness(1.12);
		transform: translateY(-2px);
	}

	.quick-button:focus-visible {
		outline: 3px solid var(--text-highlight);
		outline-offset: 3px;
	}

	.discord-button {
		border-color: var(--text-highlight);
	}

	.sync-button {
		border-color: var(--background-2);
	}

	.button-title {
		font-size: 1.1rem;
		font-weight: 700;
	}

	.button-description {
		font-size: 0.9rem;
		opacity: 0.8;
	}

	.quick-button:disabled {
		opacity: 0.5;
		cursor: wait;
		transform: none;
	}

	.random-controls {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--grid-gap);
		width: 100%;
	}

	.random-toggle,
	.reset-button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 9px;
		min-height: 44px;
		padding: 10px 14px;
		border: 1px solid var(--background-2);
		border-radius: var(--border-radius-small);
		background: var(--background-2);
		color: var(--text);
		font-weight: 600;
		cursor: pointer;
	}

	.random-toggle.active {
		border-color: var(--text-highlight);
	}

	.random-indicator {
		width: 10px;
		height: 10px;
		border-radius: 50%;
		background: var(--text-highlight);
		opacity: 0.4;
	}

	.random-toggle.active .random-indicator {
		opacity: 1;
	}

	.reset-button {
		background: transparent;
	}

	.random-toggle:disabled,
	.reset-button:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}

	.random-progress {
		margin: 0;
		font-size: var(--text-size-small);
		opacity: 0.8;
		line-height: 1.5;
	}

	.random-complete {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: var(--small-gap);
		padding: 14px;
		border: 1px solid var(--background-2);
		border-radius: var(--border-radius-small);
	}

	.random-complete p {
		margin: 0;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--grid-gap);
	}

	.actions button {
		padding: 0.65rem 1rem;
		border: 1px solid var(--background-2);
		border-radius: var(--border-radius-small);
		background: var(--background-2);
		color: var(--text);
		cursor: pointer;
	}

	.actions button:disabled {
		opacity: 0.5;
		cursor: wait;
	}

	.action-message {
		margin-block-start: var(--small-gap);
		color: var(--text-highlight);
	}

	.tags {
		margin-block-start: var(--small-gap);
		display: flex;
		flex-wrap: wrap;
		gap: var(--small-gap);
	}

	.single-column {
		width: 100%;
		display: flex;
		flex-direction: column;
		gap: var(--grid-gap);
		padding: 0;
		margin: 0;
		list-style: none;
	}

	.single-column li {
		width: 100%;
		min-width: 0;
		container-type: inline-size;
	}

	label,
	.entry {
		color: var(--text-highlight);
		display: inline-flex;
		flex-direction: column;
		gap: var(--small-gap);
	}

	.row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--grid-gap);
	}

	math {
		color: var(--text);
	}
</style>
