// Builds client/public/flags/xx.webp: small pictures of the flag-icons drawings, one per two-letter country code.
// The original SVGs can't be used directly: drawing a list of 250 (Serbia's alone is 180 KB of shapes) next to the
// globe crashed the browser's graphics.
// Usage (from repo root): node scripts/build-flags.mjs
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const FROM = path.resolve('node_modules/flag-icons/flags/4x3');
const TO = path.resolve('client/public/flags');

fs.mkdirSync(TO, { recursive: true });
for (const file of fs.readdirSync(FROM).filter((f) => /^[a-z]{2}\.svg$/.test(f))) {
  await sharp(path.join(FROM, file)).resize(160, 120, { fit: 'fill' }).webp({ quality: 90 }).toFile(path.join(TO, file.replace('.svg', '.webp')));
}
