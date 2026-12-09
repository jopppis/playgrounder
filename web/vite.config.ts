import { Agent } from 'node:https';
import preact from '@preact/preset-vite';
import { defineConfig } from 'vitest/config';

// The dev server takes the data and base map from staging, so the app runs on real files.
const STAGING = 'https://next.leikkipuistokartta.fi';
// Node tries each of a host's addresses for 250 ms. While the dev server compiles, it can't
// see the answer in time: the IPv4 attempt times out, and where IPv6 doesn't work, the request
// fails with ETIMEDOUT. Longer attempts fix that, and reused connections make tiles faster.
const agent = new Agent({ keepAlive: true, autoSelectFamilyAttemptTimeout: 5000 });
const stagingProxy = Object.fromEntries(
  ['/data', '/tiles', '/basemap'].map((path) => [
    path,
    { target: STAGING, changeOrigin: true, agent },
  ]),
);

export default defineConfig({
  plugins: [preact()],
  build: {
    // The map libraries are one chunk of about 1 MB. scripts/check-size.ts budgets the rest.
    chunkSizeWarningLimit: 1200,
    rolldownOptions: {
      output: {
        // scripts/check-size.ts leaves out chunks whose names start with "maplibre". This one
        // holds MapLibre and the base map's libraries: pmtiles, its fallback gzip decoder
        // fflate, and @protomaps/basemaps.
        codeSplitting: {
          groups: [
            {
              name: 'maplibre',
              test: /[\\/]node_modules[\\/](maplibre-gl|pmtiles|fflate|@protomaps[\\/]basemaps)[\\/]/,
            },
          ],
        },
      },
    },
  },
  // MapLibre's worker is an ES module.
  worker: { format: 'es' },
  server: { proxy: stagingProxy },
  // The end-to-end tests run on `vite preview` and serve their own data, never staging's.
  preview: { proxy: {} },
  test: {
    include: ['src/**/*.test.{ts,tsx}'],
  },
});
