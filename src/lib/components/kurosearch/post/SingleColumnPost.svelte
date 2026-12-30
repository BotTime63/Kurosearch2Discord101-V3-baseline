
<script lang="ts">
	import { getPostId } from '#lib/logic/id-utils';
	import {
		isInputFocused,
		keybindFsEnter,
		keybindPostComments,
		keybindPostFavourite,
		keybindPostLinks,
		keybindPostTags
	} from '#lib/logic/keybinds/keyboard-utils';
	import { favouritePostsStore } from '#lib/store/favourite-posts.state.svelte';
	import {
		isPersonallyViewed,
		loadPersonalViewedPosts,
		markPostPersonallyViewed
	} from '#lib/store/personal-viewed-posts.svelte';
	import SingleColumnMedia from '../media/SingleColumnMedia.svelte';
	import PostDetailsTab from '../post-details/PostDetailsTab.svelte';

	interface Props {
		post: kurosearch.Post;
		onfullscreen: (currentTime?: number) => void;
		hideTagsTab?: boolean;
		hidden?: boolean;
		seen?: boolean;
	}

	let {
		post,
		onfullscreen,
		hideTagsTab = false,
		hidden = false,
		seen = false
	}: Props = $props();

	const personallyViewed = $derived(isPersonallyViewed(post.id));

	// Marks a post as personally viewed after it has been meaningfully
	// visible for 500 milliseconds.
	function observePersonalView(node: HTMLElement, postId: string | number) {
		loadPersonalViewedPosts();

		let currentPostId = String(postId);
		let timer: ReturnType<typeof setTimeout> | undefined;

		const clearViewTimer = () => {
			if (timer !== undefined) {
				window.clearTimeout(timer);
				timer = undefined;
			}
		};

		const observer = new IntersectionObserver(
			(entries) => {
				const entry = entries[0];

				if (!entry) return;

				const visibleArea =
					entry.intersectionRect.width *
					entry.intersectionRect.height;

				const postArea =
					entry.boundingClientRect.width *
					entry.boundingClientRect.height;

				const viewportWidth =
					entry.rootBounds?.width ?? window.innerWidth;

				const viewportHeight =
					entry.rootBounds?.height ?? window.innerHeight;

				const viewportArea = viewportWidth * viewportHeight;

				// Using the smaller area allows tall posts to be detected
				// even when the entire post cannot fit on the screen.
				const comparisonArea = Math.min(postArea, viewportArea);

				const visibleFraction =
					comparisonArea > 0 ? visibleArea / comparisonArea : 0;

				if (entry.isIntersecting && visibleFraction >= 0.4) {
					if (timer === undefined) {
						timer = window.setTimeout(() => {
							markPostPersonallyViewed(currentPostId);
							timer = undefined;
						}, 500);
					}
				} else {
					clearViewTimer();
				}
			},
			{
				threshold: Array.from(
					{ length: 101 },
					(_, index) => index / 100
				)
			}
		);

		observer.observe(node);

		return {
			update(nextPostId: string | number) {
				currentPostId = String(nextPostId);
				loadPersonalViewedPosts();
				clearViewTimer();
			},

			destroy() {
				clearViewTimer();
				observer.disconnect();
			}
		};
	}

	const keybinds = (event: KeyboardEvent) => {
		if (isInputFocused()) {
			return;
		}

		if (!(event.target instanceof HTMLElement)) {
			return;
		}

		if (keybindFsEnter(event)) {
			event.preventDefault();
			event.stopPropagation();
			onfullscreen();
		}

		if (keybindPostLinks(event)) {
			event.target
				?.querySelector<HTMLElement>('button[data-tab="links"]')
				?.click();
		}

		if (keybindPostComments(event)) {
			event.target
				?.querySelector<HTMLElement>('button[data-tab="comments"]')
				?.click();
		}

		if (keybindPostTags(event) && !hideTagsTab) {
			event.target
				?.querySelector<HTMLElement>('button[data-tab="tags"]')
				?.click();
		}

		if (keybindPostFavourite(event)) {
			favouritePostsStore.toggleFavourite(post);
		}
	};
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<article
	id={getPostId(post.id)}
	use:observePersonalView={post.id}
	onkeydown={keybinds}
	class="mixin-primary"
	tabindex="-1"
	{hidden}
>
	{#if seen || personallyViewed}
		<div class="tracking-markers">
			{#if seen}
				<span
					class="tracking-marker discord-marker"
					title="Seen by Discord sender"
					aria-label="Seen by Discord sender"
				>
					👁️
				</span>
			{/if}

			{#if personallyViewed}
				<span
					class="tracking-marker personal-marker"
					title="Personally viewed"
					aria-label="Personally viewed"
				>
					👀 VIEWED
				</span>
			{/if}
		</div>
	{/if}

	<SingleColumnMedia {post} {onfullscreen} />
	<PostDetailsTab {post} {hideTagsTab} />
</article>

<style>
	article {
		position: relative;
		display: flex;
		flex-direction: column;
		gap: var(--small-gap);
		padding-block-end: var(--small-gap);
		contain: content;
		overflow: hidden;

		> :global(:not(figure)) {
			padding-inline: var(--small-gap);
		}
	}

	article[hidden] {
		display: none !important;
	}

	.tracking-markers {
		position: absolute;
		top: 8px;
		right: 8px;
		z-index: 5;
		display: flex;
		gap: 6px;
		pointer-events: none;
	}

	.tracking-marker {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		padding: 5px 8px;
		border-radius: var(--border-radius-small);
		background: rgb(0 0 0 / 80%);
		color: white;
		font-size: 15px;
		font-weight: 700;
		line-height: 1.3;
	}

	.personal-marker {
		background: #075fc7;
		color: white;
		font-size: 17px;
		font-weight: 900;
		padding: 7px 11px;
		border: 2px solid white;
		box-shadow: 0 2px 8px rgb(0 0 0 / 45%);
	}

	@container (min-width: 800px) {
		article {
			border-radius: var(--border-radius-large);
		}
	}
</style>
