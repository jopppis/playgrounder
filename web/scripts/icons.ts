// Draws the app's icons from icons/app-icon.svg into public/:
// - apple-touch-icon.png, icon-192.png and icon-512.png: the icon as it is, a full square with
//   its drawing inside the safe zone of a maskable icon, which is a circle of 80 % of the width;
// - favicon.svg and favicon-32.png: the icon on a rounded square, with the drawing larger so
//   that it reads at 16 px.
//
// Run `npm run icons` after changing the icon, and commit the files. Chromium, which Playwright
// brings for the end-to-end tests, turns the SVGs into PNGs.

import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const publicDir = new URL('../public/', import.meta.url);

/** The icon without comments, metadata or the space between tags, which browsers don't need. */
const icon = readFileSync(new URL('../icons/app-icon.svg', import.meta.url), 'utf8')
  .replace(/<metadata>[\s\S]*?<\/metadata>/, '')
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/>\s+</g, '><')
  .trim();

/** What the icon draws, inside its svg element. It starts with the full square of its colour. */
const drawing = icon
  .replace(/^<svg[^>]*>/, '')
  .replace(/<\/svg>$/, '')
  .replace(/<title>[\s\S]*?<\/title>/, '');

/** How much larger the drawing is on the favicon. The square around it is cut off. */
const FAVICON_SCALE = 1.2;

const favicon =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><title>Leikkipuistokartta</title>' +
  '<clipPath id="tile"><rect width="512" height="512" rx="107"/></clipPath>' +
  `<g clip-path="url(#tile)"><g transform="translate(256 256) scale(${FAVICON_SCALE}) translate(-256 -256)">${drawing}</g></g></svg>`;

writeFileSync(new URL('favicon.svg', publicDir), `${favicon}\n`);

const browser = await chromium.launch();
const page = await browser.newPage();
for (const [file, svg, size] of [
  ['favicon-32.png', favicon, 32],
  ['apple-touch-icon.png', icon, 180],
  ['icon-192.png', icon, 192],
  ['icon-512.png', icon, 512],
] as const) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<style>body { margin: 0 } svg { display: block; width: ${size}px; height: ${size}px }</style>${svg}`,
  );
  writeFileSync(new URL(file, publicDir), await page.screenshot({ omitBackground: true }));
  console.log(`public/${file}`);
}
await browser.close();
console.log('public/favicon.svg');
