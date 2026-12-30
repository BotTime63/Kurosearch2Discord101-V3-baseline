
<script lang="ts">
	import { formatCount } from '#lib/logic/format-count';
	import { getPostId } from '#lib/logic/id-utils';
	import { keybindFsEnter } from '#lib/logic/keybinds/keyboard-utils';
	import { isImage } from '#lib/logic/media-utils';
	import {
		isPersonallyViewed,
		loadPersonalViewedPosts,
		markPostPersonallyViewed
	} from '#lib/store/personal-viewed-posts.svelte';
	import { calculateAspectRatio } from './ratio';

	const maxRatio = 1 / 3;
	const rowsPerSquare = 5;

	interface Props {
		post: kurosearch.Post;
		onclick?: () => void;
		hidden?: boolean;
		seen?: boolean;
	}

	let {
		post,
		onclick,
		hidden = false,
		seen = false
	}: Props = $props();

	let ratio = $derived(calculateAspectRatio(post.width, post.height));
	let rows = $derived(
		Math.max(Math.min(Math.round(rowsPerSquare / ratio), rowsPerSquare / maxRatio), 2)
	);
	let previewSrc = $derived(isImage(post.sample_url) ? post.sample_url : post.preview_url);
	let personallyViewed = $derived(isPersonallyViewed(post.id));

	function observePersonalView(element: HTMLElement, postId: string | number) {
		loadPersonalViewedPosts();

		let timer: ReturnType<typeof setTimeout> | undefined;
		let alreadyMarked = false;

		const clearViewTimer = () => {
			if (timer !== undefined) {
				clearTimeout(timer);
				timer = undefined;
			}
		};

		if (typeof IntersectionObserver === 'undefined') {
			return {
				destroy() {
					clearViewTimer();
				}
			};
		}

		const observer = new IntersectionObserver(
			(entries) => {
				for (const entry of entries) {
					if (alreadyMarked) continue;

					if (entry.isIntersecting && entry.intersectionRatio >= 0.4) {
						if (timer === undefined) {
							timer = setTimeout(() => {
								alreadyMarked = true;
								markPostPersonallyViewed(postId);
								observer.disconnect();
							}, 500);
						}
					} else {
						clearViewTimer();
					}
				}
			},
			{
				threshold: [0, 0.4, 1]
			}
		);

		observer.observe(element);

		return {
			destroy() {
				clearViewTimer();
				observer.disconnect();
			}
		};
	}

	const onkeydown = (event: KeyboardEvent) => {
		if (keybindFsEnter(event)) {
			event.preventDefault();
			event.stopPropagation();
			onclick?.();
		}
	};
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div
	id={getPostId(post.id)}
	class="post"
	style="grid-row: span {rows};"
	use:observePersonalView={post.id}
	{onclick}
	{onkeydown}
	class:open
	tabindex="0"
	{hidden}
>
	<img src={previewSrc} alt="post" class="post-media" tabindex="-1" loading="lazy" />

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
					👀
				</span>
			{/if}
		</div>
	{/if}

	{#if post.type !== 'image'}
		<span class="type">{post.type === 'video' ? '▶' : 'GIF'}</span>
	{/if}

	<span class="score">{formatCount(post.score)}</span>
</div>

<style>
	img {
		object-fit: cover;
		object-position: top;
		display: block;
		width: 100%;
		height: 100%;
		grid-column: 1 / 4;
		grid-row: 1 / 4;
		max-height: 100vh;
		transition: all var(--default-transition-behaviour);
	}

	.post {
		position: relative;
		display: grid;
		grid-template-columns: auto 1fr auto;
		grid-template-rows: auto 1fr auto;
		justify-content: space-between;
		background-color: var(--background-1);
		border-radius: 5px;
	}

	.post[hidden] {
		display: none !important;
	}

	.tracking-markers {
		position: absolute;
		top: 6px;
		right: 6px;
		z-index: 2;
		display: flex;
		gap: 5px;
		pointer-events: none;
	}

	.tracking-marker {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		padding: 4px 7px;
		border-radius: var(--border-radius-small);
		background: rgb(0 0 0 / 75%);
		color: white;
		font-size: 13px;
		line-height: 1.2;
	}

	.personal-marker {
		background: rgb(30 90 150 / 90%);
	}

	.score {
		grid-row: 3/4;
		grid-column: 3/4;
		background-color: #0008;
		padding: var(--tiny-gap);
		color: white;
		border-radius: var(--border-radius-small) 0 0 0;
	}

	.type {
		grid-row: 3/4;
		grid-column: 1/2;
		background-color: #0008;
		padding: var(--tiny-gap);
		color: white;
		border-radius: 0 var(--border-radius-small) 0 0;
	}
</style>
