import { mkdir, copyFile, cp } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = join(root, 'dist');
const files = [
  'index.html',
  'styles.css',
  'app.js',
  'featured-items.js',
  'countdown-config.js',
  'countdown-core.js',
  'background-giftsplosion.png',
  'giftbox.png',
  'hub-icon.png',
  'badge-check.png',
  'badge-cross.png',
  'badge-search.png',
  'badge-search-medal.png',
  'progress-character.png',
  'checklist-top-bg.png',
  'nav-cloud-left.png',
  'nav-cloud-right.png',
  'roblox-character.png',
  'roblox.png',
  'youtube.png'
];

await mkdir(output, { recursive: true });
await Promise.all(files.map((file) => copyFile(join(root, file), join(output, file))));
await cp(join(root, 'fonts'), join(output, 'fonts'), { recursive: true });
console.log('Built site in dist/');
