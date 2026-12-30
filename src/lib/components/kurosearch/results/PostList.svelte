
<script lang="ts">
	import { getPostId } from '#lib/logic/id-utils';
	import { pauseVideo, targetVideo } from '#lib/store/active-video.svelte';
	import FullscreenPost from '../post-fullscreen/FullscreenPost.svelte';
	import MosaicPost from '../post/MosaicPost.svelte';
	import SingleColumnPost from '../post/SingleColumnPost.svelte';
	import {
		keybindResultsNext,
		keybindResultsPrev
	} from '#lib/logic/keybinds/keyboard-utils';
	import { clamp } from '#lib/logic/math';
	import { resultColumns, results } from '#lib/store';
	import { pushState } from '$app/navigation';
	import {
		isPostSeen,
		shouldHidePost
	} from '#lib/store/post-tracking.svelte';
	import {
		loadPersonalViewedPosts,
		markPostPersonallyViewed
	} from '#lib/store/personal-viewed-posts.svelte';

	interface Props {
		onsortfilterupdate?: () => void;
		onendreached: () => void;
	}

	let { onendreached }: Props = $props();

	let focusIndex = $state<number | undefined>(undefined);
	let fullscreenIndex = $state<undefined | number>(undefined);
	let fullscreenCurrentTime = $state<undefined | number>(undefined);

	// Mark a post as personally viewed after 40% is visible
	// continuously for at least 500 milliseconds.
	function observePersonalView(
		element: HTMLElement,
		postId: string | number
	) {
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

	// Keep the original post indexes. Filtering must never change the
	// indexes used by fullscreen or the underlying search results.
	const getVisiblePostIndices = () =>
		results.value.posts
			.map((post, index) => ({ post, index }))
			.filter(({ post }) => !shouldHidePost(post.id))
			.map(({ index }) => index);

	const exitFullscreen = async (index: number) => {
		fullscreenIndex = undefined;
		fullscreenCurrentTime = undefined;
		await focusPost(index);
	};

	const onfullscreen = (index: number, currentTime?: number) => {
		pauseVideo();
		fullscreenIndex = index;
		fullscreenCurrentTime = currentTime;
	};

	$effect(() => {
		if (fullscreenIndex !== undefined) {
			pushState('', { ...history.state, fullscreen: true });
		} else {
			if (history.state?.fullscreen) {
				history.back();
			}
		}
	});

	const findCurrentPostIndex = () => {
		let element = document.activeElement;

		while (
			element &&
			(!(element instanceof HTMLElement) || !element.id.startsWith('post_'))
		) {
			element = element.parentElement;
		}

		if (element instanceof HTMLElement) {
			return results.value.posts.findIndex(
				(post) => getPostId(post.id) === element.id
			);
		}

		return undefined;
	};

	const nextFocus = () => {
		const visibleIndices = getVisiblePostIndices();

		if (visibleIndices.length === 0) return undefined;

		if (focusIndex === undefined) {
			focusIndex = findCurrentPostIndex();
		}

		const currentPosition = visibleIndices.indexOf(focusIndex ?? -1);

		if (currentPosition === -1) return visibleIndices[0];

		return visibleIndices[
			clamp(currentPosition + 1, 0, visibleIndices.length - 1)
		];
	};

	const prevFocus = () => {
		const visibleIndices = getVisiblePostIndices();

		if (visibleIndices.length === 0) return undefined;

		if (focusIndex === undefined) {
			focusIndex = findCurrentPostIndex();
		}

		const currentPosition = visibleIndices.indexOf(focusIndex ?? -1);

		if (currentPosition === -1) {
			return visibleIndices[visibleIndices.length - 1];
		}

		return visibleIndices[
			clamp(currentPosition - 1, 0, visibleIndices.length - 1)
		];
	};

	const focusPost = async (index: number) => {
		const visibleIndices = getVisiblePostIndices();

		if (visibleIndices.length === 0) return;

		let targetIndex = index;

		if (!visibleIndices.includes(targetIndex)) {
			targetIndex =
				visibleIndices.find((visibleIndex) => visibleIndex >= index) ??
				visibleIndices[visibleIndices.length - 1];
		}

		const post = results.value.posts[targetIndex];
		if (!post) return;

		const postElement = document.getElementById(getPostId(post.id));
		if (!(postElement instanceof HTMLElement)) return;

		focusIndex = targetIndex;
		postElement.scrollIntoView();
		postElement.focus({ focusVisible: true });

		window.setTimeout(() => {
			const video = postElement.querySelector('video');

			if (video) {
				targetVideo(video);
			}
		}, 0);
	};
</script>

<svelte:window
	onkeydown={(event) => {
		if (keybindResultsNext(event)) {
			const index = nextFocus();

			if (index !== undefined) {
				focusPost(index);
			}
		}

		if (keybindResultsPrev(event)) {
			const index = prevFocus();

			if (index !== undefined) {
				focusPost(index);
			}
		}
	}}
/>

{#if resultColumns.value === 1}
	<ul class="single-column">
		{#each results.value.posts as post, index (post.id)}
			<li use:observePersonalView={post.id}>
				<SingleColumnPost
					{post}
					hidden={shouldHidePost(post.id)}
					seen={isPostSeen(post.id)}
					onfullscreen={(currentTime) => onfullscreen(index, currentTime)}
				/>
			</li>
		{/each}
	</ul>
{:else}
	<ul class="multi-column" style="--nr-columns: {resultColumns.value};">
		{#each results.value.posts as post, index (post.id)}
			<li class="mosaic-observer" use:observePersonalView={post.id}>
				<MosaicPost
					{post}
					hidden={shouldHidePost(post.id)}
					seen={isPostSeen(post.id)}
					onclick={() => onfullscreen(index)}
				/>
			</li>
		{/each}
	</ul>
{/if}

{#if fullscreenIndex !== undefined}
	<FullscreenPost
		index={fullscreenIndex}
		onclose={exitFullscreen}
		{onendreached}
		startAt={fullscreenCurrentTime}
	/>
{/if}

<style>
	.single-column {
		width: 100%;
		display: flex;
		flex-direction: column;
		gap: var(--grid-gap);

		li {
			container-type: inline-size;
		}
	}

	.multi-column {
		--nr-columns: 1;
		width: 100%;
		display: grid;
		gap: var(--small-gap);
		grid-template-columns: repeat(var(--nr-columns), 1fr);
		grid-auto-rows: calc(min(var(--body-width), 100vw) / 5 / var(--nr-columns));
	}

	.mosaic-observer {
		min-width: 0;
		min-height: 0;
	}
</style>
