// Builds client/src/data/stars.json: every star visible to the naked eye, brightest first,
// as one flat list of [right ascension°, declination°, magnitude, B-V colour, ...].
// Source: Yale Bright Star Catalogue, 5th edition (public domain).
// Usage (from repo root): node scripts/build-stars.mjs [path/to/bsc5.dat.gz]
import fs from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';

const SOURCE_URL = 'http://tdc-www.harvard.edu/catalogs/bsc5.dat.gz';
const OUT = path.resolve('client/src/data/stars.json');

const file = process.argv[2] ? fs.readFileSync(process.argv[2]) : Buffer.from(await (await fetch(SOURCE_URL)).arrayBuffer());
const round = (n) => Math.round(n * 100) / 100;

const stars = [];
for (const line of gunzipSync(file).toString('latin1').split('\n')) {
  // Fixed columns (J2000 position). A few entries are novae and the like, with no position.
  const n = (from, to) => Number(line.slice(from, to));
  if (!line.slice(75, 77).trim() || !line.slice(102, 107).trim()) continue;
  const ra = (n(75, 77) + n(77, 79) / 60 + n(79, 83) / 3600) * 15;
  const dec = (n(84, 86) + n(86, 88) / 60 + n(88, 90) / 3600) * (line[83] === '-' ? -1 : 1);
  stars.push([round(ra), round(dec), n(102, 107), n(109, 114)]);
}
stars.sort((a, b) => a[2] - b[2]);
fs.writeFileSync(OUT, JSON.stringify(stars.flat()));
console.log(`${stars.length} stars, ${Math.round(fs.statSync(OUT).size / 1024)} KB; brightest: ${JSON.stringify(stars.slice(0, 3))}`);
