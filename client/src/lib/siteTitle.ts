import { useSyncExternalStore } from 'react';
import { api } from './api';
import { DEV } from './devMode';

/** Matches the limit in server/src/routes.ts. */
export const MAX_TITLE = 60;

const KEY = 'site-title';
const listeners = new Set<() => void>();
// The copy kept in this browser shows straight away; the server's title follows a moment later.
let current = 'Project Leather';
try {
  current = localStorage.getItem(KEY) ?? current;
} catch {
  // storage unavailable: the default shows until the server answers
}

function apply(title: string) {
  current = title;
  document.title = DEV ? `🛠️ ${title} (Developer)` : title;
  try {
    localStorage.setItem(KEY, title);
  } catch {
    // see above
  }
  listeners.forEach((l) => l());
}

/** Called once at startup, whichever page the site opens on. */
export function loadSiteTitle() {
  apply(current);
  api.settings().then((s) => apply(s.siteTitle), () => {});
}

export async function saveSiteTitle(title: string) {
  apply((await api.saveSettings({ siteTitle: title })).siteTitle);
}

/** The site's name: front page, globe page and browser tab all show this one. */
export function useSiteTitle() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}
