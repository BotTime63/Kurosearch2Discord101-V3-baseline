```typescript
const REPOSITORY =
	'https://raw.githubusercontent.com/BotTime63/Kurosearch2Discord101-V3-baseline/main/data';

const SEEN_URL = `${REPOSITORY}/seen.json`;
const SENT_URL = `${REPOSITORY}/sent.json`;

const HIDE_SEEN_KEY = 'kurosearch_hide_seen_posts';
const HIDE_SENT_KEY = 'kurosearch_hide_sent_posts';

export const postTracking = $state({
	seenIds: [] as string[],
	sentIds: [] as string[],
	hideSeen: false,
	hideSent: false,
	loaded: false,
	loading: false,
	error: ''
});

function loadPreference(key: string): boolean {
	if (typeof window === 'undefined') return false;

	try {
		return localStorage.getItem(key) === 'true';
	} catch {
		return false;
	}
}

function savePreference(key: string, value: boolean) {
	if (typeof window === 'undefined') return;

	try {
		localStorage.setItem(key, String(value));
	} catch (error) {
		console.error('Could not save tracking preference:', error);
	}
}

export function loadTrackingPreferences() {
	postTracking.hideSeen = loadPreference(HIDE_SEEN_KEY);
	postTracking.hideSent = loadPreference(HIDE_SENT_KEY);
}

export function setHideSeen(value: boolean) {
	postTracking.hideSeen = value;
	savePreference(HIDE_SEEN_KEY, value);
}

export function setHideSent(value: boolean) {
	postTracking.hideSent = value;
	savePreference(HIDE_SENT_KEY, value);
}

async function fetchTrackingFile(url: string): Promise<string[]> {
	const response = await fetch(`${url}?t=${Date.now()}`, {
		cache: 'no-store'
	});

	if (!response.ok) {
		throw new Error(`GitHub returned ${response.status} for ${url}`);
	}

	const data: unknown = await response.json();

	if (!Array.isArray(data)) {
		throw new Error('A tracking file does not contain a JSON array.');
	}

	return [...new Set(data.map((id) => String(id)))];
}

export async function refreshPostTracking(): Promise<boolean> {
	if (postTracking.loading) return false;

	postTracking.loading = true;
	postTracking.error = '';

	try {
		const [seenIds, sentIds] = await Promise.all([
			fetchTrackingFile(SEEN_URL),
			fetchTrackingFile(SENT_URL)
		]);

		postTracking.seenIds = seenIds;
		postTracking.sentIds = sentIds;
		postTracking.loaded = true;

		return true;
	} catch (error) {
		console.error('Could not load Seen/Sent tracking:', error);

		postTracking.error =
			'Could not load tracking data from GitHub.';

		return false;
	} finally {
		postTracking.loading = false;
	}
}

export function isPostSeen(postId: string | number): boolean {
	return postTracking.seenIds.includes(String(postId));
}

export function isPostSent(postId: string | number): boolean {
	return postTracking.sentIds.includes(String(postId));
}

export function shouldHidePost(postId: string | number): boolean {
	if (!postTracking.loaded) return false;

	const id = String(postId);

	return (
		(postTracking.hideSeen && postTracking.seenIds.includes(id)) ||
		(postTracking.hideSent && postTracking.sentIds.includes(id))
	);
}
```
