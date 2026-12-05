// Generates the installable-app icons from the brand mark:
//   public/icons/maskable-{192,512}.png   full-bleed background, glyph inside the safe zone
//   public/icons/monochrome-{192,512}.png white glyph on transparent (notification badge)
// The "any" icons are the existing /icon-192x192.png and /icon-512x512.png.
// Run: node scripts/make-app-icons.mjs
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';

const glyph = (stroke, defs = '') => `
  ${defs}
  <circle cx="128" cy="128" r="88" stroke="${stroke}" stroke-width="14" fill="none"/>
  <polyline points="62 156, 98 156, 114 126, 136 182, 160 138, 194 138" stroke="${stroke}" stroke-width="14" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
  <circle cx="62" cy="156" r="9" fill="${stroke}"/>
  <circle cx="114" cy="126" r="9" fill="${stroke}"/>
  <circle cx="194" cy="138" r="9" fill="${stroke}"/>`;
const gradient = `<defs><linearGradient id="g" x1="48" y1="56" x2="208" y2="208" gradientUnits="userSpaceOnUse"><stop stop-color="#2CE0FF"/><stop offset="1" stop-color="#6DFFB5"/></linearGradient></defs>`;

// Maskable: launchers crop to a circle of 80% of the width, so the glyph
// (outer diameter 190 of 256) is scaled to 62% and sits well inside it.
const maskable = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><rect width="256" height="256" fill="#0B1021"/><g transform="translate(128 128) scale(0.62) translate(-128 -128)">${glyph('url(#g)', gradient)}</g></svg>`;
const monochrome = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><g transform="translate(128 128) scale(0.9) translate(-128 -128)">${glyph('#FFFFFF')}</g></svg>`;

mkdirSync('public/icons', { recursive: true });
for (const size of [192, 512]) {
  await sharp(Buffer.from(maskable), { density: 300 }).resize(size, size).png().toFile(`public/icons/maskable-${size}.png`);
  await sharp(Buffer.from(monochrome), { density: 300 }).resize(size, size).png().toFile(`public/icons/monochrome-${size}.png`);
}
console.log('icons written');
