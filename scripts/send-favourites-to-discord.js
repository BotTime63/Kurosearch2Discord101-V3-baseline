
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';

const botToken = process.env.DISCORD_BOT_TOKEN;
const channelId = process.env.DISCORD_CHANNEL_ID;

const simulateFailureAfterMetadata =
	process.env.SIMULATE_FAILURE_AFTER_METADATA === 'true';

const dataDirectory = path.join(process.cwd(), 'data');
const dataFile = path.join(dataDirectory, 'favourites.json');
const statusFile = path.join(dataDirectory, 'discord-status.json');

const discordUrl =
	`https://discord.com/api/v10/channels/${channelId}/messages`;

const separator = '--------------------';

// Discord message flags.
const SUPPRESS_EMBEDS = 4;

function fail(message) {
	throw new Error(message);
}

function isValidHttpUrl(value) {
	if (typeof value !== 'string') return false;

	try {
		const url = new URL(value);
		return url.protocol === 'https:' || url.protocol === 'http:';
	} catch {
		return false;
	}
}

function isThumbnailUrl(value) {
	if (typeof value !== 'string') return false;

	try {
		const url = new URL(value);
		const path = url.pathname.toLowerCase();

		return (
			path.includes('/thumbnails/') ||
			path.includes('/thumbnail_') ||
			path.includes('/thumbnail.')
		);
	} catch {
		return false;
	}
}

function loadStatus() {
	if (!fs.existsSync(statusFile)) {
		return {
			status: 'idle',
			queue_count: 0,
			last_attempt_at: null,
			last_success_at: null,
			last_message: 'No Discord send has been recorded yet.',
			failed_post_id: null,
			completed_posts: 0,
			previous_post_completed: false
		};
	}

	return JSON.parse(fs.readFileSync(statusFile, 'utf8'));
}

let status = loadStatus();

if (typeof status.previous_post_completed !== 'boolean') {
	status.previous_post_completed = false;
}

function saveFavourites(favourites) {
	fs.writeFileSync(
		dataFile,
		JSON.stringify(favourites, null, 2) + '\n',
		'utf8'
	);
}

function saveStatus() {
	fs.writeFileSync(
		statusFile,
		JSON.stringify(status, null, 2) + '\n',
		'utf8'
	);
}

function saveState(favourites) {
	status.queue_count = favourites.length;
	saveFavourites(favourites);
	saveStatus();
}

// Select the original artwork for the Discord image embed.
// Never use the preview or thumbnail as the main artwork.
function getArtworkUrl(post) {
	const original = post.files?.original || post.file_url;

	if (!isValidHttpUrl(original)) {
		return null;
	}

	if (isThumbnailUrl(original)) {
		return null;
	}

	return original;
}

// Build the clickable links list.
// Preview and thumbnail URLs are deliberately excluded.
function getLinks(post) {
	const previewUrl = post.files?.preview;

	const candidates = [
		`https://kurosearch.com/post?id=${post.id}`,
		...(Array.isArray(post.links) ? post.links : []),
		post.files?.original,
		post.files?.sample,
		post.file_url
	];

	const links = candidates.filter((value) => {
		if (!isValidHttpUrl(value)) return false;

		if (value === previewUrl) return false;

		if (isThumbnailUrl(value)) return false;

		return true;
	});

	return [...new Set(links)];
}

