
import { dispatchWorkflow } from './github-favourites';
import type { FilterData, SortData } from '#lib/store';

const LIBRARY_API_URL =
	'https://api.github.com/repos/BotTime63/Kurosearch2Discord101-V3-baseline/contents/data/saved-searches.json';

export type KurosearchLibraryCollection = 'saved_searches' | 'supertags';

export type CloudSupertag = kurosearch.Supertag & {
	id: string;
	sort: SortData;
	filter: FilterData;
	blocked_content: Record<string, boolean>;
	created_at?: string;
	updated_at?: string;
};

export type CloudSavedSearch = {
	id: string;
	name: string;
	description?: string;
	active_tags: kurosearch.ModifiedTag[];
	active_supertags: kurosearch.Supertag[];
	sort: SortData;
	filter: FilterData;
	blocked_content: Record<string, boolean>;
	created_at?: string;
	updated_at?: string;
};

export type KurosearchLibrary = {
	version: number;
	saved_searches: CloudSavedSearch[];
	supertags: CloudSupertag[];
};

export async function loadKurosearchLibrary(): Promise<KurosearchLibrary> {
	const response = await fetch(`${LIBRARY_API_URL}?ref=main`, {
		method: 'GET',
		cache: 'no-store',
		headers: {
			Accept: 'application/vnd.github.raw+json',
			'X-GitHub-Api-Version': '2022-11-28'
		}
	});

	if (!response.ok) {
		throw new Error(
			`GitHub API returned HTTP ${response.status}: ${response.statusText}`
		);
	}

	const data = await response.json();

	return {
		version: data.version ?? 1,
		saved_searches: Array.isArray(data.saved_searches)
			? data.saved_searches
			: [],
		supertags: Array.isArray(data.supertags)
			? data.supertags
			: []
	};
}

export type KurosearchLibraryItem = {
	id: string;
	[key: string]: unknown;
};

export async function saveLibraryItem(
	collection: KurosearchLibraryCollection,
	item: KurosearchLibraryItem
): Promise<boolean> {
	if (!item.id || !item.id.trim()) {
		console.error('Cannot save a library item without an ID.');
		return false;
	}

	return dispatchWorkflow('update-kurosearch-library.yml', {
		collection,
		operation: 'save',
		item_id: item.id,
		item_json: JSON.stringify(item)
	});
}

export async function deleteLibraryItem(
	collection: KurosearchLibraryCollection,
	itemId: string
): Promise<boolean> {
	if (!itemId || !itemId.trim()) {
		console.error('Cannot delete a library item without an ID.');
		return false;
	}

	return dispatchWorkflow('update-kurosearch-library.yml', {
		collection,
		operation: 'delete',
		item_id: itemId
	});
}
