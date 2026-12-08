// Fails when the app's own JavaScript in dist/assets exceeds the gzipped budget.
// MapLibre is excluded: it is one large, unavoidable dependency, so the build must
// put it in its own chunk whose file name starts with "maplibre".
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
console.log(`${kb(total)}  total (gzip, MapLibre excluded), budget ${budgetKb} KB`);

if (total > budgetKb * 1024) {
  console.error(`App JS is over the ${budgetKb} KB budget.`);
  process.exit(1);
}

function kb(bytes: number): string {
  return `${(bytes / 1024).toFixed(1)} KB`.padStart(9);
}
