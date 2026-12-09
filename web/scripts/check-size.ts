// Fails when the app's own JavaScript in dist/assets exceeds the gzipped budget.
// The map libraries are excluded: MapLibre, pmtiles and @protomaps/basemaps. They are
// large and unavoidable, so the build puts them in one chunk whose file name starts with
// "maplibre" (vite.config.ts).
import { readdirSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const budgetKb = 40;
const assets = new URL('../dist/assets/', import.meta.url);

const files = readdirSync(assets).filter((f) => f.endsWith('.js') && !f.startsWith('maplibre'));
let total = 0;
for (const file of files) {
  const size = gzipSync(readFileSync(new URL(file, assets))).length;
  total += size;
  console.log(`${kb(size)}  ${file}`);
}
console.log(`${kb(total)}  total (gzip, map libraries excluded), budget ${budgetKb} KB`);

if (total > budgetKb * 1024) {
  console.error(`App JS is over the ${budgetKb} KB budget.`);
  process.exit(1);
}

function kb(bytes: number): string {
  return `${(bytes / 1024).toFixed(1)} KB`.padStart(9);
}
