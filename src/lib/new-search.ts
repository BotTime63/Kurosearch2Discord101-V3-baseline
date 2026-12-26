
const API_URLS = [
	'https://rule34-api.netlify.app',
	'https://rule-34-api-vercel.vercel.app',
	'https://rule-34-api.shirozenzen.workers.dev'
];

const PAGE_SIZE = 20;

export async function searchPosts(
	searchText: string,
	page = 0
): Promise<kurosearch.Post[]> {
	const tags = searchText
		.trim()
		.split(/\s+/)
		.filter(Boolean)
		.map((tag) => encodeURIComponent(tag.replace(/ /g, '_')));

	const query = ['sort:id:desc', ...tags].join('+');

	let lastError: unknown;

	for (const api of API_URLS) {
		try {
			const url = new URL(`${api}/posts`);

			url.searchParams.set('limit', String(PAGE_SIZE));
			url.searchParams.set('pid', String(page));
			url.searchParams.set('tags', query);

			const response = await fetch(url.toString());

			if (!response.ok) {
				throw new Error(`API returned HTTP ${response.status}`);
			}

			const data: unknown = await response.json();

			if (!Array.isArray(data)) {
				throw new Error('Invalid API response.');
			}

			return data.map((post: r34.Post) => ({
				id: Number(post.id),
				preview_url: post.preview_url,
				sample_url: post.sample_url,
				file_url: post.file_url,
				comment_count: Number(post.comment_count),
				height: Number(post.height),
				width: Number(post.width),
				change: Number(post.change) * 1000,
				parent_id: post.parent_id ? Number(post.parent_id) : undefined,
				rating: post.rating as kurosearch.Rating,
				sample_height: Number(post.sample_height),
				sample_width: Number(post.sample_width),
				score: Number(post.score),
				source: post.source,
				status: post.status,
				tags: post.tag_info
					? post.tag_info.map((tag) => ({
							name: tag.tag,
							count: Number(tag.count),
							type: tag.type
						}))
					: [],
				type: post.file_url?.endsWith('.webm') ||
					post.file_url?.endsWith('.mp4')
					? 'video'
					: post.file_url?.includes('.gif')
						? 'gif'
						: 'image'
			}));
		} catch (error) {
			lastError = error;
		}
	}

	throw lastError instanceof Error
		? lastError
		: new Error('Unable to connect to the search API.');
}
