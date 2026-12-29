
<script lang="ts">
	import { observer } from '#lib/logic/attachments/observer';
	import { results } from '#lib/store';
	import FullscreenMedia from './FullscreenMedia.svelte';

	interface Props {
		offset: number;
		step: number;
		index: number;
		onended: () => void;
		startAt?: number;
		ondetails: () => void;
		onVisible: (index: number) => void;
		posts?: kurosearch.Post[];
	}

	let {
		offset,
		step,
		index,
		startAt,
		onended,
		ondetails,
		onVisible,
		posts
	}: Props = $props();

	const currentPosts = $derived(posts ?? results.value.posts);

	let thisIndex = $derived(
		Math.round((index - offset) / step) * step + offset
	);

	let actualStartAt = $derived(
		thisIndex === index ? startAt : undefined
	);

	const intersectionObserver = new IntersectionObserver(
		(entries) => {
			if (entries.length > 1) {
				console.warn('Multiple entries in intersection observer', entries);
			}

			entries
				.filter((entry) => entry.isIntersecting)
				.forEach(() => onVisible(thisIndex));
		},
		{
			root: null,
			rootMargin: '0px',
			threshold: 1
		}
	);
</script>

{#if thisIndex >= 0 && thisIndex < currentPosts.length}
	{@const post = currentPosts[thisIndex]}

	<div
		{@attach observer(intersectionObserver)}
		style="--post-index:{thisIndex};"
	>
		<FullscreenMedia
			{post}
			{onended}
			startAt={actualStartAt}
			{ondetails}
		/>
	</div>
{/if}

<style>
	div {
		--post-index: default 0;
		--post-offset: calc(var(--post-index) * 100lvh);

		transform: translateY(var(--post-offset));
		position: absolute;
		left: 0;

		width: 100vw;
		height: 100vh;

		scroll-snap-align: start;
		scroll-snap-stop: always;

		display: grid;
		grid-template-columns: 100vw 100vw;

		will-change: transform;

		&::-webkit-scrollbar {
			width: 0px;
			height: 0px;
		}
	}
</style>
