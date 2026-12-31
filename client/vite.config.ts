import { execSync } from 'node:child_process';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// GitHub Pages serves the site from a subfolder named after the repository, so take the name from there.
// With a custom web address the site sits at the top instead: set SITE_BASE=/ when building.
function base() {
  if (process.env.SITE_BASE) return process.env.SITE_BASE;
  const remote = execSync('git remote get-url origin', { encoding: 'utf8' }).trim();
  return `/${remote.replace(/\.git$/, '').split('/').pop()}/`;
}

export default defineConfig({
  base: base(),
  plugins: [react()],
  server: { port: 5180, strictPort: true },
  preview: { port: 5180, strictPort: true },
  // GitHub Pages publishes the `docs` folder of this branch.
  build: { outDir: '../docs', emptyOutDir: true },
});
