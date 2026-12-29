
<script lang="ts">
	import { onMount } from 'svelte';
	import SingleColumnPost from '#lib/components/kurosearch/post/SingleColumnPost.svelte';
	import FullscreenPost from '#lib/components/kurosearch/post-fullscreen/FullscreenPost.svelte';
	import SimpleTag from '#lib/components/kurosearch/tag-simple/SimpleTag.svelte';
	import PageGeneric from '#lib/components/pure/page-generic/PageGeneric.svelte';
	import { favouritePostsStore } from '#lib/store/favourite-posts.state.svelte';

	import {
		triggerDiscordSend,
		syncFavouriteWithGitHub
	} from '#lib/github-favourites';

	type PostSort =
		| 'newest'
		| 'oldest'
		| 'score-high'
		| 'score-low'
		| 'recently-favourited';

	type RandomProgress = {
		version: 1;
		enabled: boolean;
		order: number[];
		seen: number[];
	};

	type SelectedTag = {
		name: string;
		type: kurosearch.TagType;
	};

	const RANDOM_PROGRESS_KEY = 'kurosearch_favourites_random_progress_v1';

	let selectedFavouriteTag = $state<SelectedTag | null>(null);
	let expandedTagPostIds = $state<number[]>([]);

	let postSort = $state<PostSort>('newest');
	let minScore = $state('');
	let maxScore = $state('');
	let ratingFilter = $state('all');
	let postLimit = $state('25');

	let actionBusy = $state(false);
	let actionMessage = $state('');

	let randomReady = $state(false);
	let randomEnabled = $state(false);
	let randomOrder = $state<number[]>([]);
	let randomSeenIds = $state<number[]>([]);
	let pendingSeenIds = $state<number[]>([]);

	let fullscreenOpen = $state(false);
	let fullscreenIndex = $state(0);
	let fullscreenStartAt = $state<number | undefined>(undefined);

	let message = $derived.by(() => {
		const count = favouritePostsStore.posts.length;

		if (count === 0) return 'No favourites saved yet.';
		if (count === 1) return '1 favourite saved.';
		return `${count} favourites saved.`;
	});

	// Only accept complete, safe integer values.
	// Empty input means no score limit.
	function numberOrNull(value: string): number | null {
		const trimmed = value.trim();

		if (trimmed === '') return null;
		if (!/^-?\d+$/.test(trimmed)) return null;

		const number = Number(trimmed);

		return Number.isSafeInteger(number) ? number : null;
	}

	const minimumScore = $derived(numberOrNull(minScore));
	const maximumScore = $derived(numberOrNull(maxScore));

	const scoreInputInvalid = $derived(
		(minScore.trim() !== '' && minimumScore === null) ||
		(maxScore.trim() !== '' && maximumScore === null)
	);

	const scoreRangeInvalid = $derived(
		minimumScore !== null &&
		maximumScore !== null &&
		minimumScore > maximumScore
	);

	const scoreFilterMessage = $derived.by(() => {
		if (scoreInputInvalid) {
			return 'Enter a valid whole number for each score limit.';
		}

		if (scoreRangeInvalid) {
			return 'Minimum score cannot be greater than maximum score.';
		}

		return '';
	});

	function getPostScore(post: kurosearch.Post): number {
		const score = post.score;
		return typeof score === 'number' && Number.isFinite(score)
			? score
			: 0;
	}

	function getSavedTime(post: kurosearch.Post): number {
		const indexedAt = (
			post as kurosearch.Post & { indexedAt?: Date | string }
		).indexedAt;

		if (!indexedAt) return 0;

		const timestamp = new Date(indexedAt).getTime();
		return Number.isFinite(timestamp) ? timestamp : 0;
	}

	function getUniquePostTags(post: kurosearch.Post): kurosearch.Tag[] {
		if (!Array.isArray(post.tags)) return [];

		const seen = new Set<string>();
		const result: kurosearch.Tag[] = [];

		for (const tag of post.tags) {
			if (
				!tag ||
				typeof tag.name !== 'string' ||
				typeof tag.type !== 'string'
			) {
				continue;
			}

			const name = tag.name.trim();
			if (!name) continue;

			const key = `${tag.type}:${name.toLowerCase()}`;

			if (seen.has(key)) continue;

			seen.add(key);
			result.push(tag);
		}

		return result;
	}

	function postHasSelectedTag(post: kurosearch.Post): boolean {
		if (!selectedFavouriteTag) return true;

		if (!Array.isArray(post.tags)) return false;

		return post.tags.some(
			(tag) =>
				tag &&
				tag.type === selectedFavouriteTag?.type &&
				typeof tag.name === 'string' &&
				tag.name.toLowerCase() ===
					selectedFavouriteTag?.name.toLowerCase()
		);
	}

	function toggleFavouriteTag(tag: kurosearch.Tag) {
		const isAlreadySelected =
			selectedFavouriteTag?.type === tag.type &&
			selectedFavouriteTag.name.toLowerCase() ===
				tag.name.toLowerCase();

		selectedFavouriteTag = isAlreadySelected
			? null
			: { name: tag.name, type: tag.type };

		// Start the newly filtered collection from its beginning.
		if (randomEnabled) {
			randomSeenIds = [];
			pendingSeenIds = [];
			reconcileRandomProgress();
		}
	}

	function clearFavouriteTag() {
		selectedFavouriteTag = null;

		if (randomEnabled) {
			randomSeenIds = [];
			pendingSeenIds = [];
			reconcileRandomProgress();
		}
	}

	function togglePostTags(postId: number) {
		expandedTagPostIds = expandedTagPostIds.includes(postId)
			? expandedTagPostIds.filter((id) => id !== postId)
			: [...expandedTagPostIds, postId];
	}

	const filteredPosts = $derived.by(() => {
		// Invalid ranges never get applied.
		if (scoreInputInvalid || scoreRangeInvalid) return [];

		return favouritePostsStore.posts.filter((post) => {
			const score = getPostScore(post);

			if (minimumScore !== null && score < minimumScore) return false;
			if (maximumScore !== null && score > maximumScore) return false;

			if (ratingFilter !== 'all' && post.rating !== ratingFilter) {
				return false;
			}

			if (!postHasSelectedTag(post)) return false;

			return true;
		});
	});

	const sortedPosts = $derived.by(() => {
		const posts = [...filteredPosts];

		switch (postSort) {
			case 'newest':
				posts.sort((a, b) => b.id - a.id);
				break;

			case 'oldest':
				posts.sort((a, b) => a.id - b.id);
				break;

			case 'score-high':
				posts.sort((a, b) => getPostScore(b) - getPostScore(a));
				break;

			case 'score-low':
				posts.sort((a, b) => getPostScore(a) - getPostScore(b));
				break;

			case 'recently-favourited':
				posts.sort((a, b) => getSavedTime(b) - getSavedTime(a));
				break;
		}

		return posts;
	});

	const displayedPosts = $derived.by(() => {
		let orderedPosts: kurosearch.Post[];

		if (randomEnabled) {
			const postsById = new Map(
				sortedPosts.map((post) => [post.id, post])
			);

			orderedPosts = randomOrder
				.filter((id) => postsById.has(id))
				.filter((id) => !randomSeenIds.includes(id))
				.map((id) => postsById.get(id))
				.filter((post): post is kurosearch.Post => post !== undefined);
		} else {
			orderedPosts = sortedPosts;
		}

		if (postLimit === 'all') return orderedPosts;

		return orderedPosts.slice(0, Number(postLimit));
	});

	const randomRemaining = $derived(
		filteredPosts.filter((post) => !randomSeenIds.includes(post.id)).length
	);

	const randomSeenCount = $derived(
		new Set([...randomSeenIds, ...pendingSeenIds]).size
	);

	function shuffleIds(ids: number[]): number[] {
		const shuffled = [...ids];

		for (let i = shuffled.length - 1; i > 0; i--) {
			const j = Math.floor(Math.random() * (i + 1));
			[shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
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
		const currentIds = favouritePostsStore.posts.map((post) => post.id);
		const currentIdSet = new Set(currentIds);

		randomSeenIds = randomSeenIds.filter((id) => currentIdSet.has(id));
		randomOrder = randomOrder.filter((id) => currentIdSet.has(id));

		const existingIds = new Set(randomOrder);
		const newIds = currentIds.filter((id) => !existingIds.has(id));

		randomOrder = [...randomOrder, ...shuffleIds(newIds)];
		pendingSeenIds = pendingSeenIds.filter((id) => currentIdSet.has(id));

		saveRandomProgress();
	}

	function toggleRandomMode() {
		if (!randomReady || filteredPosts.length === 0) return;

		reconcileRandomProgress();
		randomEnabled = !randomEnabled;
		saveRandomProgress();
	}

	function shuffleRemaining() {
		if (!randomReady) return;

		const remainingIds = sortedPosts
			.map((post) => post.id)
			.filter((id) => !randomSeenIds.includes(id));

		const alreadySeenIds = randomOrder.filter((id) =>
			randomSeenIds.includes(id)
		);

		randomOrder = [...alreadySeenIds, ...shuffleIds(remainingIds)];
		randomEnabled = true;

		saveRandomProgress();
		actionMessage = 'Remaining favourites shuffled.';
	}

	function resetRandomProgress() {
		if (!randomReady) return;

		randomSeenIds = [];
		pendingSeenIds = [];

		reconcileRandomProgress();
		saveRandomProgress();

		actionMessage = 'Random browsing progress reset.';
	}

	function resetFilters() {
		selectedFavouriteTag = null;
		expandedTagPostIds = [];
		minScore = '';
		maxScore = '';
		ratingFilter = 'all';
		postLimit = '25';
		postSort = 'newest';

		if (randomEnabled) {
			randomSeenIds = [];
			pendingSeenIds = [];
			reconcileRandomProgress();
		}

		actionMessage = 'Filters reset.';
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

	function openFullscreen(index: number, currentTime?: number) {
		if (index < 0 || index >= displayedPosts.length) return;

		fullscreenIndex = index;
		fullscreenStartAt = currentTime;
		fullscreenOpen = true;
	}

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
				? 'Discord workflow started. Check GitHub Actions for progress.'
				: 'Discord workflow could not be started.';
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
				`Sync submitted: ${successCount} successful, ` +
				`${failedCount} failed.`;
		} catch (error) {
			console.error(error);
			actionMessage = 'The favourites sync encountered an error.';
		} finally {
			actionBusy = false;
		}
	}
</script>

<svelte:head>
	<title>Favourites - Kurosearch</title>
	<meta name="description" content="Browse and manage your favourite posts." />
</svelte:head>

<PageGeneric title="Favourites">
	<div class="favourites-page">
		<header class="page-summary">
			<div>
				<p class="eyebrow">YOUR COLLECTION</p>
				<h2>{message}</h2>
			</div>
			<span class="count">{favouritePostsStore.posts.length}</span>
		</header>

		{#if favouritePostsStore.posts.length > 0}
			<section class="toolbar" aria-label="Favourite actions">
				<button
					type="button"
					class="action-button primary"
					onclick={sendToDiscord}
					disabled={actionBusy}
				>
					Send to Discord
				</button>

				<button
					type="button"
					class="action-button"
					onclick={syncAllFavourites}
					disabled={actionBusy}
				>
					Sync to GitHub
				</button>
			</section>

			{#if actionMessage}
				<p class="status-message" aria-live="polite">{actionMessage}</p>
			{/if}

			<section class="panel">
				<div class="section-heading">
					<div>
						<h3>Browse favourites</h3>
						<p>Sort and narrow down your collection.</p>
					</div>
					<button type="button" class="text-button" onclick={resetFilters}>
						Reset
					</button>
				</div>

				<div class="control-grid">
					<label>
						<span>Sort posts</span>
						<select bind:value={postSort}>
							<option value="newest">Newest first</option>
							<option value="oldest">Oldest first</option>
							<option value="score-high">Like score: highest first</option>
							<option value="score-low">Like score: lowest first</option>
							<option value="recently-favourited">Recently favourited</option>
						</select>
					</label>

					<label>
						<span>Rating</span>
						<select bind:value={ratingFilter}>
							<option value="all">All ratings</option>
							<option value="safe">Safe</option>
							<option value="questionable">Questionable</option>
							<option value="explicit">Explicit</option>
						</select>
					</label>

					<label>
						<span>Minimum score</span>
						<input
							type="text"
							inputmode="numeric"
							autocomplete="off"
							bind:value={minScore}
							placeholder="Any"
							aria-invalid={minScore.trim() !== '' && minimumScore === null}
						/>
					</label>

					<label>
						<span>Maximum score</span>
						<input
							type="text"
							inputmode="numeric"
							autocomplete="off"
							bind:value={maxScore}
							placeholder="Any"
							aria-invalid={maxScore.trim() !== '' && maximumScore === null}
						/>
					</label>

					<label>
						<span>Posts to display</span>
						<select bind:value={postLimit}>
							<option value="10">10 posts</option>
							<option value="25">25 posts</option>
							<option value="50">50 posts</option>
							<option value="100">100 posts</option>
							<option value="all">All posts</option>
						</select>
					</label>
				</div>

				{#if scoreFilterMessage}
					<p class="score-error" role="alert">{scoreFilterMessage}</p>
				{/if}

				<p class="result-count">
					Showing {displayedPosts.length} of {filteredPosts.length}
					matching posts · {favouritePostsStore.posts.length} total favourites
				</p>
			</section>

			<section class="panel random-panel">
				<div class="section-heading">
					<div>
						<h3>Random browsing</h3>
						<p>Explore your collection in a shuffled order.</p>
					</div>
					<button
						type="button"
						class:enabled={randomEnabled}
						class="random-toggle"
						disabled={!randomReady || filteredPosts.length === 0}
						aria-pressed={randomEnabled}
						onclick={toggleRandomMode}
					>
						{randomEnabled ? 'Random ON' : 'Random OFF'}
					</button>
				</div>

				<div class="random-actions">
					<button
						type="button"
						class="text-button"
						disabled={!randomReady || filteredPosts.length === 0}
						onclick={shuffleRemaining}
					>
						Shuffle remaining
					</button>

					<button
						type="button"
						class="text-button"
						disabled={!randomReady || favouritePostsStore.posts.length === 0}
						onclick={resetRandomProgress}
					>
						Reset progress
					</button>
				</div>

				<p class="result-count" aria-live="polite">
					{#if !randomReady}
						Loading random progress...
					{:else}
						{randomSeenCount} of {favouritePostsStore.posts.length} favourites viewed.
						{#if randomEnabled}
							{randomRemaining} matching posts remaining.
						{/if}
					{/if}
				</p>
			</section>

			{#if selectedFavouriteTag}
				<section class="active-filter">
					<div>
						<span class="active-filter-label">FILTERING BY TAG</span>
						<strong>{selectedFavouriteTag.name}</strong>
					</div>
					<button type="button" class="text-button" onclick={clearFavouriteTag}>
						Clear filter
					</button>
				</section>
			{/if}

			<section class="posts-section">
				<div class="section-heading posts-heading">
					<div>
						<h3>Favourite posts</h3>
						<p>
							{#if randomEnabled}
								Your shuffled favourites.
							{:else}
								Your collection, in the selected order.
							{/if}
						</p>
					</div>
					<span class="post-total">{displayedPosts.length} shown</span>
				</div>

				{#if randomEnabled && randomRemaining === 0 && filteredPosts.length > 0}
					<div class="empty-state">
						<h3>You've reached the end!</h3>
						<p>You've viewed all matching favourites in this random cycle.</p>
						<button
							type="button"
							class="action-button primary"
							onclick={resetRandomProgress}
						>
							Start the cycle again
						</button>
					</div>
				{:else if displayedPosts.length === 0}
					<div class="empty-state">
						<h3>No matching posts</h3>
						<p>Try changing your filters or clearing the selected tag.</p>
					</div>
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
									onfullscreen={(currentTime) => openFullscreen(i, currentTime)}
								/>

								<div class="post-tags">
									<button
										type="button"
										class="post-tags-toggle"
										aria-expanded={expandedTagPostIds.includes(post.id)}
										onclick={() => togglePostTags(post.id)}
									>
										<span class="tags-toggle-left">
											<span class="tags-arrow">
												{expandedTagPostIds.includes(post.id) ? '⌃' : '⌄'}
											</span>
											<span>Tags</span>
											<span class="tags-total">
												{getUniquePostTags(post).length}
											</span>
										</span>

										<span class="tags-toggle-hint">
											{expandedTagPostIds.includes(post.id)
												? 'Hide tags'
												: 'Show tags'}
										</span>
									</button>

									{#if expandedTagPostIds.includes(post.id)}
										<div class="post-tags-content">
											{#each getUniquePostTags(post) as tag, tagIndex (`${tag.type}:${tag.name}:${tagIndex}`)}
												{@const active =
													selectedFavouriteTag?.type === tag.type &&
													selectedFavouriteTag?.name.toLowerCase() ===
														tag.name.toLowerCase()}

												<button
													type="button"
													class="post-tag-button"
													class:tag-active={active}
													aria-pressed={active}
													title={`Filter favourites by ${tag.name}`}
													onclick={() => toggleFavouriteTag(tag)}
												>
													<SimpleTag {tag} {active} topLevel />
												</button>
											{/each}

											{#if getUniquePostTags(post).length === 0}
												<p class="empty-note">No tags available for this post.</p>
											{/if}
										</div>
									{/if}
								</div>
							</li>
						{/each}
					</ol>
				{/if}
			</section>
		{:else}
			<div class="empty-state">
				<h3>Your favourites are empty</h3>
				<p>Posts you favourite will appear here.</p>
			</div>
		{/if}
	</div>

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
	.favourites-page {
		display: flex;
		flex-direction: column;
		gap: var(--grid-gap);
		width: 100%;
		min-width: 0;
	}

	.page-summary {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		padding: 1rem;
		border: 1px solid var(--background-2);
		border-radius: var(--border-radius-large);
		background: var(--background-2);
	}

	.eyebrow {
		margin: 0 0 0.3rem;
		font-size: var(--text-size-small);
		font-weight: 700;
		letter-spacing: 0.08em;
		opacity: 0.65;
	}

	.page-summary h2 {
		margin: 0;
		font-size: 1.2rem;
	}

	.count {
		display: grid;
		place-items: center;
		min-width: 2.8rem;
		height: 2.8rem;
		padding: 0 0.5rem;
		border-radius: 50%;
		background: var(--background-1);
		font-size: 1.1rem;
		font-weight: 700;
	}

	.toolbar,
	.random-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.6rem;
	}

	.action-button,
	.random-toggle {
		min-height: 44px;
		padding: 0.7rem 1rem;
		border: 1px solid var(--background-2);
		border-radius: var(--border-radius-small);
		background: var(--background-2);
		color: var(--text);
		font: inherit;
		font-weight: 600;
		cursor: pointer;
	}

	.action-button.primary {
		border-color: var(--text-highlight);
		background: var(--text-highlight);
		color: var(--background-1);
	}

	.action-button:disabled,
	.random-toggle:disabled,
	.text-button:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}

	.status-message {
		margin: 0;
		padding: 0.7rem 0.9rem;
		border-left: 3px solid var(--text-highlight);
		background: var(--background-2);
		font-size: var(--text-size-small);
	}

	.panel {
		display: flex;
		flex-direction: column;
		gap: 1rem;
		min-width: 0;
		padding: 1rem;
		border: 1px solid var(--background-2);
		border-radius: var(--border-radius-large);
	}

	.section-heading {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.8rem;
	}

	.section-heading h3 {
		margin: 0;
		font-size: 1.05rem;
	}

	.section-heading p {
		margin: 0.25rem 0 0;
		font-size: var(--text-size-small);
		opacity: 0.7;
		line-height: 1.45;
	}

	.control-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 0.8rem;
	}

	.control-grid label {
		display: flex;
		flex-direction: column;
		gap: 0.35rem;
		min-width: 0;
	}

	.control-grid label > span {
		font-size: var(--text-size-small);
		font-weight: 600;
	}

	.control-grid input,
	.control-grid select {
		box-sizing: border-box;
		width: 100%;
		min-width: 0;
		min-height: 44px;
		padding: 0.65rem 0.7rem;
		border: 1px solid var(--background-2);
		border-radius: var(--border-radius-small);
		background: var(--background-2);
		color: var(--text);
		font: inherit;
	}

	.control-grid input[aria-invalid='true'] {
		border-color: #d66;
	}

	.score-error {
		margin: 0;
		color: #d66;
		font-size: var(--text-size-small);
	}

	.result-count {
		margin: 0;
		font-size: var(--text-size-small);
		line-height: 1.5;
		opacity: 0.7;
	}

	.random-toggle {
		white-space: nowrap;
	}

	.random-toggle.enabled {
		border-color: var(--text-highlight);
		background: var(--text-highlight);
		color: var(--background-1);
	}

	.text-button {
		min-height: 40px;
		padding: 0.5rem 0.7rem;
		border: 1px solid var(--background-2);
		border-radius: var(--border-radius-small);
		background: transparent;
		color: var(--text);
		font: inherit;
		font-size: var(--text-size-small);
		cursor: pointer;
	}

	.active-filter {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.8rem;
		padding: 0.8rem 1rem;
		border: 1px solid var(--text-highlight);
		border-radius: var(--border-radius-large);
		background: var(--background-2);
	}

	.active-filter > div {
		display: flex;
		flex-direction: column;
		gap: 0.2rem;
		min-width: 0;
	}

	.active-filter-label {
		font-size: 0.68rem;
		font-weight: 700;
		letter-spacing: 0.07em;
		opacity: 0.65;
	}

	.active-filter strong {
		overflow-wrap: anywhere;
	}

	.posts-section {
		display: flex;
		flex-direction: column;
		gap: var(--grid-gap);
		min-width: 0;
	}

	.posts-heading {
		padding: 0.2rem 0.1rem;
	}

	.post-total {
		font-size: var(--text-size-small);
		opacity: 0.7;
		white-space: nowrap;
	}

	.single-column {
		display: flex;
		flex-direction: column;
		gap: var(--grid-gap);
		width: 100%;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.single-column li {
		width: 100%;
		min-width: 0;
		container-type: inline-size;
	}

	.post-tags {
		margin-top: 0.35rem;
		border: 1px solid var(--background-2);
		border-radius: var(--border-radius-small);
		overflow: hidden;
	}

	.post-tags-toggle {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.7rem;
		width: 100%;
		min-height: 42px;
		padding: 0.55rem 0.8rem;
		border: 0;
		background: var(--background-2);
		color: var(--text);
		font: inherit;
		text-align: left;
		cursor: pointer;
	}

	.tags-toggle-left {
		display: inline-flex;
		align-items: center;
		gap: 0.5rem;
		font-weight: 600;
	}

	.tags-arrow {
		display: inline-grid;
		place-items: center;
		width: 1.2rem;
		font-size: 1.15rem;
	}

	.tags-total,
	.tags-toggle-hint {
		font-size: var(--text-size-small);
		opacity: 0.65;
	}

	.post-tags-content {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		gap: 0.4rem;
		padding: 0.75rem;
	}

	.post-tag-button {
		display: inline-flex;
		align-items: center;
		max-width: 100%;
		padding: 0.15rem;
		border: 1px solid transparent;
		border-radius: var(--border-radius-small);
		background: transparent;
		color: inherit;
		font: inherit;
		cursor: pointer;
	}

	.post-tag-button.tag-active {
		border-color: var(--text-highlight);
		background: var(--background-2);
	}

	.post-tag-button:focus-visible,
	.post-tags-toggle:focus-visible {
		outline: 2px solid var(--text-highlight);
		outline-offset: 2px;
	}

	.empty-note {
		margin: 0;
		font-size: var(--text-size-small);
		opacity: 0.7;
	}

	.empty-state {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 0.5rem;
		padding: 1.2rem;
		border: 1px solid var(--background-2);
		border-radius: var(--border-radius-large);
	}

	.empty-state h3,
	.empty-state p {
		margin: 0;
	}

	.empty-state p {
		font-size: var(--text-size-small);
		opacity: 0.7;
	}

	@media (max-width: 480px) {
		.control-grid {
			grid-template-columns: 1fr 1fr;
		}

		.panel {
			padding: 0.85rem;
		}

		.active-filter {
			align-items: flex-start;
		}
	}
</style>
