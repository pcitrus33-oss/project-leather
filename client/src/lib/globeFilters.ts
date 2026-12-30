import { useSyncExternalStore } from 'react';

/** What the globe page's Filter switches can hide, to cut clutter. All on by default. */
export interface GlobeFilters {
  bubbles: boolean;
  cities: boolean;
  places: boolean;
  lockedBorders: boolean;
  cityNames: boolean;
  clouds: boolean;
  /** Unlocked land in soft map colours; off, it's white. A look, not something hidden. */
  mapColor: boolean;
  /** Unlocked land raised into mountains. Also a look. */
  topography: boolean;
}

export const DEFAULT_FILTERS: GlobeFilters = {
  bubbles: true,
  cities: true,
  places: true,
  lockedBorders: true,
  cityNames: true,
  clouds: true,
  mapColor: true,
  topography: true,
};

const KEY = 'globe-filters';
const listeners = new Set<() => void>();

function load(): GlobeFilters {
  try {
    return { ...DEFAULT_FILTERS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
  } catch {
    return DEFAULT_FILTERS;
  }
}
// Cached so useSyncExternalStore gets the same object until something changes.
let current = load();

/** Remembered on this device (localStorage), like the developer "show everything" switch. */
export function setGlobeFilters(filters: GlobeFilters) {
  current = filters;
  try {
    localStorage.setItem(KEY, JSON.stringify(filters));
  } catch {
    // storage unavailable: the filters just won't persist
  }
  listeners.forEach((l) => l());
}

export function useGlobeFilters() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}
