import { getSourcesForPost } from '#lib/logic/svelte/sources.svelte';

let githubToken: string | null = null;

const TOKEN_STORAGE_KEY = 'kurosearch_github_token';

const GITHUB_REPOSITORY = 'BotTime63/Kurosearch2Discord101-V3-baseline';

type FavouriteOperation = 'add' | 'remove';

type FavouritePost = Pick<
	kurosearch.Post,
	| 'id'
	| 'file_url'
	| 'sample_url'
	| 'preview_url'
	| 'source'
	| 'score'
	| 'rating'
	| 'tags'
>;

function getStoredToken(): string | null {
	if (typeof window === 'undefined') return null;

	try {
		return localStorage.getItem(TOKEN_STORAGE_KEY);
	} catch (error) {
		console.error('Could not access local token storage:', error);
		return null;
	}
}

export function hasGitHubToken(): boolean {
	return Boolean(githubToken || getStoredToken());
}

export function saveGitHubToken(token: string): boolean {
	const cleanedToken = token.trim();

	if (!cleanedToken || typeof window === 'undefined') {
		return false;
	}

	try {
		localStorage.setItem(TOKEN_STORAGE_KEY, cleanedToken);

		// Remove the old temporary session-based copy.
		sessionStorage.removeItem(TOKEN_STORAGE_KEY);

		githubToken = cleanedToken;
		return true;
	} catch (error) {
		console.error('Could not save GitHub token:', error);
		return false;
	}
}

export function clearGitHubToken(): void {
	githubToken = null;

	if (typeof window === 'undefined') return;

	try {
		localStorage.removeItem(TOKEN_STORAGE_KEY);
		sessionStorage.removeItem(TOKEN_STORAGE_KEY);
	} catch (error) {
		console.error('Could not remove GitHub token:', error);
	}
}

async function getGitHubToken(): Promise<string | null> {
	if (githubToken) return githubToken;

	const savedToken = getStoredToken();

	if (savedToken) {
		githubToken = savedToken;
		return githubToken;
	}

	if (typeof window === 'undefined') return null;

	const enteredToken = window.prompt(
		'Enter your GitHub fine-grained Personal Access Token:'
	);

	if (!enteredToken?.trim()) return null;

	if (!saveGitHubToken(enteredToken)) {
		window.alert(
			'Could not save your GitHub token on this device. Please check your browser storage settings.'
		);
		return null;
	}

	return githubToken;
}

// Call this when the website opens to request authentication immediately.
export async function requestGitHubToken(): Promise<boolean> {
	return Boolean(await getGitHubToken());
}

// Exported so other Kurosearch features can reuse the same GitHub connection.
export async function dispatchWorkflow(
	workflow: string,
	inputs: Record<string, string> = {}
): Promise<boolean> {
	const token = await getGitHubToken();

	if (!token) return false;

	const response = await fetch(
		'https://api.github.com/repos/' +
			GITHUB_REPOSITORY +
			'/actions/workflows/' +
			workflow +
			'/dispatches',
		{
			method: 'POST',
			headers: {
				Accept: 'application/vnd.github+json',
				Authorization: `Bearer ${token}`,
				'X-GitHub-Api-Version': '2022-11-28',
				'Content-Type': 'application/json'
			},
			body: JSON.stringify({
				ref: 'main',
				inputs
			})
		}
	);

	if (response.status === 204) return true;

	const errorMessage = await response.text();

	if (response.status === 401 || response.status === 403) {
		clearGitHubToken();
	}

	console.error(
		`GitHub workflow ${workflow} failed:`,
		response.status,
		errorMessage
	);

	window.alert(
		`GitHub request failed (${response.status}). Check your GitHub token permissions.`
	);

	return false;
}

export async function triggerDiscordSend(): Promise<boolean> {
	return dispatchWorkflow('send-favourites-to-discord.yml');
}

// Request the GitHub Actions workflow that clears both tracking lists.
export async function clearTrackingWithGitHub(): Promise<boolean> {
	return dispatchWorkflow('clear-tracking.yml');
}

export async function syncFavouriteWithGitHub(
	operation: FavouriteOperation,
	post: FavouritePost
): Promise<boolean> {
	const links = getSourcesForPost(post).map((link) => link.toString());

	links[0] = `https://kurosearch.com/post?id=${post.id}`;

	const files = {
		original: post.file_url,
		sample: post.sample_url,
		preview: post.preview_url
	};

	const tags = post.tags ?? [];

	const artists = tags
		.filter((tag) => tag.type === 'artist')
		.map((tag) => tag.name)
		.slice(0, 5);

	const characters = tags
		.filter((tag) => tag.type === 'character')
		.map((tag) => tag.name)
		.slice(0, 5);

	const copyrights = tags
		.filter((tag) => tag.type === 'copyright')
		.map((tag) => tag.name)
		.slice(0, 5);

	const generalTags = tags
		.filter((tag) => tag.type === 'tag' || tag.type === 'general')
		.map((tag) => tag.name)
		.slice(0, 8);

	const metadata = {
		title:
			[...copyrights, ...characters].join(' · ') ||
			`Kurosearch Post ${post.id}`,
		score: post.score,
		rating: post.rating,
		artists,
		characters,
		copyrights,
		tags: generalTags
	};

	const success = await dispatchWorkflow('update-favourites.yml', {
		operation,
		post_id: String(post.id),
		file_url: post.file_url,
		links_json: JSON.stringify(links),
		files_json: JSON.stringify(files),
		metadata_json: JSON.stringify(metadata)
	});

	if (!success) {
		console.error(`Could not sync favourite post ${post.id}.`);

		window.alert(
			`Could not sync post ${post.id} with GitHub. Your local favourite was still changed.`
		);
	}

	return success;
}
