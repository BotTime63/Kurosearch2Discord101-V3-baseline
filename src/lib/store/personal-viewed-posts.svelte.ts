
const STORAGE_KEY = 'kurosearch_personally_viewed_posts';
const HIDE_VIEWED_KEY = 'kurosearch_hide_personally_viewed';

export const personalViewedPosts = $state({
	ids: [] as string[],
	loaded: false,
	hideViewed: false
});

function loadViewedPosts(): string[] {
	if (typeof window === 'undefined') return [];

	try {
		const saved = localStorage.getItem(STORAGE_KEY);

		if (!saved) return [];

		const parsed: unknown = JSON.parse(saved);

		if (!Array.isArray(parsed)) return [];

		return [...new Set(parsed.map((id) => String(id)))];
	} catch (error) {
		console.error('Could not load personally viewed posts:', error);
		return [];
	}
}

function saveViewedPosts() {
	if (typeof window === 'undefined') return;

	try {
		localStorage.setItem(
			STORAGE_KEY,
			JSON.stringify(personalViewedPosts.ids)
		);
	} catch (error) {
		console.error('Could not save personally viewed posts:', error);
	}
}

export function loadPersonalViewedPosts() {
	if (personalViewedPosts.loaded) return;

	personalViewedPosts.ids = loadViewedPosts();

	try {
		personalViewedPosts.hideViewed =
			localStorage.getItem(HIDE_VIEWED_KEY) === 'true';
	} catch (error) {
		console.error('Could not load Hide Viewed preference:', error);
	}

	personalViewedPosts.loaded = true;
}

export function setHidePersonallyViewed(value: boolean) {
	loadPersonalViewedPosts();

	personalViewedPosts.hideViewed = value;

	try {
		localStorage.setItem(HIDE_VIEWED_KEY, String(value));
	} catch (error) {
		console.error('Could not save Hide Viewed preference:', error);
	}
}

export function isPersonallyViewed(postId: string | number): boolean {
	loadPersonalViewedPosts();
	return personalViewedPosts.ids.includes(String(postId));
}

export function shouldHidePersonallyViewed(
	postId: string | number
): boolean {
	loadPersonalViewedPosts();

	return (
		personalViewedPosts.hideViewed &&
		personalViewedPosts.ids.includes(String(postId))
	);
}

export function markPostPersonallyViewed(postId: string | number) {
	loadPersonalViewedPosts();

	const id = String(postId);

	if (personalViewedPosts.ids.includes(id)) return;

	personalViewedPosts.ids = [...personalViewedPosts.ids, id];

	saveViewedPosts();
}
