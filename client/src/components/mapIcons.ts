// Cartoon map symbols for globe markers (HTML strings: the globe builds marker DOM by hand).
import type { PlaceKind } from '../lib/api';

const INK = '#2b3a67';

const svg = (w: number, h: number, body: string) =>
  `<svg class="map-symbol" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" stroke="${INK}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round">${body}</svg>`;

export type CityRank = 'city' | 'provinceCapital' | 'capital';

/** A dot on the city's exact spot; Globe.css sizes and colours it by the marker's rank class. */
export const CITY_DOT = '<span class="map-icon city-dot"></span>';

/** Symbols for tagged places that aren't already a city on the globe (24×28 unless noted). */
const PLACE_ART: Record<Exclude<PlaceKind, 'city'>, string> = {
  park: svg(24, 30,
    `<rect x="10.5" y="22" width="3" height="6" fill="#b98a62" />` +
    `<path d="M12 2 L20 14 H4 Z" fill="#7ee0c3" /><path d="M12 8 L22 22 H2 Z" fill="#5fcf9f" />`),
  mountain: svg(30, 24,
    `<path d="M2 22 L11 6 L16 14 L20 9 L28 22 Z" fill="#c3c9d6" />` +
    `<path d="M11 6 L14 11.5 L12 11 L10 12.5 L8 11 Z" fill="white" stroke="none" /><path d="M20 9 L22.5 13 L20.5 12.5 L18.6 13.4 Z" fill="white" stroke="none" />`),
  beach: svg(26, 28,
    `<path d="M3 26 Q13 21 23 26 Z" fill="#ffe3a3" /><line x1="13" y1="10" x2="15" y2="25" />` +
    `<path d="M3 11 Q13 0 23 11 Q18 8.5 13 11 Q8 8.5 3 11 Z" fill="#ff9ec7" />`),
  water: svg(26, 22,
    `<path d="M2 8 Q6 4 10 8 T18 8 T24 8" fill="none" stroke="#3b86c4" stroke-width="2.2" />` +
    `<path d="M2 14 Q6 10 10 14 T18 14 T24 14" fill="none" stroke="#6cc4f2" stroke-width="2.2" />` +
    `<path d="M2 20 Q6 16 10 20 T18 20 T24 20" fill="none" stroke="#3b86c4" stroke-width="2.2" />`),
  island: svg(28, 28,
    `<path d="M3 25 Q14 17 25 25 Z" fill="#ffe3a3" /><path d="M14 22 Q13 14 15 8" fill="none" stroke="#b98a62" stroke-width="2" />` +
    `<path d="M15 8 Q9 5 5 9 M15 8 Q21 4 25 8 M15 8 Q12 2 8 2 M15 8 Q19 2 22 2" fill="none" stroke="#5fcf9f" stroke-width="2.4" />`),
  museum: svg(28, 26,
    `<path d="M2 9 L14 2 L26 9 Z" fill="#fff3c4" /><rect x="3" y="21" width="22" height="3" fill="#fff3c4" />` +
    `<path d="M6 10 V20 M11 10 V20 M17 10 V20 M22 10 V20" stroke-width="2.4" />`),
  landmark: svg(24, 32,
    `<line x1="12" y1="1" x2="12" y2="7" /><path d="M12 1 L17 3 L12 5" fill="#ff9ec7" />` +
    `<path d="M5 30 V12 H8 V9 H10.5 V12 H13.5 V9 H16 V12 H19 V30 Z" fill="#d9cdbd" /><path d="M10 30 V24 A2 2 0 0 1 14 24 V30" fill="${INK}" />`),
  airport: svg(28, 24,
    `<path d="M3 12 L11 11 L17 3 H20 L17 11 L24 10.5 Q27 12 24 13.5 L17 13 L20 21 H17 L11 13 L3 12 Z" fill="#8fd7f7" />`),
  pin: svg(22, 30,
    `<path d="M11 29 C11 29 3 18 3 11 A8 8 0 0 1 19 11 C19 18 11 29 11 29 Z" fill="#ff7eb6" /><circle cx="11" cy="11" r="3.2" fill="white" />`),
};

/** Symbol for a tagged place: a dot for cities, otherwise the kind's symbol. */
export function placeIconHtml(kind: PlaceKind) {
  return kind === 'city' ? CITY_DOT : `<span class="map-icon">${PLACE_ART[kind]}</span>`;
}
