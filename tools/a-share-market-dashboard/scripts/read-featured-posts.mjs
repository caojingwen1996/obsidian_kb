import { resolve } from 'node:path';
import { readFeaturedSnapshot } from './featured-digest.mjs';

// Called by the local service with its own vault root, never a browser-supplied path.
if (process.argv.length !== 3) throw new Error('Expected vault root');
process.stdout.write(JSON.stringify(await readFeaturedSnapshot(resolve(process.argv[2]))));
