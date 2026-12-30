```javascript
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
const seenFile = path.join(dataDirectory, 'seen.json');
const sentFile = path.join(dataDirectory, 'sent.json');

const discordUrl =
	`https://discord.com/api/v10/channels/${channelId}/messages`;

const separator = '--------------------';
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
		const urlPath = url.pathname.toLowerCase();

		return (
			urlPath.includes('/thumbnails/') ||
			urlPath.includes('/thumbnail_') ||
			urlPath.includes('/thumbnail.')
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

function loadTracking(file) {
	if (!fs.existsSync(file)) {
		return new Set();
	}

	const data = JSON.parse(fs.readFileSync(file, 'utf8'));

	if (!Array.isArray(data)) {
		fail(`${path.basename(file)} must contain a JSON array.`);
	}

	return new Set(data.map((id) => String(id)));
}

const seenIds = loadTracking(seenFile);
const sentIds = loadTracking(sentFile);

function saveTracking(file, ids) {
	fs.writeFileSync(
		file,
		JSON.stringify([...ids], null, 2) + '\n',
		'utf8'
	);
}

function markSeen(postId) {
	seenIds.add(String(postId));
	saveTracking(seenFile, seenIds);
}

function markSent(postId) {
	sentIds.add(String(postId));
	saveTracking(sentFile, sentIds);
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

// Prefer the original media.
// Use the preview URL only as a fallback.
function getArtworkUrl(post) {
	const original = post.files?.original || post.file_url;

	if (isValidHttpUrl(original) && !isThumbnailUrl(original)) {
		return original;
	}

	const preview = post.files?.preview;

	if (isValidHttpUrl(preview)) {
		return preview;
	}

	return null;
}

// Build clickable links without including preview thumbnails.
function getLinks(post) {
	const candidates = [
		`https://kurosearch.com/post?id=${post.id}`,
		...(Array.isArray(post.links) ? post.links : []),
		post.files?.original,
		post.files?.sample,
		post.file_url
	];

	const previewUrl = post.files?.preview;

	const links = candidates.filter((value) => {
		if (!isValidHttpUrl(value)) return false;
		if (value === previewUrl) return false;
		if (isThumbnailUrl(value)) return false;

		return true;
	});

	return [...new Set(links)];
}

// Create metadata and append the media URL as ordinary message content.
// Discord can then generate its own automatic media preview.
function makePostMessage(post, artworkUrl) {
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
		lines.push(`**Artists:** ${metadata.artists.join(', ')}`);
	}

	if (metadata.characters?.length) {
		lines.push(`**Characters:** ${metadata.characters.join(', ')}`);
	}

	if (metadata.copyrights?.length) {
		lines.push(`**Copyrights:** ${metadata.copyrights.join(', ')}`);
	}

	if (metadata.tags?.length) {
		lines.push(`Tags: ${metadata.tags.join(', ')}`);
	}

	// The plain URL allows Discord to generate its own media preview.
	if (artworkUrl) {
		lines.push('');
		lines.push(artworkUrl);
	}

	return lines.join('\n');
}

// Create one separate links message.
function makeLinksMessage(links) {
	if (links.length === 0) {
		return '🔗\nNo additional links available.';
	}

	return [
		'🔗',
		...links.map((link, index) => `Link ${index + 1}: ${link}`)
	].join('\n');
}

async function sendDiscordMessage({
	content,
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

		// Only suppress previews in the links message.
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
		'data/discord-status.json',
		'data/seen.json',
		'data/sent.json'
	]);

	const changes = spawnSync('git', [
		'diff',
		'--cached',
		'--quiet'
	]);

	if (changes.status === 0) {
		console.log('No queue, status, or tracking changes to commit.');
		return;
	}

	if (changes.status !== 1) {
		fail('Could not check Git changes.');
	}

	execFileSync('git', [
		'commit',
		'-m',
		'Update Discord delivery status and tracking'
	]);

	execFileSync('git', ['push', 'origin', 'HEAD:main']);

	console.log('Updated Discord status, queue, and tracking on GitHub.');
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

			// Seen means the sender has started processing this post.
			markSeen(post.id);

			const artworkUrl = getArtworkUrl(post);
			const message = makePostMessage(post, artworkUrl);
			const links = getLinks(post);
			const linksMessage = makeLinksMessage(links);

			const delivery = prepareDelivery(
				post,
				message,
				artworkUrl,
				links,
				linksMessage
			);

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

			// MESSAGE 2: Metadata and automatically generated media preview.
			if (!delivery.metadata_sent) {
				await sendDiscordMessage({
					content: message
				});

				delivery.metadata_sent = true;
				saveState(favourites);

				console.log(
					`Metadata and media URL sent for post ${post.id}.`
				);

				if (simulateFailureAfterMetadata) {
					fail(
						'TEST: Simulated failure after metadata checkpoint.'
					);
				}
			}

			// MESSAGE 3: Numbered clickable links without previews.
			if (!delivery.links_sent) {
				await sendDiscordMessage({
					content: linksMessage,
					suppressEmbeds: true
				});

				delivery.links_sent = true;
				saveState(favourites);

				console.log(`Links sent for post ${post.id}.`);
			}

			// All messages succeeded. Mark Sent before removing the favourite.
			markSent(post.id);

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
		// Save tracking even if sending fails partway through.
		saveTracking(seenFile, seenIds);
		saveTracking(sentFile, sentIds);

		commitQueueChanges();
	}
}

main().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
```
