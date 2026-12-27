
<script lang="ts">
	import { onMount } from 'svelte';
	import '#lib/logic/firebase/firebase';

	import { resolve } from '$app/paths';
	import ConfirmDialog from '#lib/components/kurosearch/dialog-confirm/ConfirmDialog.svelte';
	import SettingsJsonView from '#lib/components/kurosearch/settings-json-view/SettingsJsonView.svelte';
	import Supertag from '#lib/components/kurosearch/supertag/Supertag.svelte';
	import PageList from '#lib/components/pure/page-generic/PageGeneric.svelte';
	import Preference from '#lib/components/pure/preference/Preference.svelte';
	import TextButton from '#lib/components/pure/button-text/TextButton.svelte';
	import { type IndexedPost } from '#lib/indexeddb/idb';
	import { loadFile, saveFile, type SettingsObject } from '#lib/logic/file-utils';
	import { signIn, signOut } from '#lib/logic/firebase/authentication';
	import { migrateFirebaseStorageToDriveIfNeeded } from '#lib/logic/firebase/drive-migration';
	import { getSettingsFromDriveBackup, loadDriveBackup } from '#lib/logic/firebase/drive-storage';
	import { buildSettingsObject, queueDriveBackupSync } from '#lib/logic/firebase/drive-sync';
	import { getSettingsAndSupertags } from '#lib/logic/firebase/storage';
	import { favouritePostsStore } from '#lib/store/favourite-posts.state.svelte';
	import firebaseLoggedIn from '#lib/store/firebase-login-store';
	import { StorageKey } from '#lib/store/storage-keys';
	import { semiPersistentStorage } from '#lib/store/generic/storage-semi.svelte';
	import {
		activeTags,
		activeSupertags,
		blockedContent,
		filter,
		resultColumns,
		sort,
		supertags,
		theme
	} from '#lib/store';
	import { removeByName, setByName } from '#lib/logic/array-ops';
	import EditSupertagDialog from '#lib/components/kurosearch/dialog-edit-supertag/EditSupertagDialog.svelte';
	import ApiCredentialInput from '../preferences/ApiCredentialInput.svelte';
	import { parseNumber } from '#lib/store/persistent.state.svelte';
	import {
		loadKurosearchLibrary,
		deleteLibraryItem,
		type CloudSupertag
	} from '#lib/github-library';
	import { getFirstPage } from '#lib/logic/search.svelte';

	let showEditDialog = $state(false);
	let showDeleteDialog = $state(false);
	let selectedSupertag = $state<kurosearch.Supertag | undefined>();

	let cloudSupertags = $state<CloudSupertag[]>([]);
	let cloudLibraryLoading = $state(false);
	let cloudLibraryStatus = $state<string | undefined>(undefined);
	let cloudLibraryError = $state<string | undefined>(undefined);
	let selectedCloudSupertag = $state<CloudSupertag | undefined>(undefined);
	let showCloudSupertagDeleteDialog = $state(false);

	const refreshCloudSupertags = async () => {
		cloudLibraryLoading = true;
		cloudLibraryError = undefined;

		try {
			const library = await loadKurosearchLibrary();
			cloudSupertags = library.supertags;
			cloudLibraryStatus = `Loaded ${cloudSupertags.length} Cloud Supertag(s).`;
		} catch (error) {
			cloudLibraryError =
				error instanceof Error ? error.message : 'Could not load Cloud Supertags.';
		} finally {
			cloudLibraryLoading = false;
		}
	};

	const loadCloudSupertag = async (cloudSupertag: CloudSupertag) => {
		cloudLibraryError = undefined;
		cloudLibraryStatus = undefined;

		try {
			// Restore the saved Supertag and its search configuration.
			activeTags.reset();
			activeSupertags.value = [
				{
					name: cloudSupertag.name,
					description: cloudSupertag.description,
					tags: cloudSupertag.tags
				}
			];

			sort.value = { ...cloudSupertag.sort };
			filter.value = { ...cloudSupertag.filter };
			blockedContent.value = { ...cloudSupertag.blocked_content };

			// Run the restored search from the beginning.
			await getFirstPage();

			cloudLibraryStatus = `Loaded "${cloudSupertag.name}".`;
		} catch (error) {
			cloudLibraryError =
				error instanceof Error ? error.message : 'Could not load this Cloud Supertag.';
		}
	};

	const confirmDeleteCloudSupertag = (cloudSupertag: CloudSupertag) => {
		selectedCloudSupertag = cloudSupertag;
		showCloudSupertagDeleteDialog = true;
	};

	const deleteCloudSupertag = async () => {
		if (!selectedCloudSupertag) return;

		cloudLibraryError = undefined;
		cloudLibraryStatus = undefined;

		try {
			const deleted = await deleteLibraryItem(
				'supertags',
				selectedCloudSupertag.id
			);

			if (!deleted) {
				throw new Error('GitHub did not accept the delete request.');
			}

			cloudLibraryStatus = `Delete requested for "${selectedCloudSupertag.name}".`;
			selectedCloudSupertag = undefined;

			// GitHub Actions needs a moment to update the JSON file.
			await new Promise((resolve) => setTimeout(resolve, 5000));
			await refreshCloudSupertags();
		} catch (error) {
			cloudLibraryError =
				error instanceof Error ? error.message : 'Could not delete this Cloud Supertag.';
		}
	};

	onMount(() => {
		void refreshCloudSupertags();
	});

	const getSettingsObject = (): SettingsObject =>
		buildSettingsObject(supertags.value, favouritePostsStore.posts);

	const applySettingsObject = async (config: SettingsObject) => {
		semiPersistentStorage.localStorageEnabled = config[StorageKey.LocalStorageEnabled];
		theme.value = config[StorageKey.Theme];
		blockedContent.value = config[StorageKey.BlockedContent];
		resultColumns.value = parseNumber(config[StorageKey.ResultColumns]);
		supertags.value = config[StorageKey.Supertags].items;
		await favouritePostsStore.restoreAll(
			normalizeIndexedPosts(config[StorageKey.Favourites] ?? [])
		);
	};

	const normalizeIndexedPosts = (posts: IndexedPost[]): IndexedPost[] =>
		posts.map((post) => ({
			...post,
			indexedAt: post.indexedAt ? new Date(post.indexedAt) : new Date()
		}));

	let cloudStatusMessage = $state<string | undefined>(undefined);
	let cloudErrorMessage = $state<string | undefined>(undefined);
	let localSettingsPreview = $state<string | undefined>(undefined);
	let firebaseSettingsPreview = $state<string | undefined>(undefined);
	let cloudSettingsPreview = $state<string | undefined>(undefined);
	let firebaseStatusMessage = $state<string | undefined>(undefined);
	let firebaseErrorMessage = $state<string | undefined>(undefined);

	const resetCloudMessages = () => {
		cloudStatusMessage = undefined;
		cloudErrorMessage = undefined;
	};

	const resetFirebaseMessages = () => {
		firebaseStatusMessage = undefined;
		firebaseErrorMessage = undefined;
	};

	const getErrorMessage = (error: unknown) => {
		if (error instanceof Error) {
			return error.message;
		}

		return 'Google Drive action failed. Please try again.';
	};

	const connectGoogle = async () => {
		resetCloudMessages();

		try {
			await signIn();
			cloudStatusMessage = 'Connected Firebase account.';
		} catch (error) {
			cloudErrorMessage = getErrorMessage(error);
		}
	};

	const disconnectGoogle = async () => {
		resetCloudMessages();

		try {
			await signOut();
			cloudStatusMessage = 'Signed out of Firebase account.';
		} catch (error) {
			cloudErrorMessage = getErrorMessage(error);
		}
	};

	const loadCloudBackup = async () => {
		resetCloudMessages();

		try {
			await migrateFirebaseStorageToDriveIfNeeded();

			const backup = await loadDriveBackup();
			if (!backup) {
				cloudStatusMessage = 'No cloud backup was found.';
				return;
			}

			const settings = getSettingsFromDriveBackup(backup);
			if (settings) {
				await applySettingsObject(settings);
			}

			cloudStatusMessage = 'Loaded backup from Google Drive.';
		} catch (error) {
			cloudErrorMessage = getErrorMessage(error);
		}
	};

	const saveCloudBackup = async () => {
		resetCloudMessages();

		try {
			await migrateFirebaseStorageToDriveIfNeeded();
			await queueDriveBackupSync(supertags.value, favouritePostsStore.posts);
			cloudStatusMessage = 'Saved backup to Google Drive.';
		} catch (error) {
			cloudErrorMessage = getErrorMessage(error);
		}
	};

	const exportConfig = async () => {
		try {
			const config = getSettingsObject();
			const content = JSON.stringify(config, undefined, 2);
			await saveFile(content);
		} catch (err) {
			console.error(err);
		}
	};

	const importConfig = async () => {
		try {
			const content = await loadFile();
			const config = JSON.parse(content) as SettingsObject;
			await applySettingsObject(config);
		} catch (err) {
			console.error(err);
		}
	};

	const viewSettings = () => {
		localSettingsPreview = JSON.stringify(getSettingsObject(), undefined, 2);
	};

	const viewStoredSettings = async () => {
		resetCloudMessages();

		try {
			const backup = await loadDriveBackup();
			if (!backup) {
				cloudSettingsPreview = undefined;
				cloudStatusMessage = 'No stored Google Drive backup was found.';
				return;
			}

			cloudSettingsPreview = JSON.stringify(backup, undefined, 2);
			cloudStatusMessage = 'Loaded stored backup from Google Drive.';
		} catch (error) {
			cloudErrorMessage = getErrorMessage(error);
		}
	};

	const viewFirebaseBackup = async () => {
		resetFirebaseMessages();

		try {
			const backup = await getSettingsAndSupertags();
			if (!backup.settings && (!backup.supertags || backup.supertags.length === 0)) {
				firebaseSettingsPreview = undefined;
				firebaseStatusMessage = 'No legacy Firebase backup was found.';
				return;
			}

			firebaseSettingsPreview = JSON.stringify(
				{
					preferences: backup.settings,
					supertags: backup.supertags ?? []
				},
				undefined,
				2
			);
			firebaseStatusMessage = 'Loaded legacy Firebase backup.';
		} catch (error) {
			firebaseErrorMessage = getErrorMessage(error);
		}
	};

	let showCloudPullDialog = $state(false);
	let showCloudPushDialog = $state(false);
	let showResetDialog = $state(false);
