
<script lang="ts">
	import { onMount } from 'svelte';
	import SingleColumnPost from '#lib/components/kurosearch/post/SingleColumnPost.svelte';
	import FullscreenPost from '#lib/components/kurosearch/post-fullscreen/FullscreenPost.svelte';
	import SimpleTag from '#lib/components/kurosearch/tag-simple/SimpleTag.svelte';
	import PageGeneric from '#lib/components/pure/page-generic/PageGeneric.svelte';
	import { favouritePostsStore } from '#lib/store/favourite-posts.state.svelte';
	import { triggerDiscordSend, syncFavouriteWithGitHub } from '#lib/github-favourites';
	import { getTagSuggestions } from '#lib/logic/api-client/ApiClient';

	type PostSort = 'newest' | 'oldest' | 'score-high' | 'score-low' | 'recently-favourited';
	type Modifier = '+' | '-' | '~';

	type RandomProgress = {
		version: 1;
		enabled: boolean;
		order: number[];
		seen: number[];
	};

	type SelectedTag = {
		name: string;
		type: kurosearch.TagType;
		modifier: Modifier;
	};

	const RANDOM_PROGRESS_KEY = 'kurosearch_favourites_random_progress_v1';

	let selectedFavouriteTags = $state<SelectedTag[]>([]);
	let expandedTagPostIds = $state<number[]>([]);

	let tagSearchTerm = $state('');
	let tagSuggestions = $state<kurosearch.Suggestion[]>([]);
	let tagSearchLoading = $state(false);
	let tagSearchError = $state('');
	let searchRequest = 0;

	let pendingTag = $state<SelectedTag | null>(null);

	let postSort = $state<PostSort>('newest');
	let ratingFilter = $state('all');
	let minimumScore = $state('any');
	let maximumScore = $state('any');
	let visiblePostCount = $state(25);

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

	function getPostScore(post: kurosearch.Post): number {
		const score = post.score;
		return typeof score === 'number' && Number.isFinite(score) ? score : 0;
	}

	function getSavedTime(post: kurosearch.Post): number {
		const indexedAt = (post as kurosearch.Post & { indexedAt?: Date | string }).indexedAt;
		if (!indexedAt) return 0;
		const timestamp = new Date(indexedAt).getTime();
		return Number.isFinite(timestamp) ? timestamp : 0;
	}

	function getUniquePostTags(post: kurosearch.Post): kurosearch.Tag[] {
		if (!Array.isArray(post.tags)) return [];

		const seen = new Set<string>();
		const result: kurosearch.Tag[] = [];

		for (const tag of post.tags) {
			if (!tag || typeof tag.name !== 'string' || typeof tag.type !== 'string') continue;

			const name = tag.name.trim();
			if (!name) continue;

			const key = `${tag.type}:${name.toLowerCase()}`;
			if (seen.has(key)) continue;

			seen.add(key);
			result.push(tag);
		}

		return result;
	}

	function postHasTag(post: kurosearch.Post, selected: SelectedTag): boolean {
		if (!Array.isArray(post.tags)) return false;

		return post.tags.some(
			(tag) =>
				tag &&
				tag.type === selected.type &&
				typeof tag.name === 'string' &&
				tag.name.toLowerCase() === selected.name.toLowerCase()
		);
	}

	function postHasSelectedTags(post: kurosearch.Post): boolean {
		const includes = selectedFavouriteTags.filter((tag) => tag.modifier === '+');
		const excludes = selectedFavouriteTags.filter((tag) => tag.modifier === '-');
		const optional = selectedFavouriteTags.filter((tag) => tag.modifier === '~');

		// Every included tag must be present.
		if (!includes.every((tag) => postHasTag(post, tag))) return false;

		// A post containing any excluded tag is rejected.
		if (excludes.some((tag) => postHasTag(post, tag))) return false;

		// Optional tags only become a filter when at least two are selected.
		// In that case, a post must contain at least one of them.
		if (optional.length >= 2 && !optional.some((tag) => postHasTag(post, tag))) {
			return false;
		}

		return true;
	}

	function resetVisibleCount() {
		visiblePostCount = 25;
	}

	function resetRandomForFilterChange() {
		resetVisibleCount();

		if (randomEnabled) {
			randomSeenIds = [];
			pendingSeenIds = [];
			reconcileRandomProgress();
		}
	}

	function requestTagModifier(tag: { name: string; type: kurosearch.TagType }) {
		const existing = selectedFavouriteTags.find(
			(item) =>
				item.type === tag.type &&
				item.name.toLowerCase() === tag.name.toLowerCase()
		);

		pendingTag = {
			name: tag.name,
			type: tag.type,
			modifier: existing?.modifier ?? '+'
		};

		tagSearchTerm = '';
		tagSuggestions = [];
		tagSearchError = '';
	}

	function applyTagModifier(modifier: Modifier) {
		if (!pendingTag) return;

		const tagToApply = {
			name: pendingTag.name,
			type: pendingTag.type,
			modifier
		};

		const exists = selectedFavouriteTags.some(
			(item) =>
				item.type === tagToApply.type &&
				item.name.toLowerCase() === tagToApply.name.toLowerCase()
		);

		if (exists) {
			selectedFavouriteTags = selectedFavouriteTags.map((item) =>
				item.type === tagToApply.type &&
				item.name.toLowerCase() === tagToApply.name.toLowerCase()
					? tagToApply
					: item
			);
		} else {
			selectedFavouriteTags = [...selectedFavouriteTags, tagToApply];
		}

		pendingTag = null;
		resetRandomForFilterChange();
	}

	function removeFavouriteTag(tag: SelectedTag) {
		selectedFavouriteTags = selectedFavouriteTags.filter(
			(item) =>
				!(
					item.type === tag.type &&
					item.name.toLowerCase() === tag.name.toLowerCase()
				)
		);

		resetRandomForFilterChange();
	}

	function getModifierLabel(modifier: Modifier): string {
		switch (modifier) {
			case '+':
				return '+ Include';
			case '-':
				return '− Exclude';
			case '~':
				return '~ Optional';
		}
	}

	function handleTagSearchKeydown(event: KeyboardEvent) {
		if (event.key === 'Enter') {
			event.preventDefault();

			if (tagSuggestions.length > 0) {
				const suggestion = tagSuggestions[0];
				requestTagModifier({
					name: suggestion.label,
					type: suggestion.type
				});
			}
		} else if (event.key === 'Escape') {
			tagSearchTerm = '';
			tagSuggestions = [];
			pendingTag = null;
		}
	}

	async function searchFavouriteTags() {
		const term = tagSearchTerm.trim();
		const request = ++searchRequest;

		if (!term) {
			tagSuggestions = [];
			tagSearchLoading = false;
			tagSearchError = '';
			return;
		}

		tagSearchLoading = true;
		tagSearchError = '';

		try {
			const suggestions = await getTagSuggestions(term);

			if (request !== searchRequest) return;

			const alreadySelected = new Set(
				selectedFavouriteTags.map(
					(tag) => `${tag.type}:${tag.name.toLowerCase()}`
				)
			);

			tagSuggestions = suggestions.filter(
				(suggestion) =>
					suggestion.type !== 'supertag' &&
					!alreadySelected.has(`${suggestion.type}:${suggestion.label.toLowerCase()}`)
			);
		} catch (error) {
			if (request !== searchRequest) return;
			console.error('Could not load tag suggestions:', error);
			tagSuggestions = [];
			tagSearchError = 'Could not load suggestions. Try again.';
		} finally {
			if (request === searchRequest) tagSearchLoading = false;
		}
	}

	const maximumAvailableScore = $derived.by(() =>
		favouritePostsStore.posts.reduce(
			(maximum, post) => Math.max(maximum, getPostScore(post)),
			0
		)
	);

	const scoreThresholds = $derived.by(() => {
		const thresholds: number[] = [];

		for (let score = 100; score <= 1000; score += 100) {
			thresholds.push(score);
		}

		let score = 1500;
		while (score <= maximumAvailableScore + 500) {
			thresholds.push(score);
			score += 500;
		}

		return thresholds;
	});

	const filteredPosts = $derived.by(() => {
		return favouritePostsStore.posts.filter((post) => {
			if (ratingFilter !== 'all' && post.rating !== ratingFilter) return false;
			if (!postHasSelectedTags(post)) return false;

			const score = getPostScore(post);

			if (minimumScore !== 'any' && score <= Number(minimumScore)) return false;
			if (maximumScore !== 'any' && score >= Number(maximumScore)) return false;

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

	const orderedPosts = $derived.by(() => {
		if (!randomEnabled) return sortedPosts;

		const postsById = new Map(sortedPosts.map((post) => [post.id, post]));

		return randomOrder
			.filter((id) => postsById.has(id))
			.filter((id) => !randomSeenIds.includes(id))
			.map((id) => postsById.get(id))
			.filter((post): post is kurosearch.Post => post !== undefined);
	});

	const displayedPosts = $derived(orderedPosts.slice(0, visiblePostCount));
	const hasMorePosts = $derived(displayedPosts.length < orderedPosts.length);

	const randomRemaining = $derived(
		filteredPosts.filter((post) => !randomSeenIds.includes(post.id)).length
	);

	const randomSeenCount = $derived(
		new Set([...randomSeenIds, ...pendingSeenIds]).size
	);

	function loadMorePosts() {
		visiblePostCount += 25;
	}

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

			localStorage.setItem(RANDOM_PROGRESS_KEY, JSON.stringify(progress));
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
		resetVisibleCount();
		saveRandomProgress();
	}

	function shuffleRemaining() {
		if (!randomReady) return;

		const remainingIds = sortedPosts
			.map((post) => post.id)
			.filter((id) => !randomSeenIds.includes(id));

		const alreadySeenIds = randomOrder.filter((id) => randomSeenIds.includes(id));

		randomOrder = [...alreadySeenIds, ...shuffleIds(remainingIds)];
		randomEnabled = true;
		resetVisibleCount();

		saveRandomProgress();
		actionMessage = 'Remaining favourites shuffled.';
	}

	function resetRandomProgress() {
		if (!randomReady) return;

		randomSeenIds = [];
		pendingSeenIds = [];

		reconcileRandomProgress();
		resetVisibleCount();
		saveRandomProgress();

		actionMessage = 'Random browsing progress reset.';
	}

	function resetFilters() {
		selectedFavouriteTags = [];
		pendingTag = null;
		tagSearchTerm = '';
		tagSuggestions = [];
		expandedTagPostIds = [];
		ratingFilter = 'all';
		minimumScore = 'any';
		maximumScore = 'any';
		postSort = 'newest';
		resetVisibleCount();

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

		for (const id of pendingSeenIds) newSeenIds.add(id);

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
			) return;

			timer = window.setTimeout(() => {
				timer = undefined;
				if (visible && current.enabled) markRandomPostPending(current.id);
			}, 500);
		}

		const observer = new IntersectionObserver(
			(entries) => {
				const entry = entries[0];
				visible = entry.isIntersecting && entry.intersectionRatio >= 0.3;

				if (visible) startTimer();
				else clearTimer();
			},
			{ threshold: [0, 0.3] }
		);

		observer.observe(node);

		return {
			update(next: { id: number; enabled: boolean }) {
				current = next;
				if (current.enabled) startTimer();
				else clearTimer();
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
						? progress.order.filter((id): id is number => Number.isInteger(id))
						: [];
					randomSeenIds = Array.isArray(progress.seen)
						? progress.seen.filter((id): id is number => Number.isInteger(id))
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

				if (success) successCount++;
				else failedCount++;
			}

			actionMessage = `Sync submitted: ${successCount} successful, ${failedCount} failed.`;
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
				<button type="button" class="action-button primary" onclick={sendToDiscord} disabled={actionBusy}>
					Send to Discord
				</button>
				<button type="button" class="action-button" onclick={syncAllFavourites} disabled={actionBusy}>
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
						<p>Search tags, combine filters and sort your collection.</p>
					</div>
					<button type="button" class="text-button" onclick={resetFilters}>Reset</button>
				</div>

				<div class="tag-search">
					<label for="favourite-tag-search">Find tags</label>
					<input
						id="favourite-tag-search"
						type="search"
						placeholder="Search tags, e.g. Naruto"
						autocomplete="off"
						bind:value={tagSearchTerm}
						oninput={searchFavouriteTags}
						onkeydown={handleTagSearchKeydown}
					/>

					{#if tagSearchLoading}
						<p class="search-hint">Searching tags...</p>
					{:else if tagSearchError}
						<p class="search-error">{tagSearchError}</p>
					{:else if tagSearchTerm.trim() && tagSuggestions.length === 0}
						<p class="search-hint">No matching tag suggestions.</p>
					{/if}

					{#if tagSuggestions.length > 0}
						<ul class="suggestion-list">
							{#each tagSuggestions as suggestion, index (`${suggestion.type}:${suggestion.label}:${index}`)}
								<li>
									<button
										type="button"
										class="suggestion-button"
										onclick={() => requestTagModifier({
											name: suggestion.label,
											type: suggestion.type
										})}
									>
										<span class="suggestion-icon">#</span>
										<span class="suggestion-name">{suggestion.label}</span>
										<span class="suggestion-count">{suggestion.count}</span>
									</button>
								</li>
							{/each}
						</ul>
					{/if}
				</div>

				{#if selectedFavouriteTags.length > 0}
					<div class="selected-tags">
						<div class="selected-tags-heading">
							<span>Selected tags</span>
							<button
								type="button"
								class="text-button"
								onclick={() => {
									selectedFavouriteTags = [];
									resetRandomForFilterChange();
								}}
							>
								Clear tags
							</button>
						</div>

						<div class="tag-chips">
							{#each selectedFavouriteTags as tag, index (`${tag.type}:${tag.name}:${index}`)}
								<div class="tag-chip">
									<button
										type="button"
										class="tag-chip-main"
										title={`Change modifier for ${tag.name}`}
										onclick={() => requestTagModifier(tag)}
									>
										<span class="chip-modifier">{tag.modifier}</span>
										<span>{tag.name}</span>
									</button>
									<button
										type="button"
										class="tag-chip-remove"
										aria-label={`Remove ${tag.name}`}
										title={`Remove ${tag.name}`}
										onclick={() => removeFavouriteTag(tag)}
									>
										×
									</button>
								</div>
							{/each}
						</div>

						<p class="search-hint">
							+ requires every included tag. − removes posts containing excluded tags.
							~ requires at least one optional tag when two or more are selected.
						</p>
					</div>
				{/if}

				<div class="control-grid">
					<label>
						<span>Sort posts</span>
						<select bind:value={postSort} onchange={resetVisibleCount}>
							<option value="newest">Newest first</option>
							<option value="oldest">Oldest first</option>
							<option value="score-high">Like score: highest first</option>
							<option value="score-low">Like score: lowest first</option>
							<option value="recently-favourited">Recently favourited</option>
						</select>
					</label>

					<label>
						<span>Rating</span>
						<select bind:value={ratingFilter} onchange={resetRandomForFilterChange}>
							<option value="all">All ratings</option>
							<option value="safe">Safe</option>
							<option value="questionable">Questionable</option>
							<option value="explicit">Explicit</option>
						</select>
					</label>

					<label>
						<span>Minimum score</span>
						<select bind:value={minimumScore} onchange={resetRandomForFilterChange}>
							<option value="any">No minimum</option>
							{#each scoreThresholds as score}
								<option value={String(score)}>{score.toLocaleString()}+</option>
							{/each}
						</select>
					</label>

					<label>
						<span>Maximum score</span>
						<select bind:value={maximumScore} onchange={resetRandomForFilterChange}>
							<option value="any">No maximum</option>
							{#each scoreThresholds as score}
								<option value={String(score)}>Below {score.toLocaleString()}</option>
							{/each}
						</select>
					</label>
				</div>

				<p class="result-count">
					Showing {displayedPosts.length} of {filteredPosts.length} matching posts
					· {favouritePostsStore.posts.length} total favourites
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
					<button type="button" class="text-button" disabled={!randomReady || filteredPosts.length === 0} onclick={shuffleRemaining}>
						Shuffle remaining
					</button>
					<button type="button" class="text-button" disabled={!randomReady || favouritePostsStore.posts.length === 0} onclick={resetRandomProgress}>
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

			<section class="posts-section">
				<div class="section-heading posts-heading">
					<div>
						<h3>Favourite posts</h3>
						<p>{randomEnabled ? 'Your shuffled favourites.' : 'Your collection, in the selected order.'}</p>
					</div>
					<span class="post-total">{displayedPosts.length} shown</span>
				</div>

				{#if randomEnabled && randomRemaining === 0 && filteredPosts.length > 0}
					<div class="empty-state">
						<h3>You've reached the end!</h3>
						<p>You've viewed all matching favourites in this random cycle.</p>
						<button type="button" class="action-button primary" onclick={resetRandomProgress}>
							Start the cycle again
						</button>
					</div>
				{:else if displayedPosts.length === 0}
					<div class="empty-state">
						<h3>No matching posts</h3>
						<p>Try changing your filters or clearing some selected tags.</p>
					</div>
				{:else}
					<ol class="single-column">
						{#each displayedPosts as post, i (post.id)}
							<li use:trackRandomSeen={{ id: post.id, enabled: randomEnabled }}>
								<SingleColumnPost
									{post}
									hideTagsTab
									onfullscreen={(currentTime) => openFullscreen(i, currentTime)}
								/>

								<div class="post-tags">
									<button
										type="button"
										class="post-tags-toggle"
										aria-expanded={expandedTagPostIds.includes(post.id)}
										onclick={() => {
											expandedTagPostIds = expandedTagPostIds.includes(post.id)
												? expandedTagPostIds.filter((id) => id !== post.id)
												: [...expandedTagPostIds, post.id];
										}}
									>
										<span class="tags-toggle-left">
											<span class="tags-arrow">{expandedTagPostIds.includes(post.id) ? '⌃' : '⌄'}</span>
											<span>Tags</span>
											<span class="tags-total">{getUniquePostTags(post).length}</span>
										</span>
										<span class="tags-toggle-hint">
											{expandedTagPostIds.includes(post.id) ? 'Hide tags' : 'Show tags'}
										</span>
									</button>

									{#if expandedTagPostIds.includes(post.id)}
										<div class="post-tags-content">
											{#each getUniquePostTags(post) as tag, tagIndex (`${tag.type}:${tag.name}:${tagIndex}`)}
												{@const active = selectedFavouriteTags.some(
													(item) =>
														item.type === tag.type &&
														item.name.toLowerCase() === tag.name.toLowerCase()
												)}
												<button
													type="button"
													class="post-tag-button"
													class:tag-active={active}
													aria-pressed={active}
													title={`${active ? 'Change' : 'Add'} filter for ${tag.name}`}
													onclick={() => requestTagModifier(tag)}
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

					{#if hasMorePosts}
						<div class="load-more">
							<p class="result-count">
								{orderedPosts.length - displayedPosts.length} more posts available
							</p>
							<button type="button" class="action-button primary" onclick={loadMorePosts}>
								Load 25 More
							</button>
						</div>
					{:else}
						<p class="end-of-list">You've reached the end of your matching favourites.</p>
					{/if}
				{/if}
			</section>
		{:else}
			<div class="empty-state">
				<h3>Your favourites are empty</h3>
				<p>Posts you favourite will appear here.</p>
			</div>
		{/if}
	</div>

	{#if pendingTag}
		<div class="modifier-overlay">
			<button
				type="button"
				class="modifier-backdrop"
				aria-label="Close tag modifier popup"
				onclick={() => (pendingTag = null)}
			></button>

			<section class="modifier-dialog" role="dialog" aria-modal="true" aria-labelledby="modifier-title">
				<div class="modifier-heading">
					<div>
						<p class="eyebrow">TAG FILTER</p>
						<h3 id="modifier-title">{pendingTag.name}</h3>
					</div>
					<button
						type="button"
						class="modifier-close"
						aria-label="Close"
						onclick={() => (pendingTag = null)}
					>
						×
					</button>
				</div>

				<p class="modifier-description">How should this tag affect your favourites?</p>

				<div class="modifier-options">
					<button type="button" class="modifier-option include" onclick={() => applyTagModifier('+')}>
						<span class="modifier-symbol">+</span>
						<span>
							<strong>Include</strong>
							<small>Every included tag must be present.</small>
						</span>
					</button>

					<button type="button" class="modifier-option exclude" onclick={() => applyTagModifier('-')}>
						<span class="modifier-symbol">−</span>
						<span>
							<strong>Exclude</strong>
							<small>Remove posts containing this tag.</small>
						</span>
					</button>

					<button type="button" class="modifier-option optional" onclick={() => applyTagModifier('~')}>
						<span class="modifier-symbol">~</span>
						<span>
							<strong>Optional</strong>
							<small>With 2+ optional tags, at least one must match.</small>
						</span>
					</button>
				</div>

				<button type="button" class="modifier-cancel" onclick={() => (pendingTag = null)}>
					Cancel
				</button>
			</section>
		</div>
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

	.tag-search {
		position: relative;
		display: flex;
		flex-direction: column;
		gap: 0.4rem;
	}

	.tag-search > label {
		font-size: var(--text-size-small);
		font-weight: 600;
	}

	.tag-search input {
		box-sizing: border-box;
		width: 100%;
		min-height: 46px;
		padding: 0.7rem 0.8rem;
		border: 1px solid var(--background-2);
		border-radius: var(--border-radius-small);
		background: var(--background-2);
		color: var(--text);
		font: inherit;
	}

	.tag-search input:focus {
		outline: 2px solid var(--text-highlight);
		outline-offset: 1px;
	}

	.suggestion-list {
		display: flex;
		flex-direction: column;
		max-height: 240px;
		overflow-y: auto;
		margin: 0;
		padding: 0;
		border: 1px solid var(--background-2);
		border-radius: var(--border-radius-small);
		list-style: none;
		background: var(--background-1);
	}

	.suggestion-button {
		display: flex;
		align-items: center;
		gap: 0.65rem;
		width: 100%;
		min-height: 42px;
		padding: 0.55rem 0.75rem;
		border: 0;
		background: transparent;
		color: var(--text);
		font: inherit;
		text-align: left;
		cursor: pointer;
	}

	.suggestion-button:hover,
	.suggestion-button:focus-visible {
		background: var(--background-2);
		outline: none;
	}

	.suggestion-icon {
		opacity: 0.6;
	}

	.suggestion-name {
		flex: 1;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.suggestion-count {
		font-size: var(--text-size-small);
		opacity: 0.65;
	}

	.search-hint,
	.search-error {
		margin: 0;
		font-size: var(--text-size-small);
		opacity: 0.7;
		line-height: 1.5;
	}

	.search-error {
		color: var(--text-highlight);
	}

	.selected-tags {
		display: flex;
		flex-direction: column;
		gap: 0.55rem;
	}

	.selected-tags-heading {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		font-size: var(--text-size-small);
		font-weight: 600;
	}

	.tag-chips {
		display: flex;
		flex-wrap: wrap;
		gap: 0.45rem;
	}

	.tag-chip {
		display: inline-flex;
		align-items: stretch;
		min-height: 36px;
		border: 1px solid var(--text-highlight);
		border-radius: 999px;
		background: var(--background-2);
		overflow: hidden;
	}

	.tag-chip-main,
	.tag-chip-remove {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 0.4rem;
		padding: 0.4rem 0.65rem;
		border: 0;
		background: transparent;
		color: var(--text);
		font: inherit;
		font-size: var(--text-size-small);
		cursor: pointer;
	}

	.tag-chip-main:hover,
	.tag-chip-remove:hover {
		background: var(--background-1);
	}

	.chip-modifier {
		font-weight: 800;
	}

	.tag-chip-remove {
		padding-right: 0.7rem;
		padding-left: 0.35rem;
		font-size: 1.1rem;
		opacity: 0.7;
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

	.load-more {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.65rem;
		padding: 0.5rem 0 1rem;
	}

	.load-more .action-button {
		width: min(100%, 320px);
	}

	.end-of-list {
		margin: 0;
		padding: 0.75rem;
		font-size: var(--text-size-small);
		text-align: center;
		opacity: 0.65;
	}

	/* Tag modifier popup */

	.modifier-overlay {
		position: fixed;
		z-index: 1000;
		inset: 0;
		display: grid;
		place-items: center;
		padding: 1rem;
	}

	.modifier-backdrop {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		border: 0;
		background: rgb(0 0 0 / 65%);
		cursor: default;
	}

	.modifier-dialog {
		position: relative;
		z-index: 1;
		display: flex;
		flex-direction: column;
		gap: 1rem;
		width: min(100%, 420px);
		padding: 1.2rem;
		border: 1px solid var(--background-2);
		border-radius: var(--border-radius-large);
		background: var(--background-1);
		color: var(--text);
		box-shadow: 0 12px 40px rgb(0 0 0 / 30%);
	}

	.modifier-heading {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 1rem;
	}

	.modifier-heading h3 {
		margin: 0;
		overflow-wrap: anywhere;
		font-size: 1.15rem;
	}

	.modifier-close {
		display: grid;
		place-items: center;
		flex: 0 0 auto;
		width: 36px;
		height: 36px;
		border: 1px solid var(--background-2);
		border-radius: 50%;
		background: var(--background-2);
		color: var(--text);
		font: inherit;
		font-size: 1.3rem;
		cursor: pointer;
	}

	.modifier-description {
		margin: 0;
		font-size: var(--text-size-small);
		opacity: 0.75;
	}

	.modifier-options {
		display: flex;
		flex-direction: column;
		gap: 0.55rem;
	}

	.modifier-option {
		display: flex;
		align-items: center;
		gap: 0.85rem;
		width: 100%;
		min-height: 68px;
		padding: 0.75rem;
		border: 1px solid var(--background-2);
		border-radius: var(--border-radius-small);
		background: var(--background-2);
		color: var(--text);
		font: inherit;
		text-align: left;
		cursor: pointer;
	}

	.modifier-option:hover,
	.modifier-option:focus-visible {
		border-color: var(--text-highlight);
		outline: none;
	}

	.modifier-symbol {
		display: grid;
		place-items: center;
		flex: 0 0 38px;
		height: 38px;
		border-radius: 50%;
		background: var(--background-1);
		font-size: 1.3rem;
		font-weight: 800;
	}

	.modifier-option > span:last-child {
		display: flex;
		flex-direction: column;
		gap: 0.2rem;
		min-width: 0;
	}

	.modifier-option strong {
		font-size: 0.95rem;
	}

	.modifier-option small {
		font-size: var(--text-size-small);
		line-height: 1.4;
		opacity: 0.7;
	}

	.modifier-cancel {
		min-height: 42px;
		padding: 0.6rem;
		border: 1px solid var(--background-2);
		border-radius: var(--border-radius-small);
		background: transparent;
		color: var(--text);
		font: inherit;
		cursor: pointer;
	}

	@media (max-width: 480px) {
		.control-grid {
			grid-template-columns: 1fr 1fr;
		}

		.panel {
			padding: 0.85rem;
		}

		.modifier-dialog {
			padding: 1rem;
		}
	}
</style>
