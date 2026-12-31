// Copies what visitors may see out of the main project's photo library (which is only ever read):
//   client/public/site.json   countries, provinces, pins, titles and stories
//   client/public/photos/     the resized copies; originals are never published
// The library is the `data` folder of the main project, found through git (this folder is a worktree of it).
// Set PHOTO_DATA to use another one.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const mainFolder = () => path.dirname(execSync('git rev-parse --path-format=absolute --git-common-dir', { encoding: 'utf8' }).trim());
const DATA = path.resolve(process.env.PHOTO_DATA ?? path.join(mainFolder(), 'data'));
const PUBLIC = path.resolve(import.meta.dirname, '../client/public');

if (!fs.existsSync(path.join(DATA, 'app.db'))) {
  console.error(`No photo library found in ${DATA}`);
  process.exit(1);
}
const db = new DatabaseSync(path.join(DATA, 'app.db'), { readOnly: true });
const photoRows = db.prepare('SELECT * FROM photos ORDER BY sort_order, created_at').all();
const countryRows = db.prepare('SELECT * FROM countries ORDER BY unlocked_at').all();
const provinceRows = db.prepare('SELECT * FROM provinces ORDER BY unlocked_at').all();
const view = db.prepare("SELECT value FROM settings WHERE key = 'globe_view'").get()?.value;

const thumb = (id) => `photos/thumb/${id}.jpg`;
const newest = (rows) => rows.reduce((max, p) => (!max || p.created_at > max ? p.created_at : max), null);
const coverOf = (row, photos) => {
  const id = row.cover_photo_id ?? photos[0]?.id;
  return id ? thumb(id) : null;
};

const toPhoto = (p) => ({
  id: p.id,
  iso: p.iso,
  province: p.province ?? null,
  width: p.width,
  height: p.height,
  caption: p.caption ?? '',
  story: p.story ?? '',
  thumbUrl: thumb(p.id),
  webUrl: `photos/web/${p.id}.jpg`,
  location: p.lat == null ? null : { lat: p.lat, lng: p.lng, name: p.place ?? '', kind: p.place_kind ?? 'pin' },
});

/** Photos tagged with the same place share one pin. */
function pinsOf(photos) {
  const pins = new Map();
  for (const p of photos.filter((x) => x.lat != null)) {
    const key = `${p.lat.toFixed(3)}|${p.lng.toFixed(3)}`;
    const pin = pins.get(key);
    if (pin) {
      pin.count++;
      if (p.created_at > pin.latestAt) pin.latestAt = p.created_at;
    } else {
      pins.set(key, {
        province: p.province ?? null,
        lat: p.lat,
        lng: p.lng,
        name: p.place ?? '',
        kind: p.place_kind ?? 'pin',
        count: 1,
        latestAt: p.created_at,
        thumbUrl: thumb(p.id),
      });
    }
  }
  return [...pins.values()];
}

const site = {
  globeView: view === 'daynight' ? 'daynight' : 'day',
  countries: countryRows.map((c) => {
    const photos = photoRows.filter((p) => p.iso === c.iso);
    const unplaced = photos.filter((p) => p.lat == null && !p.province);
    return {
      iso: c.iso,
      count: photos.length,
      coverUrl: coverOf(c, photos),
      unplacedCount: unplaced.length,
      unplacedLatestAt: newest(unplaced),
      pins: pinsOf(photos),
      provinces: provinceRows
        .filter((v) => v.iso === c.iso)
        .map((v) => {
          const own = photos.filter((p) => p.province === v.id);
          const loose = own.filter((p) => p.lat == null);
          return { id: v.id, count: own.length, coverUrl: coverOf(v, own), unplacedCount: loose.length, unplacedLatestAt: newest(loose) };
        }),
    };
  }),
  photos: photoRows.map(toPhoto),
  /** Photo ids on the front page, in order. (Older libraries have no such column.) */
  gallery: photoRows
    .filter((p) => p.gallery_order != null)
    .sort((a, b) => a.gallery_order - b.gallery_order)
    .map((p) => p.id),
};

// Start clean, so a photo deleted from the library also leaves the site.
fs.rmSync(path.join(PUBLIC, 'photos'), { recursive: true, force: true });
let bytes = 0;
for (const size of ['web', 'thumb']) {
  fs.mkdirSync(path.join(PUBLIC, 'photos', size), { recursive: true });
  for (const { id } of photoRows) {
    const file = fs.readFileSync(path.join(DATA, 'uploads', size, `${id}.jpg`));
    // Resizing already drops camera details; make sure, because they can include where a photo was taken.
    if (file.includes('Exif\0\0')) throw new Error(`Photo ${id} still has hidden camera details; not publishing it.`);
    fs.writeFileSync(path.join(PUBLIC, 'photos', size, `${id}.jpg`), file);
    bytes += file.length;
  }
}
fs.writeFileSync(path.join(PUBLIC, 'site.json'), JSON.stringify(site));

const mb = bytes / 1024 ** 2;
console.log(`From ${DATA}`);
console.log(`${site.countries.length} countries, ${site.photos.length} photos (${mb.toFixed(1)} MB), ${site.gallery.length} on the front page`);
if (mb > 800) console.warn('Warning: GitHub Pages sites should stay under 1 GB.');
