
<script lang="ts">
	import { onMount } from 'svelte';
	import SingleColumnPost from '#lib/components/kurosearch/post/SingleColumnPost.svelte';
	import FullscreenPost from '#lib/components/kurosearch/post-fullscreen/FullscreenPost.svelte';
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

	// Post filters
	let minScore = $state('');
	let maxScore = $state('');
	let minPostId = $state('');
	let maxPostId = $state('');
	let ratingFilter = $state('all');
	let includeTags = $state('');
	let excludeTags = $state('');
	let postLimit = $state('25');

	let actionBusy = $state(false);
	let actionMessage = $state('');

	let randomReady = $state(false);
	let randomEnabled = $state(false);
	let randomOrder = $state<number[]>([]);
	let randomSeenIds = $state<number[]>([]);
	let pendingSeenIds = $state<number[]>([]);

	// Favourites fullscreen viewer
	let fullscreenOpen = $state(false);
	let fullscreenIndex = $state(0);
	let fullscreenStartAt = $state<number | undefined>(undefined);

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

	function parseTagList(value: string): string[] {
		return value
			.split(/[,\n]/)
			.map((tag) => tag.trim().toLowerCase())
			.filter(Boolean);
	}

	function numberOrNull(value: string): number | null {
		if (value.trim() === '') return null;

		const number = Number(value);

		return Number.isFinite(number) ? number : null;
	}

	const filteredPosts = $derived.by(() => {
		const minimumScore = numberOrNull(minScore);
		const maximumScore = numberOrNull(maxScore);
		const minimumId = numberOrNull(minPostId);
		const maximumId = numberOrNull(maxPostId);

		const requiredTags = parseTagList(includeTags);
		const blockedTags = parseTagList(excludeTags);

		return favouritePostsStore.posts.filter((post) => {
			if (minimumScore !== null && post.score < minimumScore) return false;
			if (maximumScore !== null && post.score > maximumScore) return false;

			if (minimumId !== null && post.id < minimumId) return false;
			if (maximumId !== null && post.id > maximumId) return false;

			if (ratingFilter !== 'all' && post.rating !== ratingFilter) {
				return false;
			}

			const postTagNames = post.tags.map((tag) =>
				tag.name.toLowerCase()
			);

			if (!requiredTags.every((tag) => postTagNames.includes(tag))) {
				return false;
			}

			if (blockedTags.some((tag) => postTagNames.includes(tag))) {
				return false;
			}

			return true;
		});
	});

	const filteredIds = $derived(
		new Set(filteredPosts.map((post) => post.id))
	);

	const displayedPosts = $derived.by(() => {
		const postsById = new Map(
			filteredPosts.map((post) => [post.id, post])
		);

		let orderedPosts: kurosearch.Post[];

		if (randomEnabled) {
			orderedPosts = randomOrder
				.filter((id) => filteredIds.has(id))
				.filter((id) => !randomSeenIds.includes(id))
				.map((id) => postsById.get(id))
				.filter((post): post is kurosearch.Post => post !== undefined);
		} else {
			orderedPosts = filteredPosts;
		}

		if (postLimit === 'all') {
			return orderedPosts;
		}

		return orderedPosts.slice(0, Number(postLimit));
	});

	const randomRemaining = $derived(
		randomEnabled
			? filteredPosts.filter(
					(post) => !randomSeenIds.includes(post.id)
				).length
			: filteredPosts.length
	);

	const randomSeenCount = $derived(
		new Set([...randomSeenIds, ...pendingSeenIds]).size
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

	function shuffleRemaining() {
		if (!randomReady) return;

		const remainingIds = filteredPosts
			.map((post) => post.id)
			.filter((id) => !randomSeenIds.includes(id));

		const alreadySeenIds = randomOrder.filter(
			(id) => randomSeenIds.includes(id)
		);

		randomOrder = [
			...alreadySeenIds,
			...shuffleIds(remainingIds)
		];

		randomEnabled = true;

		saveRandomProgress();

		actionMessage = 'Remaining filtered favourites shuffled!';
	}

	function resetRandomProgress() {
		if (!randomReady) return;

		randomSeenIds = [];
		pendingSeenIds = [];

		reconcileRandomProgress();

		saveRandomProgress();

		actionMessage = 'Random browsing progress has been reset.';
	}

	function resetFilters() {
		minScore = '';
		maxScore = '';
		minPostId = '';
		maxPostId = '';
		ratingFilter = 'all';
		includeTags = '';
		excludeTags = '';
		postLimit = '25';

		actionMessage = 'All post filters have been reset.';
	}

	function markRandomPostPending(postId: number) {
		if (
			!randomEnabled ||
			randomSeenIds.includes(postId) ||
			pendingSeenIds.includes(postId)
		) {
			return;
		}

		pendingSeenIds = [...pendingSeenIds, postId];
	}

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
			{ threshold: [0, 0.3] }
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

	// Open the fullscreen viewer at the post's position in displayedPosts.
	function openFullscreen(index: number, currentTime?: number) {
		if (index < 0 || index >= displayedPosts.length) return;

		fullscreenIndex = index;
		fullscreenStartAt = currentTime;
		fullscreenOpen = true;
	}

	// FullscreenPost reports the final index when it closes.
	function closeFullscreen(index: number) {
		fullscreenIndex = index;
		fullscreenOpen = false;
		fullscreenStartAt = undefined;
	}

	onMount(() => {
		let cancelled = false;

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
				const saved = localStorage.getItem(RANDOM_PROGRESS_KEY);

				if (saved) {
					const progress = JSON.parse(saved) as Partial<RandomProgress>;

					randomEnabled = progress.enabled === true;

					randomOrder = Array.isArray(progress.order)
						? progress.order.filter(
								(id): id is number => Number.isInteger(id)
							)
						: [];

					randomSeenIds = Array.isArray(progress.seen)
						? progress.seen.filter(
								(id): id is number => Number.isInteger(id)
							)
						: [];
				}
			} catch (error) {
				console.error('Could not restore random browsing progress:', error);
			}

			reconcileRandomProgress();

			randomReady = true;
		};

		void initialize();

		return () => {
			cancelled = true;

			window.removeEventListener('pagehide', commitPendingSeen);
			window.removeEventListener('beforeunload', commitPendingSeen);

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

				const success = await syncFavouriteWithGitHub('add', post);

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

	{#if favouritePostsStore.posts.length > 0}
		<Preference
			title="Post Filters"
			description="Customize which favourite posts appear in your gallery."
		>
			<div class="filter-grid">
				<label class="filter-field">
					Minimum Score
					<input type="number" bind:value={minScore} placeholder="Any score" />
				</label>

				<label class="filter-field">
					Maximum Score
					<input type="number" bind:value={maxScore} placeholder="Any score" />
				</label>

				<label class="filter-field">
					Minimum Post ID
					<input type="number" bind:value={minPostId} placeholder="Any ID" />
				</label>

				<label class="filter-field">
					Maximum Post ID
					<input type="number" bind:value={maxPostId} placeholder="Any ID" />
				</label>

				<label class="filter-field">
					Rating
					<select bind:value={ratingFilter}>
						<option value="all">All Ratings</option>
						<option value="safe">Safe</option>
						<option value="questionable">Questionable</option>
						<option value="explicit">Explicit</option>
					</select>
				</label>

				<label class="filter-field">
					Posts to Display
					<select bind:value={postLimit}>
						<option value="10">10 Posts</option>
						<option value="25">25 Posts</option>
						<option value="50">50 Posts</option>
						<option value="100">100 Posts</option>
						<option value="all">All Posts</option>
					</select>
				</label>

				<label class="filter-field full-width">
					Include Tags
					<input
						type="text"
						bind:value={includeTags}
						placeholder="example: blue_hair, smile"
					/>
					<span class="field-help">
						A post must contain every listed tag. Separate tags with commas.
					</span>
				</label>

				<label class="filter-field full-width">
					Exclude Tags
					<input
						type="text"
						bind:value={excludeTags}
						placeholder="example: gore, watermark"
					/>
					<span class="field-help">
						A post containing any listed tag will be hidden.
					</span>
				</label>
			</div>

			<div class="filter-actions">
				<button type="button" class="reset-button" onclick={resetFilters}>
					Reset Filters
				</button>
			</div>

			<p class="filter-count" aria-live="polite">
				Showing {displayedPosts.length} posts out of {filteredPosts.length}
				matching posts, from {favouritePostsStore.posts.length} total favourites.
			</p>
		</Preference>

		<Preference
			title="Random Browse"
			description="Browse your favourites in random order. Viewed posts stay visible until you leave this page."
		>
			<div class="random-controls">
				<button
					class="random-toggle"
					class:active={randomEnabled}
					type="button"
					aria-pressed={randomEnabled}
					disabled={!randomReady || filteredPosts.length === 0}
					onclick={toggleRandomMode}
				>
					<span class="random-indicator"></span>
					{randomEnabled ? 'Random Mode: ON' : 'Random Mode: OFF'}
				</button>

				<button
					class="reset-button"
					type="button"
					disabled={!randomReady || filteredPosts.length === 0}
					onclick={shuffleRemaining}
				>
					Shuffle Remaining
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
				{:else if randomEnabled && randomRemaining === 0 && filteredPosts.length > 0}
					You've seen all matching favourites in this random cycle. Reset progress to see them again.
				{:else}
					{randomSeenCount} of {favouritePostsStore.posts.length} favourites viewed or previously seen in this random cycle.
					{#if randomEnabled}
						{randomRemaining} matching posts remaining.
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
				? 'Your matching favourites appear in random order. Viewed posts remain visible until you leave this page.'
				: 'Your matching favourites appear below.'}
		>
			{#if randomEnabled && randomRemaining === 0 && filteredPosts.length > 0}
				<div class="random-complete">
					<strong>Random cycle complete!</strong>
					<p>You've viewed every matching favourite in this cycle.</p>
					<button
						type="button"
						class="reset-button"
						onclick={resetRandomProgress}
					>
						Show this random cycle again
					</button>
				</div>
			{:else if displayedPosts.length === 0}
				<p>No posts match your current filters.</p>
			{:else}
				<ol class="single-column">
					{#each displayedPosts as post, i (post.id)}
						<li
							use:trackRandomSeen={{
								id: post.id,
								enabled: randomEnabled
							}}
						>
							<SingleColumnPost
								{post}
								onfullscreen={(currentTime) =>
									openFullscreen(i, currentTime)}
							/>
						</li>
					{/each}
				</ol>
			{/if}
		</Preference>
	{/if}

	{#if fullscreenOpen && displayedPosts.length > 0}
		<FullscreenPost
			index={Math.min(fullscreenIndex, displayedPosts.length - 1)}
			onendreached={() => {}}
			onclose={closeFullscreen}
			startAt={fullscreenStartAt}
			posts={displayedPosts}
		/>
	{/if}
</PageGeneric>

<style>
	.quick-actions {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr));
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
		transition: filter 0.15s ease, transform 0.15s ease;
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

	.filter-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 190px), 1fr));
		gap: var(--grid-gap);
		width: 100%;
	}

	.filter-field {
		display: flex;
		flex-direction: column;
		gap: 7px;
		min-width: 0;
		color: var(--text-highlight);
		font-weight: 600;
	}

	.filter-field input,
	.filter-field select {
		box-sizing: border-box;
		width: 100%;
		min-height: 44px;
		padding: 9px 11px;
		border: 1px solid var(--background-2);
		border-radius: var(--border-radius-small);
		background: var(--background-2);
		color: var(--text);
		font: inherit;
	}

	.filter-field input:focus-visible,
	.filter-field select:focus-visible {
		outline: 2px solid var(--text-highlight);
		outline-offset: 2px;
	}

	.full-width {
		grid-column: 1 / -1;
	}

	.field-help {
		font-size: var(--text-size-small);
		font-weight: normal;
		opacity: 0.7;
	}

	.filter-actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--grid-gap);
		margin-top: var(--grid-gap);
	}

	.filter-count {
		margin: var(--grid-gap) 0 0;
		font-size: var(--text-size-small);
		opacity: 0.8;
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
		min-height: 44px;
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

	.row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--grid-gap);
	}

	.row label,
	.entry {
		color: var(--text-highlight);
		display: inline-flex;
		flex-direction: column;
		gap: var(--small-gap);
	}

	math {
		color: var(--text);
	}
</style>
