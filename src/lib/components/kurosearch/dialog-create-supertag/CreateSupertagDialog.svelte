
<script lang="ts">
	import Dialog from '#lib/components/pure/dialog/Dialog.svelte';
	import TextButton from '#lib/components/pure/button-text/TextButton.svelte';
	import DetailedTag from '#lib/components/kurosearch/tag-detailed/DetailedTag.svelte';
	import {
		activeTags,
		sort,
		filter,
		blockedContent
	} from '#lib/store';
	import { createNewSupertagFromActiveTags } from '#lib/logic/supertags.svelte';
	import { saveLibraryItem, type CloudSupertag } from '#lib/github-library';
	import TextInput from '#lib/components/pure/input-text/TextInput.svelte';

	interface Props {
		open: boolean;
	}

	let { open = $bindable() }: Props = $props();

	let name = $state('');
	let description = $state('');
	let saving = $state(false);
	let saveMessage = $state('');

	let valid = $derived(name.trim() !== '' && activeTags.value.length > 1);

	async function createSupertag() {
		if (!valid || saving) return;

		saving = true;
		saveMessage = '';

		// Capture the current search state BEFORE local creation clears activeTags.
		const tags = JSON.parse(JSON.stringify(
			activeTags.value.map(({ modifier, name }) => ({ modifier, name }))
		));

		const currentSort = JSON.parse(JSON.stringify(sort.value));
		const currentFilter = JSON.parse(JSON.stringify(filter.value));
		const currentBlockedContent = JSON.parse(JSON.stringify(blockedContent.value));

		const now = new Date().toISOString();

		const localSupertag: kurosearch.Supertag = {
			name: name.trim(),
			description: description.trim(),
			tags
		};

		// Preserve the original local Supertag behaviour.
		createNewSupertagFromActiveTags(localSupertag);

		// Save a complete snapshot to the shared GitHub library.
		const cloudSupertag: CloudSupertag = {
			...localSupertag,
			id: crypto.randomUUID(),
			sort: currentSort,
			filter: currentFilter,
			blocked_content: currentBlockedContent,
			created_at: now,
			updated_at: now
		};

		try {
			const success = await saveLibraryItem('supertags', cloudSupertag);

			if (success) {
				saveMessage = 'Supertag created locally. GitHub accepted the cloud save request.';
			} else {
				saveMessage = 'Supertag created locally, but the cloud save could not be started. Check your GitHub token.';
			}
		} catch (error) {
			console.error('Cloud Supertag save failed:', error);
			saveMessage = 'Supertag created locally, but the cloud save failed.';
		} finally {
			saving = false;
			open = false;
			name = '';
			description = '';
		}
	}
</script>

<Dialog bind:open>
	<section>
		<h3>Create Supertag</h3>

		<button
			type="button"
			class="codicon codicon-close"
			onclick={() => {
				open = false;
			}}
			aria-label="Close"
		></button>

		<div>
			<label for="supertag-name">Name</label>
			<TextInput
				bind:value={name}
				placeholder="Descriptive name"
				id="supertag-name"
				class="mixin-outline"
			/>
		</div>

		<div>
			<label for="supertag-description">Description</label>
			<TextInput
				bind:value={description}
				placeholder="Short description"
				id="supertag-description"
				class="mixin-outline"
			/>
		</div>

		<div>
			<span>Tags</span>
			<ol>
				{#each activeTags.value as tag}
					<DetailedTag {tag} />
				{/each}
			</ol>
		</div>

		<div class="last">
			<TextButton
				title={valid ? 'Create and save Supertag' : 'Enter a name and add at least two tags'}
				disabled={!valid || saving}
				class="mixin-accent"
				onclick={createSupertag}
			>
				{saving ? 'Saving...' : 'Create Supertag'}
			</TextButton>
		</div>
	</section>
</Dialog>

<style>
	section {
		display: grid;
		grid-template-columns: 1fr auto;
		gap: var(--small-gap);
		border-radius: var(--border-radius-small);
	}

	button {
		justify-self: end;
	}

	div {
		grid-column: span 2;
	}

	.last {
		display: grid;
		place-items: center;
	}

	label,
	span {
		display: block;
		margin-bottom: var(--tiny-gap);
		color: var(--text);
		font-size: var(--text-size-small);
	}

	div :global(input) {
		width: 100%;
	}

	ol {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}
</style>