// Create the metadata text shown above the artwork.
function makePostMessage(post) {
	const metadata =
		post.metadata && typeof post.metadata === 'object'
			? post.metadata
			: {};

	if (
		!Number.isInteger(metadata.random_number) ||
		metadata.random_number < 1 ||
		metadata.random_number > 999
	) {
		metadata.random_number = Math.floor(Math.random() * 999) + 1;
		post.metadata = metadata;
	}

	const lines = [
		`**${metadata.random_number}**`,
		`**${post.id}**`,
		`Title: ${metadata.title || `Kurosearch Post ${post.id}`}`,
		`Score: ${metadata.score ?? 'Unknown'}`
	];

	if (
		metadata.rating &&
		String(metadata.rating).toLowerCase() !== 'unknown'
	) {
		lines.push(`Rating: ${metadata.rating}`);
	}

	if (metadata.artists?.length) {
		lines.push(`Artists: ${metadata.artists.join(', ')}`);
	}

	if (metadata.characters?.length) {
		lines.push(`Characters: ${metadata.characters.join(', ')}`);
	}

	if (metadata.copyrights?.length) {
		lines.push(`Copyrights: ${metadata.copyrights.join(', ')}`);
	}

	if (metadata.tags?.length) {
		lines.push(`Tags: ${metadata.tags.join(', ')}`);
	}

	return lines.join('\n');
}

// Build one separate links message.
function makeLinksMessage(links) {
	if (links.length === 0) {
		return '🔗\nNo additional links available.';
	}

	return [
		'🔗',
		...links.map((link, index) => `Link ${index + 1}: ${link}`)
	].join('\n');
}

// Send a Discord message with optional artwork embed and preview suppression.
async function sendDiscordMessage({
	content,
	embeds = [],
	suppressEmbeds = false
}) {
	if (content.length > 2000) {
		fail('A Discord message exceeded the 2000-character limit.');
	}

	for (let attempt = 1; attempt <= 6; attempt++) {
		const payload = {
			content,
			allowed_mentions: { parse: [] }
		};

		if (embeds.length > 0) {
			payload.embeds = embeds;
		}

		if (suppressEmbeds) {
			payload.flags = SUPPRESS_EMBEDS;
		}

		const response = await fetch(discordUrl, {
			method: 'POST',
			headers: {
				Authorization: `Bot ${botToken}`,
				'Content-Type': 'application/json'
			},
			body: JSON.stringify(payload)
		});

		if (response.ok) {
			return;
		}

		if (response.status === 429) {
			const result = await response.json();
			const waitSeconds = Number(result.retry_after) || 2;

			console.log(
				`Discord rate limit. Waiting ${waitSeconds} seconds...`
			);

			await new Promise((resolve) =>
				setTimeout(resolve, waitSeconds * 1000)
			);

			continue;
		}

		const errorText = await response.text();

		fail(`Discord returned ${response.status}: ${errorText}`);
	}

	fail('Discord rate limit retries exceeded.');
}

// Create a fingerprint that changes whenever the actual delivery changes.
function getFingerprint(post, message, artworkUrl, links, linksMessage) {
	const content = JSON.stringify({
		id: post.id,
		message,
		artworkUrl,
		links,
		linksMessage
	});

	return createHash('sha256')
		.update(content)
		.digest('hex');
}

// Prepare durable checkpoints so failed runs can resume safely.
function prepareDelivery(post, message, artworkUrl, links, linksMessage) {
	const fingerprint = getFingerprint(
		post,
		message,
		artworkUrl,
		links,
		linksMessage
	);

	const existing = post.discord_delivery;

	if (!existing || existing.fingerprint !== fingerprint) {
		post.discord_delivery = {
			fingerprint,
			separator_sent: false,
			metadata_sent: false,
			links_sent: false
		};
	}

	return post.discord_delivery;
}

function commitQueueChanges() {
	execFileSync('git', [
		'config',
		'user.name',
		'github-actions[bot]'
	]);

	execFileSync('git', [
		'config',
		'user.email',
		'41898282+github-actions[bot]@users.noreply.github.com'
	]);

	execFileSync('git', [
		'add',
		'data/favourites.json',
		'data/discord-status.json'
	]);

	const changes = spawnSync('git', [
		'diff',
		'--cached',
		'--quiet'
	]);

	if (changes.status === 0) {
		console.log('No queue or status changes to commit.');
		return;
	}

	if (changes.status !== 1) {
		fail('Could not check Git changes.');
	}

	execFileSync('git', [
		'commit',
		'-m',
		'Update Discord delivery status and queue'
	]);

	execFileSync('git', ['push', 'origin', 'HEAD:main']);

	console.log('Updated Discord status and queue on GitHub.');
}

