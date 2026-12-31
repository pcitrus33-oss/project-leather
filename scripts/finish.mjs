// GitHub Pages answers unknown addresses with 404.html. Making it a copy of the site lets
// links straight to a page (…/country/JPN) and refreshing one work.
import fs from 'node:fs';
import path from 'node:path';

const docs = path.resolve(import.meta.dirname, '../docs');
fs.copyFileSync(path.join(docs, 'index.html'), path.join(docs, '404.html'));
console.log('The site is ready in the docs folder. Look at it with: npm run preview');
