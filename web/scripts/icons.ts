// Draws the app's icons from its glyph (src/glyph.ts) into public/:
// - favicon.svg, which is lighter in dark mode, and favicon-32.png for browsers without SVG
//   favicons;
// - apple-touch-icon.png, icon-192.png and icon-512.png, full squares with the glyph inside
//   the safe zone of a maskable icon, which is a circle of 80 % of the width.
//
// Run `npm run icons` after changing the glyph or the colours, and commit the files. Chromium,
// which Playwright brings for the end-to-end tests, turns the SVGs into PNGs.

import { writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { SLIDE } from '../src/glyph.ts';

/** --brand in src/styles.css, with white on it at 5.2:1. */
const BRAND = '#2b6cc4';
/** --accent in src/styles.css: lighter, so the favicon shows on a dark tab strip. */
const ACCENT = '#4a90e2';

const publicDir = new URL('../public/', import.meta.url);

/**
 * The glyph in white, centred on the 24-unit grid and scaled by `scale`. Its strokes reach
 * from 3 to 22 across and from 4 to 22 down, so its middle is at 12.5, 13.
 */
function glyph(scale: number): string {
  const paths = SLIDE.map((d) => `<path d="${d}"/>`).join('');
  return (
    `<g transform="translate(12 12) scale(${scale}) translate(-12.5 -13)" fill="none" ` +
    `stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths}</g>`
  );
}

function svg(body: string, size?: number): string {
  const dimensions = size ? ` width="${size}" height="${size}"` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"${dimensions}><title>Leikkipuistokartta</title>${body}</svg>`;
}

/** A rounded square, with a larger glyph so that it reads at 16 px. */
const favicon = (dark: boolean) =>
  `<rect width="24" height="24" rx="5" fill="${BRAND}"${dark ? ' class="tile"' : ''}/>${glyph(0.85)}`;

/** A full square: launchers cut it to their own shape. */
const appIcon = `<rect width="24" height="24" fill="${BRAND}"/>${glyph(0.7)}`;

writeFileSync(
  new URL('favicon.svg', publicDir),
  `${svg(`<style>@media (prefers-color-scheme: dark) { .tile { fill: ${ACCENT} } }</style>${favicon(true)}`)}\n`,
);

const browser = await chromium.launch();
const page = await browser.newPage();
for (const [file, body, size] of [
  ['favicon-32.png', favicon(false), 32],
  ['apple-touch-icon.png', appIcon, 180],
  ['icon-192.png', appIcon, 192],
  ['icon-512.png', appIcon, 512],
] as const) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<style>body { margin: 0 } svg { display: block }</style>${svg(body, size)}`,
  );
  writeFileSync(new URL(file, publicDir), await page.screenshot({ omitBackground: true }));
  console.log(`public/${file}`);
}
await browser.close();
console.log('public/favicon.svg');