async function main() {
	let favourites = [];

	try {
		if (!botToken || !channelId) {
			fail('Missing Discord bot token or channel ID secret.');
		}

		if (fs.existsSync(dataFile)) {
			favourites = JSON.parse(
				fs.readFileSync(dataFile, 'utf8')
			);
		}

		if (!Array.isArray(favourites)) {
			fail('favourites.json must contain a JSON array.');
		}

		status = {
			...status,
			status: 'running',
			queue_count: favourites.length,
			last_attempt_at: new Date().toISOString(),
			last_message: 'Discord sending is in progress.',
			failed_post_id: null,
			completed_posts: 0
		};

		saveState(favourites);

		if (favourites.length === 0) {
			status.status = 'success';
			status.last_message = 'No favourites waiting to be sent.';
			saveState(favourites);

			console.log('No favourites waiting to be sent.');
			return;
		}

		console.log(`Found ${favourites.length} queued favourites.`);

		let completedCount = 0;

		while (favourites.length > 0) {
			const post = favourites[0];

			if (!post || !post.id) {
				fail('Found a favourite with a missing post ID.');
			}

			console.log(`Preparing Kurosearch post ${post.id}...`);

			const message = makePostMessage(post);
			const artworkUrl = getArtworkUrl(post);
			const links = getLinks(post);
			const linksMessage = makeLinksMessage(links);

			const delivery = prepareDelivery(
				post,
				message,
				artworkUrl,
				links,
				linksMessage
			);

			// Save checkpoints before sending anything.
			saveState(favourites);

			// MESSAGE 1: Separator.
			if (!delivery.separator_sent) {
				await sendDiscordMessage({
					content: separator
				});

				delivery.separator_sent = true;
				saveState(favourites);

				console.log(`Separator sent for post ${post.id}.`);
			}

			// MESSAGE 2: Metadata and original artwork together.
			if (!delivery.metadata_sent) {
				const embeds = artworkUrl
					? [
							{
								image: {
									url: artworkUrl
								}
							}
						]
					: [];

				await sendDiscordMessage({
					content: message,
					embeds
				});

				delivery.metadata_sent = true;
				saveState(favourites);

				console.log(
					`Metadata and artwork sent for post ${post.id}.`
				);

				// Controlled test: fail after metadata is checkpointed.
				if (simulateFailureAfterMetadata) {
					fail(
						'TEST: Simulated failure after metadata checkpoint.'
					);
				}
			}

			// MESSAGE 3: Numbered clickable links.
			// Suppress embeds so URLs do not create unwanted image previews.
			if (!delivery.links_sent) {
				await sendDiscordMessage({
					content: linksMessage,
					suppressEmbeds: true
				});

				delivery.links_sent = true;
				saveState(favourites);

				console.log(`Links sent for post ${post.id}.`);
			}

			// All three messages succeeded. Remove the favourite.
			favourites.shift();

			completedCount++;

			status.completed_posts = completedCount;
			status.last_success_at = new Date().toISOString();
			status.last_message = `Post ${post.id} sent successfully.`;
			status.failed_post_id = null;
			status.previous_post_completed = true;

			saveState(favourites);

			console.log(
				`Post ${post.id} completed. ${favourites.length} remaining.`
			);
		}

		status.status = 'success';
		status.last_message =
			`Successfully sent ${completedCount} favourites.`;

		status.failed_post_id = null;

		saveState(favourites);

		console.log(
			`Finished. Successfully sent ${completedCount} posts.`
		);
	} catch (error) {
		console.error('Discord sending stopped:', error.message);

		status.status = 'failure';
		status.queue_count = favourites.length;
		status.last_message = String(error.message);
		status.completed_posts = status.completed_posts || 0;

		if (favourites.length > 0) {
			status.failed_post_id = favourites[0]?.id ?? null;
		}

		saveState(favourites);

		throw error;
	} finally {
		commitQueueChanges();
	}
}

main().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
