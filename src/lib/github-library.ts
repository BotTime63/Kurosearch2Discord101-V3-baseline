
import { dispatchWorkflow } from './github-favourites';
import type { FilterData, SortData } from '#lib/store';

const LIBRARY_URLS = [
	'https://raw.githubusercontent.com/BotTime63/Kurosearch2Discord101-V3-baseline/main/data/saved-searches.json',
	'https://cdn.jsdelivr.net/gh/BotTime63/Kurosearch2Discord101-V3-baseline@main/data/saved-searches.json'
];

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
	const errors: string[] = [];

	for (const url of LIBRARY_URLS) {
		try {
			const response = await fetch(`${url}?t=${Date.now()}`, {
				cache: 'no-store'
			});

			if (!response.ok) {
				errors.push(`${url}: HTTP ${response.status}`);
				continue;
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
		} catch (error) {
			errors.push(
				`${url}: ${error instanceof Error ? error.message : String(error)}`
			);
		}
	}

	throw new Error(`Could not load Kurosearch Library. ${errors.join(' | ')}`);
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
