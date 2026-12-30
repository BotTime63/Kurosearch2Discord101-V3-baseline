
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
	import { isPersonallyViewed } from '#lib/store/personal-viewed-posts.svelte';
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
					👀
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
		font-size: 14px;
		line-height: 1.2;
	}

	.personal-marker {
		background: rgb(30 90 150 / 90%);
	}

	@container (min-width: 800px) {
		article {
			border-radius: var(--border-radius-large);
		}
	}
</style>
