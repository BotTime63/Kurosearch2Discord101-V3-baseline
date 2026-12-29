
export const TAG_FILTER_OPTIONS = Object.freeze({
	all: 'All Tags',
	artist: 'Artists',
	character: 'Characters',
	copyright: 'Copyrights',
	metadata: 'Metadata Tags',
	tag: 'General Tags'
});

export const TAG_SORT_OPTIONS = Object.freeze({
	count: 'Most common'
});

export const TAG_LIMIT_OPTIONS = Object.freeze({
	all: 'Show All'
});

export type TagTypeFilter = keyof typeof TAG_FILTER_OPTIONS;
export type FavouriteTagSort = keyof typeof TAG_SORT_OPTIONS;
export type FavouriteTagLimit = keyof typeof TAG_LIMIT_OPTIONS;

export type FavouriteTag = kurosearch.Tag & {
	inFavourites: number;
};

const TAG_TYPE_ORDER: Record<string, number> = {
	artist: 0,
	character: 1,
	copyright: 2,
	source: 3,
	metadata: 4,
	rating: 5,
	tag: 6,
	general: 7,
	ambiguous: 8,
	supertag: 9
};

export const tagTypeOrdinal = (type: kurosearch.TagType): number => {
	return TAG_TYPE_ORDER[type] ?? 10;
};

export const countTagsOnPosts = (
	posts: kurosearch.Post[],
	filter: TagTypeFilter = 'all'
): Record<string, FavouriteTag> => {
	const counts: Record<string, FavouriteTag> = {};

	for (const post of posts) {
		if (!Array.isArray(post.tags)) continue;

		// Prevent duplicate tags on one post from inflating the count.
		const seenOnPost = new Set<string>();

		for (const tag of post.tags) {
			if (!tag || typeof tag.name !== 'string') continue;

			if (filter !== 'all' && tag.type !== filter) continue;

			const name = tag.name.trim();
			if (!name) continue;

			const key = `${tag.type}:${name.toLowerCase()}`;

			if (seenOnPost.has(key)) continue;
			seenOnPost.add(key);

			if (!counts[key]) {
				counts[key] = {
					...tag,
					name,
					inFavourites: 0
				};
			}

			counts[key].inFavourites += 1;
		}
	}

	return counts;
};

export const orderByCount = (
	tagCounts: Record<string, FavouriteTag>
): FavouriteTag[] => {
	return Object.values(tagCounts).sort((a, b) => {
		if (b.inFavourites !== a.inFavourites) {
			return b.inFavourites - a.inFavourites;
		}

		const typeDifference =
			tagTypeOrdinal(a.type) - tagTypeOrdinal(b.type);

		if (typeDifference !== 0) return typeDifference;

		return a.name.localeCompare(b.name);
	});
};

export const orderTags = (
	tagCounts: Record<string, FavouriteTag>
): FavouriteTag[] => {
	return orderByCount(tagCounts);
};

export const limitTags = (
	tags: FavouriteTag[],
	limit: FavouriteTagLimit = 'all'
): FavouriteTag[] => {
	return limit === 'all' ? tags : tags;
};

export const computeFavourteTags = (
	posts: kurosearch.Post[],
	filter: TagTypeFilter = 'all',
	_sort: FavouriteTagSort = 'count',
	_limit: FavouriteTagLimit = 'all'
): FavouriteTag[] => {
	return orderByCount(countTagsOnPosts(posts, filter));
};
