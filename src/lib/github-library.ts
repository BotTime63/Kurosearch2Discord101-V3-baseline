
import { dispatchWorkflow } from './github-favourites';

export type KurosearchLibraryCollection = 'saved_searches' | 'supertags';

export type KurosearchLibraryItem = {
	id: string;
	[key: string]: unknown;
};

/**
 * Save a search or supertag to the shared GitHub library.
 * Existing IDs are updated; new IDs are added.
 */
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

/**
 * Delete a search or supertag from the shared GitHub library.
 */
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
