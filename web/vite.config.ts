import { execFileSync } from 'node:child_process';
import { Agent } from 'node:https';
import { fileURLToPath } from 'node:url';
import preact from '@preact/preset-vite';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { buildVersion } from './scripts/changelog.ts';

// The dev server takes the data and base map from the live site, so the app runs on real files.
const SITE = 'https://leikkipuistokartta.fi';
// Node tries each of a host's addresses for 250 ms. While the dev server compiles, it can't
// see the answer in time: the IPv4 attempt times out, and where IPv6 doesn't work, the request
// fails with ETIMEDOUT. Longer attempts fix that, and reused connections make tiles faster.
const agent = new Agent({ keepAlive: true, autoSelectFamilyAttemptTimeout: 5000 });
const siteProxy = Object.fromEntries(
  ['/data', '/tiles', '/basemap'].map((path) => [
    path,
    { target: SITE, changeOrigin: true, agent },
  ]),
);

/**
 * Builds the service worker, sw/sw.ts, as /sw.js, with the paths of the build's assets in place
 * of __ASSETS__. Its name has no hash: the browser looks for a new version at that address.
 */
function serviceWorker(): Plugin {
  const fileName = 'sw.js';
  return {
    name: 'playgrounder-service-worker',
    apply: 'build',
    buildStart() {
      const id = fileURLToPath(new URL('sw/sw.ts', import.meta.url));
      this.emitFile({ type: 'chunk', id, fileName });
    },
    generateBundle(_options, bundle) {
      const sw = bundle[fileName];
      if (sw?.type !== 'chunk' || sw.code.split('__ASSETS__').length !== 2) {
        this.error(`${fileName} must be one chunk that names __ASSETS__ once`);
      }
      const assets = Object.keys(bundle)
        .filter((name) => name.startsWith('assets/'))
        .map((name) => `/${name}`)
        .sort();
      sw.code = sw.code.replace('__ASSETS__', JSON.stringify(assets));
    },
  };
}

/**
 * Writes the version and the commit the app is built from into index.html, as `<meta
 * name="build" content="2026.12.13 <commit hash>">`, for the about page. The version is the
 * release's that CI made just before the build, in BUILD_VERSION, or else the commit's
 * CHANGELOG.md's, or `unreleased` (scripts/changelog.ts). So the same commit builds the same
 * files wherever it's built, except for the version CI gives it. The hashed assets don't
 * change with it. Without git, the meta tag is left out.
 */
function buildInfo(): Plugin {
  return {
    name: 'playgrounder-build-info',
    transformIndexHtml() {
      let commit: string;
      let changelog: string;
      try {
        commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
        changelog = execFileSync('git', ['show', 'HEAD:CHANGELOG.md'], { encoding: 'utf8' });
      } catch {
        return [];
      }
      const content = `${buildVersion(process.env.BUILD_VERSION, changelog)} ${commit}`;
      return [{ tag: 'meta', attrs: { name: 'build', content }, injectTo: 'head' }];
    },
  };
}

export default defineConfig({
  plugins: [preact(), serviceWorker(), buildInfo()],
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
  server: { proxy: siteProxy },
  // The end-to-end tests run on `vite preview` and serve their own data, never staging's.
  preview: { proxy: {} },
  test: {
    include: ['src/**/*.test.{ts,tsx}', 'scripts/**/*.test.ts', 'sync/**/*.test.ts'],
  },
});
