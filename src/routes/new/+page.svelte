
<script lang="ts">
	import { searchPosts } from '#lib/new-search';

	let searchText = $state('');
	let posts = $state<kurosearch.Post[]>([]);
	let loading = $state(false);
	let error = $state('');
	let page = $state(0);
	let hasSearched = $state(false);

	async function search() {
		if (!searchText.trim() || loading) return;

		loading = true;
		error = '';
		posts = [];
		page = 0;
		hasSearched = true;

		try {
			const results = await searchPosts(searchText, 0);
			posts = results;
		} catch (err) {
			error = err instanceof Error ? err.message : 'Search failed.';
		} finally {
			loading = false;
		}
	}

	async function loadMore() {
		if (loading || !posts.length) return;

		loading = true;
		error = '';

		try {
			const nextPage = page + 1;
			const results = await searchPosts(searchText, nextPage);

			if (results.length > 0) {
				posts = [...posts, ...results];
				page = nextPage;
			}
		} catch (err) {
			error = err instanceof Error ? err.message : 'Could not load more posts.';
		} finally {
			loading = false;
		}
	}
</script>

<svelte:head>
	<title>Kurosearch - New Edition</title>
	<meta name="description" content="A simpler, cleaner Kurosearch experience." />
</svelte:head>

<main class="page">
	<header class="header">
		<a href="./" class="logo">Kurosearch</a>
		<nav>
			<a href="./">Home</a>
			<a href="#results">Results</a>
		</nav>
	</header>

	<section class="welcome">
		<h1>Kurosearch</h1>
		<p>A simpler way to discover content.</p>

		<form class="search" onsubmit={(event) => { event.preventDefault(); search(); }}>
			<input
				bind:value={searchText}
				type="text"
				placeholder="Search tags..."
				aria-label="Search tags"
			/>
			<button type="submit" disabled={loading}>
				{loading ? 'Searching...' : 'Search'}
			</button>
		</form>
	</section>

	<section class="results" id="results">
		{#if error}
			<p class="message error">{error}</p>
		{:else if loading && posts.length === 0}
			<p class="message">Searching for posts...</p>
		{:else if hasSearched && posts.length === 0}
			<p class="message">No posts found.</p>
		{:else if !hasSearched}
			<p class="message">Enter some tags to get started.</p>
		{/if}

		<div class="gallery">
			{#each posts as post (post.id)}
				<a
					class="post"
					href={`https://kurosearch.com/post?id=${post.id}`}
					target="_blank"
					rel="noopener noreferrer"
					title={`Post ${post.id} — Score: ${post.score}`}
				>
					<img
						src={post.preview_url || post.sample_url || post.file_url}
						alt={`Post ${post.id}`}
						loading="lazy"
					/>
					<span class="score">♥ {post.score}</span>
				</a>
			{/each}
		</div>

		{#if posts.length > 0}
			<button class="load-more" onclick={loadMore} disabled={loading}>
				{loading ? 'Loading...' : 'Load more'}
			</button>
		{/if}
	</section>
</main>

<style>
	:global(*) {
		box-sizing: border-box;
	}

	:global(body) {
		margin: 0;
		background: #111318;
		color: #fff;
		font-family: Arial, sans-serif;
	}

	.page {
		min-height: 100vh;
		padding: 20px;
	}

	.header {
		max-width: 1200px;
		margin: 0 auto;
		display: flex;
		align-items: center;
		justify-content: space-between;
	}

	.logo {
		font-size: 22px;
		font-weight: bold;
		color: #fff;
		text-decoration: none;
	}

	nav {
		display: flex;
		gap: 20px;
	}

	nav a {
		color: #bbb;
		text-decoration: none;
	}

	.welcome {
		max-width: 700px;
		margin: 90px auto 55px;
		text-align: center;
	}

	h1 {
		margin-bottom: 10px;
		font-size: clamp(34px, 6vw, 52px);
	}

	.welcome p {
		color: #aaa;
		margin-bottom: 28px;
	}

	.search {
		display: flex;
		gap: 10px;
	}

	.search input {
		flex: 1;
		min-width: 0;
		padding: 16px;
		border: 1px solid #353945;
		border-radius: 9px;
		background: #1c1f27;
		color: white;
		font-size: 16px;
	}

	button {
		padding: 14px 22px;
		border: 0;
		border-radius: 9px;
		background: #5865f2;
		color: white;
		font-size: 15px;
		font-weight: bold;
		cursor: pointer;
	}

	button:disabled {
		opacity: 0.6;
		cursor: wait;
	}

	.results {
		max-width: 1400px;
		margin: 0 auto;
	}

	.message {
		text-align: center;
		color: #999;
		padding: 25px 0;
	}

	.error {
		color: #ff7777;
	}

	.gallery {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
		gap: 12px;
	}

	.post {
		position: relative;
		display: block;
		overflow: hidden;
		border-radius: 8px;
		background: #1c1f27;
		aspect-ratio: 1 / 1;
	}

	.post img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
	}

	.score {
		position: absolute;
		bottom: 7px;
		right: 7px;
		padding: 5px 8px;
		border-radius: 6px;
		background: #111318dd;
		color: white;
		font-size: 12px;
	}

	.load-more {
		display: block;
		margin: 30px auto;
		min-width: 150px;
	}

	@media (max-width: 600px) {
		.page {
			padding: 14px;
		}

		.welcome {
			margin: 65px auto 40px;
		}

		.gallery {
			grid-template-columns: repeat(2, minmax(0, 1fr));
			gap: 8px;
		}

		.search button {
			padding: 14px;
		}
	}
</style>
