```javascript
import fs from 'node:fs';
import path from 'node:path';

const dataDirectory = path.join(process.cwd(), 'data');

const seenFile = path.join(dataDirectory, 'seen.json');
const sentFile = path.join(dataDirectory, 'sent.json');

function clearTrackingFile(file) {
	fs.writeFileSync(
		file,
		JSON.stringify([], null, 2) + '\n',
		'utf8'
	);

	console.log(`Cleared ${path.basename(file)}.`);
}

if (!fs.existsSync(dataDirectory)) {
	throw new Error('The data directory does not exist.');
}

clearTrackingFile(seenFile);
clearTrackingFile(sentFile);

console.log('Seen and Sent tracking has been cleared.');
```
