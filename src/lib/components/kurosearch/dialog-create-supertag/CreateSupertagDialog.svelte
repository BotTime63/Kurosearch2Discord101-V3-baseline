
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
	import {
		saveLibraryItem,
		loadKurosearchLibrary
	} from '#lib/github-library';
	import TextInput from '#lib/components/pure/input-text/TextInput.svelte';

	interface Props {
		open: boolean;
	}

	let { open = $bindable() }: Props = $props();

	let name = $state('');
	let description = $state('');
	let saving = $state(false);

	let saveStatus = $state<'saving' | 'success' | 'error' | 'pending' | null>(null);
	let saveMessage = $state('');

	let valid = $derived(name.trim() !== '' && activeTags.value.length > 1);

	const closeStatus = () => {
		saveStatus = null;
		saveMessage = '';
	};

	const createSupertag = async () => {
		if (!valid || saving) return;

		saving = true;
		saveStatus = 'saving';
		saveMessage = 'Saving your Supertag to the cloud. Please wait...';

		const tags = activeTags.value.map(({ modifier, name }) => ({
			modifier,
			name
		}));

		const now = new Date().toISOString();

		const id =
			globalThis.crypto?.randomUUID?.() ??
			`supertag-${Date.now()}-${Math.random().toString(36).slice(2)}`;

		const cloudSupertag = {
			id,
			name: name.trim(),
			description,
			tags,
			sort: { ...sort.value },
			filter: { ...filter.value },
			blocked_content: { ...blockedContent.value },
			created_at: now,
			updated_at: now
		};

		// Preserve the original local Supertag behaviour.
		createNewSupertagFromActiveTags({
			name: name.trim(),
			description,
			tags
		});

		// Close the creation dialog, but keep the save popup visible.
		open = false;

		try {
			const accepted = await saveLibraryItem('supertags', cloudSupertag);

			if (!accepted) {
				saveStatus = 'error';
				saveMessage =
					'GitHub did not accept the save request. Your Supertag was created locally, but was not confirmed in the cloud.';
				return;
			}

			// Verify that the Supertag actually appears in the cloud file.
			for (let attempt = 0; attempt < 30; attempt++) {
				await new Promise((resolve) => setTimeout(resolve, 2000));

				try {
					const library = await loadKurosearchLibrary();
					const found = library.supertags.some((item) => item.id === id);

					if (found) {
						saveStatus = 'success';
						saveMessage = `"${cloudSupertag.name}" was successfully saved to your cloud Supertags!`;
						name = '';
						description = '';
						return;
					}
				} catch {
					// Retry in case GitHub's file is temporarily unavailable.
				}
			}

			saveStatus = 'pending';
			saveMessage =
				'GitHub accepted the save request, but the new Supertag has not appeared in the cloud file yet. Check My Supertags again shortly.';
		} catch (error) {
			console.error('Cloud Supertag save failed:', error);

			saveStatus = 'error';
			saveMessage =
				'Something went wrong while saving your Supertag. It was created locally, but its cloud save could not be confirmed.';
		} finally {
			saving = false;
		}
	};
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
				title={valid ? 'Click to create supertag' : 'Enter a valid name to continue'}
				disabled={!valid || saving}
				class="mixin-accent"
				onclick={createSupertag}
			>
				Create supertag
			</TextButton>
		</div>
	</section>
</Dialog>

{#if saveStatus !== null}
	<div class="save-overlay">
		<div class="save-popup" role="dialog" aria-modal="true" aria-live="polite">
			{#if saveStatus === 'saving'}
				<div class="status-icon saving-icon">
					<span class="spinner"></span>
				</div>
				<h3>Saving Supertag...</h3>
			{:else if saveStatus === 'success'}
				<div class="status-icon success-icon">✓</div>
				<h3>Successfully Saved!</h3>
			{:else if saveStatus === 'pending'}
				<div class="status-icon pending-icon">!</div>
				<h3>Save Still Processing</h3>
			{:else}
				<div class="status-icon error-icon">!</div>
				<h3>Save Failed</h3>
			{/if}

			<p>{saveMessage}</p>

			{#if saveStatus !== 'saving'}
				<button class="close-status" onclick={closeStatus}>
					Okay
				</button>
			{/if}
		</div>
	</div>
{/if}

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

	.save-overlay {
		position: fixed;
		inset: 0;
		z-index: 100000;
		display: grid;
		place-items: center;
		padding: 20px;
		background: rgb(0 0 0 / 65%);
	}

	.save-popup {
		grid-column: auto;
		width: min(100%, 380px);
		padding: 28px 24px;
		border: 1px solid var(--border);
		border-radius: 12px;
		background: var(--background);
		color: var(--text);
		text-align: center;
		box-shadow: 0 12px 40px rgb(0 0 0 / 30%);
	}

	.save-popup h3 {
		margin: 12px 0;
		font-size: 1.2rem;
	}

	.save-popup p {
		margin: 0;
		line-height: 1.5;
		overflow-wrap: anywhere;
	}

	.status-icon {
		display: grid;
		place-items: center;
		width: 48px;
		height: 48px;
		margin: 0 auto;
		border-radius: 50%;
		font-size: 28px;
		font-weight: bold;
	}

	.saving-icon {
		background: rgb(120 120 120 / 15%);
	}

	.success-icon {
		background: rgb(40 180 90 / 18%);
		color: #28b45a;
	}

	.error-icon {
		background: rgb(220 60 60 / 18%);
		color: #dc3c3c;
	}

	.pending-icon {
		background: rgb(220 160 40 / 18%);
		color: #dca028;
	}

	.spinner {
		width: 25px;
		height: 25px;
		border: 3px solid rgb(128 128 128 / 30%);
		border-top-color: var(--text);
		border-radius: 50%;
		animation: spin 0.8s linear infinite;
	}

	.close-status {
		margin-top: 22px;
		padding: 9px 24px;
		border: 0;
		border-radius: 6px;
		background: var(--accent);
		color: white;
		cursor: pointer;
	}

	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}
</style>
