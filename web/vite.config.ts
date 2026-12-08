import preact from '@preact/preset-vite';
import { defineConfig } from 'vitest/config';

// The dev server takes the data and base map from staging, so the app runs on real files.
const STAGING = 'https://next.leikkipuistokartta.fi';
const stagingProxy = Object.fromEntries(
  ['/data', '/tiles', '/basemap'].map((path) => [path, { target: STAGING, changeOrigin: true }]),
);

export default defineConfig({
  plugins: [preact()],
  build: {
    // MapLibre is one chunk of about 1 MB. scripts/check-size.ts budgets the app's own code.
    chunkSizeWarningLimit: 1200,
    rolldownOptions: {
      output: {
        // scripts/check-size.ts leaves out chunks whose names start with "maplibre".
        codeSplitting: {
          groups: [{ name: 'maplibre', test: /[\\/]node_modules[\\/]maplibre-gl[\\/]/ }],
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
