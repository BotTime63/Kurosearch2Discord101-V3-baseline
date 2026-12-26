
<svelte:head>
	<title>Kurosearch - New Edition</title>
	<meta
		name="description"
		content="A simpler, cleaner Kurosearch experience."
	/>
</svelte:head>

<main class="page">
	<header class="header">
		<a href="./" class="logo">Kurosearch</a>

		<nav>
			<a href="./">Home</a>
			<a href="#search">Search</a>
		</nav>
	</header>

	<section class="welcome" id="search">
		<h1>Kurosearch</h1>
		<p>A simpler way to discover content.</p>

		<div class="search">
			<input
				type="text"
				placeholder="Search tags..."
				aria-label="Search tags"
			/>
			<button type="button">Search</button>
		</div>
	</section>

	<section class="results">
		<p>Your search results will appear here.</p>
	</section>
</main>

<style>
	.page {
		max-width: 1200px;
		margin: 0 auto;
		padding: 24px;
	}

	.header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 12px 0 24px;
		border-bottom: 1px solid #292d36;
	}

	.logo {
		color: white;
		font-size: 23px;
		font-weight: bold;
		text-decoration: none;
	}

	nav {
		display: flex;
		gap: 22px;
	}

	nav a {
		color: #b5bac5;
		text-decoration: none;
		font-size: 14px;
	}

	nav a:hover {
		color: white;
	}

	.welcome {
		max-width: 650px;
		margin: 100px auto 70px;
		text-align: center;
	}

	h1 {
		margin: 0;
		font-size: 42px;
	}

	.welcome p {
		color: #a0a6b3;
		margin: 12px 0 30px;
	}

	.search {
		display: flex;
		gap: 10px;
	}

	.search input {
		flex: 1;
		min-width: 0;
		padding: 14px;
		border: 1px solid #343a46;
		border-radius: 8px;
		background: #1b1f27;
		color: white;
		font-size: 16px;
	}

	.search button {
		padding: 0 22px;
		border: none;
		border-radius: 8px;
		background: #5269d9;
		color: white;
		font-weight: bold;
		cursor: pointer;
	}

	.results {
		padding: 30px;
		border: 1px solid #292d36;
		border-radius: 10px;
		color: #858c99;
		text-align: center;
	}

	@media (max-width: 600px) {
		.page {
			padding: 16px;
		}

		.welcome {
			margin: 75px auto 50px;
		}

		h1 {
			font-size: 34px;
		}

		.search {
			flex-direction: column;
		}

		.search button {
			padding: 14px;
		}
	}
</style>