</script>

<svelte:head>
	<title>kurosearch - Account</title>
	<meta name="description" content="All of your account data is available on this page." />
</svelte:head>

<PageList title="Account">
	<Preference
		title="API Key"
		description="Use your own API key to rule34.xxx. This can speed up loading times. Having your own key makes you unaffected by some issues."
	>
		<ApiCredentialInput />
		<span>
			How to get an API key? Check here:
			<a href={resolve('/help') + '#using-your-own-api-key'}>
				Documentation &gt; Using your own API key
			</a>
		</span>
	</Preference>

	<Preference
		title="Supertags"
		description="Supertags are groups of tags that you can create to organize your searches. Can be created from main search page."
	>
		{#if supertags.value.length === 0}
			<p>
				You don't have any supertags yet. You can create them when you have more than one tag
				active.
			</p>
			<p>
				NOTE: If you had supertags before, please try signing in with Google below and loading them.
			</p>
		{/if}

		<ul>
			{#each supertags.value as supertag (supertag.name)}
				<Supertag
					{supertag}
					onremove={() => {
						selectedSupertag = supertag;
						showDeleteDialog = true;
					}}
					onedit={() => {
						selectedSupertag = supertag;
						showEditDialog = true;
					}}
				/>
			{/each}
		</ul>

		<ConfirmDialog
			bind:open={showDeleteDialog}
			title="Delete Supertag"
			warning="Are you sure? You will not be able to undo it."
			labelCancel="No, keep it!"
			labelConfirm="Yes, delete it."
			onconfirm={() => {
				if (selectedSupertag === undefined) {
					throw new Error('Failed to delete Supertag');
				}
				removeByName(supertags.value, selectedSupertag.name);
				selectedSupertag = undefined;
			}}
		/>

		<EditSupertagDialog
			bind:open={showEditDialog}
			supertag={selectedSupertag}
			onedit={(newSupertag) => {
				if (selectedSupertag === undefined) {
					throw new Error('Failed to delete Supertag');
				}
				setByName(supertags.value, newSupertag, selectedSupertag.name);
				selectedSupertag = undefined;
			}}
		/>
	</Preference>

	<Preference
		title="Cloud Supertags"
		description="Supertags saved in your shared GitHub library. These are available whenever you open Kurosearch."
	>
		<div class="cloud-library-heading">
			<strong>{cloudSupertags.length} saved</strong>
			<TextButton
				class="mixin-primary"
				title="Refresh Cloud Supertags"
				onclick={refreshCloudSupertags}
				disabled={cloudLibraryLoading}
			>
				{cloudLibraryLoading ? 'Refreshing...' : 'Refresh'}
			</TextButton>
		</div>

		{#if cloudLibraryLoading && cloudSupertags.length === 0}
			<p>Loading Cloud Supertags...</p>
		{:else if cloudSupertags.length === 0 && !cloudLibraryError}
			<p>No Cloud Supertags found yet.</p>
		{/if}

		{#each cloudSupertags as cloudSupertag (cloudSupertag.id)}
			<div class="cloud-supertag">
				<div class="cloud-supertag-info">
					<strong>{cloudSupertag.name}</strong>
					<small>{cloudSupertag.tags.length} tags</small>
					{#if cloudSupertag.description}
						<span>{cloudSupertag.description}</span>
					{/if}
				</div>

				<div class="cloud-supertag-actions">
					<TextButton
						class="mixin-primary"
						title="Load this Cloud Supertag and restore its search settings."
						onclick={() => loadCloudSupertag(cloudSupertag)}
					>
						Load
					</TextButton>
					<TextButton
						class="mixin-accent"
						title="Delete this Cloud Supertag from GitHub."
						onclick={() => confirmDeleteCloudSupertag(cloudSupertag)}
					>
						Delete
					</TextButton>
				</div>
			</div>
		{/each}

		{#if cloudLibraryStatus}
			<p class="cloud-status">{cloudLibraryStatus}</p>
		{/if}
		{#if cloudLibraryError}
			<p class="cloud-error">{cloudLibraryError}</p>
		{/if}
	</Preference>

	<ConfirmDialog
		bind:open={showCloudSupertagDeleteDialog}
		title="Delete Cloud Supertag"
		warning="This will permanently delete this Cloud Supertag from your GitHub library. Your local Supertag will not be affected."
		labelConfirm="Yes, delete it."
		labelCancel="Cancel"
		onconfirm={deleteCloudSupertag}
	/>

	<Preference
		title="Import/Export Current Settings"
		description="Load and save preferences and supertags to and from a file."
	>
		<div class="button-row">
			<TextButton class="mixin-primary" title="Save your data to a file." onclick={exportConfig}>
				<span class="codicon codicon-file">Download Config File</span>
			</TextButton>
			<TextButton
				class="mixin-primary"
				title="Restore your settings from a config file."
				onclick={importConfig}
			>
				<span class="codicon codicon-file">Load Config File</span>
			</TextButton>
			<TextButton
				class="mixin-primary"
				title="View current settings as JSON."
				onclick={viewSettings}
			>
				<span class="codicon codicon-code">View Settings</span>
			</TextButton>
			<TextButton
				title="Delete all your data."
				class="mixin-accent"
				onclick={() => {
					showResetDialog = true;
				}}
			>
				Reset Data
			</TextButton>
		</div>
		{#if localSettingsPreview}
			<SettingsJsonView
				jsonText={localSettingsPreview}
				fileName="kurosearch.config.json"
				onclose={() => {
					localSettingsPreview = undefined;
				}}
			/>
		{/if}
	</Preference>

	<Preference
		title="Google Drive Backup"
		description="Manually load and save preferences, supertags and favourites to Google Drive."
	>
		<div class="button-row">
			{#if $firebaseLoggedIn}
				<TextButton title="Sign out" class="mixin-primary" onclick={disconnectGoogle}>
					Sign Out
				</TextButton>
				<TextButton
					class="mixin-primary"
					title="Load Settings"
					onclick={() => {
						resetCloudMessages();
						showCloudPullDialog = true;
					}}
				>
					<span class="codicon codicon-cloud-download">Load Settings</span>
				</TextButton>
				<TextButton
					class="mixin-primary"
					title="Save settings"
					onclick={() => {
						resetCloudMessages();
						showCloudPushDialog = true;
					}}
				>
					<span class="codicon codicon-cloud-upload">Save Settings</span>
				</TextButton>
				<TextButton
					class="mixin-primary"
					title="View settings currently stored in Google Drive."
					onclick={viewStoredSettings}
				>
					<span class="codicon codicon-code">View Stored Settings</span>
				</TextButton>
			{:else}
				<TextButton title="Sign in with Google" class="mixin-accent" onclick={connectGoogle}>
					Login with Google
				</TextButton>
			{/if}
		</div>

		{#if cloudErrorMessage}
			<p class="cloud-error">{cloudErrorMessage}</p>
		{/if}
		{#if cloudStatusMessage}
			<p class="cloud-status">{cloudStatusMessage}</p>
		{/if}
		{#if cloudSettingsPreview}
			<SettingsJsonView
				jsonText={cloudSettingsPreview}
				fileName="kurosearch-appdata-v1.json"
				onclose={() => {
					cloudSettingsPreview = undefined;
				}}
			/>
		{/if}
	</Preference>

	<Preference title="Favourites" description="Your favourite posts.">
		<a href={resolve('/favourites')}> View Favourites</a>
	</Preference>

	<Preference
		title="[LEGACY] Firebase Backup"
		description="View your old firebase backup. Useful if you need to migrate some things manually."
	>
		<div class="button-row">
			<TextButton
				class="mixin-primary"
				title="View settings currently stored in Firebase (legacy, may be empty if you have used Google Drive backup features)."
				onclick={viewFirebaseBackup}
				disabled={!$firebaseLoggedIn}
			>
				<span class="codicon codicon-code">View Firebase Backup</span>
			</TextButton>
		</div>
		{#if firebaseErrorMessage}
			<p class="cloud-error">{firebaseErrorMessage}</p>
		{/if}
		{#if firebaseStatusMessage}
			<p class="cloud-status">{firebaseStatusMessage}</p>
		{/if}
		{#if firebaseSettingsPreview}
			<SettingsJsonView
				jsonText={firebaseSettingsPreview}
				fileName="kurosearch-firebase-legacy-backup.json"
				onclose={() => {
					firebaseSettingsPreview = undefined;
				}}
			/>
		{/if}
	</Preference>
</PageList>

<ConfirmDialog
	bind:open={showCloudPullDialog}
	title="Load Data"
	warning="This will replace all your current settings with settings saved online. Are you sure you want to do that?"
	labelConfirm="Yes, load settings."
	labelCancel="Cancel"
	onconfirm={loadCloudBackup}
/>

<ConfirmDialog
	bind:open={showCloudPushDialog}
	title="Save data online"
	warning="This will save the current settings and supertags online. BUT it will also overwrite anything currently stored in the cloud. Are you sure you want to do this?"
	labelConfirm="Yes, backup online"
	labelCancel="Cancel"
	onconfirm={saveCloudBackup}
/>

<ConfirmDialog
	bind:open={showResetDialog}
	title="Delete Data"
	warning="This will delete all your data. This includes supertags. You will not be able to recover it. Are you sure you want to delete it?"
	labelConfirm="Yes, delete it."
	labelCancel="Cancel"
	onconfirm={supertags.reset}
/>

<style>
	ul {
		width: 100%;
	}

	p {
		margin-block-end: var(--grid-gap);
	}

	.button-row {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}

	.cloud-library-heading {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		margin-bottom: var(--grid-gap);
	}

	.cloud-supertag {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding-block: var(--grid-gap);
		border-bottom: 1px solid var(--background-2);
	}

	.cloud-supertag-info {
		display: flex;
		flex-direction: column;
		gap: 4px;
		min-width: 0;
	}

	.cloud-supertag-info small {
		color: var(--foreground-2);
	}

	.cloud-supertag-info span {
		overflow-wrap: anywhere;
	}

	.cloud-supertag-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		flex-shrink: 0;
	}

	.cloud-status {
		color: var(--foreground-2);
	}

	.cloud-error {
		color: var(--error);
	}

	@media (max-width: 520px) {
		.cloud-supertag {
			align-items: flex-start;
			flex-direction: column;
		}
	}
</style>
