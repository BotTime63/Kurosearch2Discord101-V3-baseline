
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const DATA_FILE = path.join(process.cwd(), 'data', 'saved-searches.json');

const collection = process.env.COLLECTION;
const operation = process.env.OPERATION;
const itemId = process.env.ITEM_ID;
const itemJson = process.env.ITEM_JSON || '{}';

const allowedCollections = ['saved_searches', 'supertags'];
const allowedOperations = ['save', 'delete'];

function fail(message) {
    console.error(`ERROR: ${message}`);
    process.exit(1);
}

if (!allowedCollections.includes(collection)) {
    fail('Invalid collection.');
}

if (!allowedOperations.includes(operation)) {
    fail('Invalid operation.');
}

if (!itemId || !itemId.trim()) {
    fail('An item ID is required.');
}

if (!fs.existsSync(DATA_FILE)) {
    fail('data/saved-searches.json does not exist.');
}

let library;

try {
    library = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
} catch (error) {
    fail(`Could not parse the library JSON: ${error.message}`);
}

if (!library || typeof library !== 'object' || Array.isArray(library)) {
    fail('The library must contain a JSON object.');
}

if (!Array.isArray(library.saved_searches) || !Array.isArray(library.supertags)) {
    fail('The library must contain saved_searches and supertags arrays.');
}

const items = library[collection];

if (operation === 'save') {
    let item;

    try {
        item = JSON.parse(itemJson);
    } catch (error) {
        fail(`Invalid item JSON: ${error.message}`);
    }

    if (!item || typeof item !== 'object' || Array.isArray(item)) {
        fail('The item must be a JSON object.');
    }

    if (typeof item.id !== 'string' || item.id.trim() !== itemId.trim()) {
        fail('The item JSON ID must match the supplied item ID.');
    }

    if (collection === 'supertags') {
        if (
            typeof item.name !== 'string' ||
            !Array.isArray(item.tags)
        ) {
            fail('A supertag must include a name and tags array.');
        }
    }

    if (collection === 'saved_searches') {
        if (
            typeof item.name !== 'string' ||
            !Array.isArray(item.active_tags) ||
            !Array.isArray(item.active_supertags) ||
            !item.sort ||
            !item.filter
        ) {
            fail('The saved search is missing required search settings.');
        }
    }

    const existingIndex = items.findIndex(
        existing => existing && existing.id === itemId
    );

    if (existingIndex >= 0) {
        items[existingIndex] = item;
        console.log(`Updated ${collection} item: ${itemId}`);
    } else {
        items.push(item);
        console.log(`Added ${collection} item: ${itemId}`);
    }
}

if (operation === 'delete') {
    const existingIndex = items.findIndex(
        existing => existing && existing.id === itemId
    );

    if (existingIndex < 0) {
        fail(`Could not find ${collection} item: ${itemId}`);
    }

    items.splice(existingIndex, 1);
    console.log(`Deleted ${collection} item: ${itemId}`);
}

fs.writeFileSync(
    DATA_FILE,
    JSON.stringify(library, null, 2) + '\n',
    'utf8'
);

execFileSync('git', ['config', 'user.name', 'github-actions[bot]']);
execFileSync('git', [
    'config',
    'user.email',
    '41898282+github-actions[bot]@users.noreply.github.com'
]);

execFileSync('git', ['add', 'data/saved-searches.json']);

const changes = execFileSync(
    'git',
    ['diff', '--cached', '--quiet'],
    { stdio: 'ignore' }
);

console.log('Library file prepared.');

try {
    execFileSync('git', [
        'commit',
        '-m',
        `Update Kurosearch library: ${collection} ${operation}`
    ], { stdio: 'inherit' });
} catch (error) {
    // Exit code 1 means there was nothing to commit.
    if (error.status !== 1) {
        throw error;
    }

    console.log('No changes to commit.');
}

execFileSync('git', ['push', 'origin', 'HEAD:main'], {
    stdio: 'inherit'
});

console.log('Kurosearch Library update completed.');
