/** Everything the site shows, read from site.json (made by scripts/export.mjs). Nothing here can change it. */

/** Kinds of tagged places, each with its own symbol on the globe. */
export type PlaceKind = 'city' | 'park' | 'mountain' | 'beach' | 'water' | 'island' | 'museum' | 'landmark' | 'airport' | 'pin';

export interface Location {
  lat: number;
  lng: number;
  name: string;
  kind: PlaceKind;
}

/** A spot on the globe where one or more of a country's photos were taken. */
export interface Pin extends Location {
  province: string | null;
  count: number;
  thumbUrl: string;
  /** Newest upload at this place (ISO time). */
  latestAt: string;
}

export interface Photo {
  id: string;
  iso: string;
  province: string | null;
  width: number;
  height: number;
  caption: string;
  /** Longer text (a little blog), shown only in the photo's close-up view. */
  story: string;
  thumbUrl: string;
  webUrl: string;
  location: Location | null;
}

/** A visited province (USA, Canada, China). */
export interface UnlockedProvince {
  id: string;
  count: number;
  unplacedCount: number;
  unplacedLatestAt: string | null;
  /** Null when it has no photos. */
  coverUrl: string | null;
}

/** A visited country. */
export interface UnlockedCountry {
  iso: string;
  count: number;
  /** Null when it has no photos. */
  coverUrl: string | null;
  /** Photos with neither a place nor a province; shown as one bubble at the country's centre. */
  unplacedCount: number;
  unplacedLatestAt: string | null;
  pins: Pin[];
  provinces: UnlockedProvince[];
}

/** How the globe is drawn: always lit, or with the real night side. */
export type GlobeView = 'day' | 'daynight';

interface Site {
  globeView: GlobeView;
  countries: UnlockedCountry[];
  photos: Photo[];
  gallery: string[];
}

/** The site can live in a subfolder (GitHub Pages), so addresses in site.json are relative to it. */
const at = (url: string) => import.meta.env.BASE_URL + url;
const cover = <T extends { coverUrl: string | null }>(x: T): T => ({ ...x, coverUrl: x.coverUrl && at(x.coverUrl) });

async function load(): Promise<Site> {
  const res = await fetch(at('site.json'));
  if (!res.ok) throw new Error(`Couldn't load the photos (${res.status})`);
  const site = (await res.json()) as Site;
  return {
    ...site,
    countries: site.countries.map((c) => ({
      ...cover(c),
      pins: c.pins.map((p) => ({ ...p, thumbUrl: at(p.thumbUrl) })),
      provinces: c.provinces.map(cover),
    })),
    photos: site.photos.map((p) => ({ ...p, thumbUrl: at(p.thumbUrl), webUrl: at(p.webUrl) })),
  };
}

let loading: Promise<Site> | undefined;
/** Loaded once per visit; a failed try is forgotten, so the next page tries again. */
export function loadSite() {
  loading ??= load().catch((e) => {
    loading = undefined;
    throw e;
  });
  return loading;
}
