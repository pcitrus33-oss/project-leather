import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { MotionValue } from 'motion/react';
import GlobeGL, { type GlobeMethods } from 'react-globe.gl';
import * as THREE from 'three';
import { geoArea } from 'd3-geo';
import { COUNTRIES, flagHtml, getCountry, type Country } from '../lib/countries';
import { PROVINCES, getProvince, hasProvinces, type Province } from '../lib/provinces';
import cities from '../data/cities.json';
import { installCameraTilt } from '../lib/cameraTilt';
import { buildNightShade, isNightAt, sunDirection } from '../lib/dayNight';
import { CITY_DOT, placeIconHtml, type CityRank } from './mapIcons';
import { buildLandMesh, buildLandMeshGently, type LandMesh } from '../lib/landMesh';
import { showMapColor, showReliefShade } from '../lib/landTexture';
import { loadHeights, MAX_HEIGHT, type HeightAt } from '../lib/relief';
import { featureTest, R, toVector } from '../lib/sphere';
import { buildStars } from '../lib/stars';
import type { GlobeView, PlaceKind, UnlockedCountry } from '../lib/api';
import { DEFAULT_FILTERS, type GlobeFilters } from '../lib/globeFilters';
import './Globe.css';

/** What the pointer is over: a country, or (zoomed in on USA/Canada/China) one of its provinces. */
export interface GlobeTarget {
  country: Country;
  province: Province | null;
}

interface Props {
  unlocked: UnlockedCountry[];
  /** Developer "show everything": draw every country/province as unlocked, with all cities. */
  revealAll?: boolean;
  /** "day" (always lit) or "daynight" (real-time night side, with glowing markers at night). */
  view?: GlobeView;
  /** What to show (the globe page's Filter switches). */
  filters?: GlobeFilters;
  /** How far the globe has risen into place: 0 = out of sight below the screen, 1 = there. */
  progress: MotionValue<number>;
  /** An unlocked country/province (or a photo bubble) was clicked; the camera has already flown there. */
  /** A place to turn to and zoom in on (just unlocked); `onShown` is called as the flight starts. */
  show?: GlobeTarget | null;
  onShown?: () => void;
  onOpen: (iso: string, province: string | null) => void;
  /** A locked country/province was clicked at screen position x/y. */
  onLockedClick: (target: GlobeTarget, x: number, y: number) => void;
}

const COLORS = {
  ocean: '#8fd7f7',
  locked: '#c8ced8',
  lockedSide: '#a3abba',
  unlocked: '#ffffff',
  unlockedSide: '#e3e8f2',
  hoverLocked: '#ffc2dd',
  hoverUnlocked: '#fff3c4',
};

/** Provinces (and their lock state) only show once zoomed in closer than this. */
const PROVINCE_ALTITUDE = 1.6;
// Capital names appear first; other city names only once zoomed closer, to limit overlap.
const CAPITAL_NAMES_ALTITUDE = 1.3;
const CITY_NAMES_ALTITUDE = 0.7;
// Land heights (fractions of the radius). Locked land sits low and unlocked land is raised well above it;
// layers are kept far enough apart that the depth buffer never confuses them (that caused white speckles).
const COUNTRY_ALT = 0.006;
const PROVINCE_ALT = 0.0063;
/** Extra height for unlocked countries/provinces: they stand at ~0.014. */
const UNLOCKED_LIFT = 0.008;
/** Sinks a shape out of the way: USA/Canada/China while their provinces show, and flat land replaced by relief. */
const SUNK_LIFT = -1;

type CityMarker = {
  kind: 'city';
  rank: CityRank;
  iso: string;
  /** Province it sits in (USA/Canada/China), which must be unlocked for it to show. */
  province: string | null;
  lat: number;
  lng: number;
  name: string;
};
type Marker =
  | CityMarker
  | { kind: 'place'; place: PlaceKind; lat: number; lng: number; name: string }
  | { kind: 'bubble'; lat: number; lng: number; target: GlobeTarget; count: number; thumbUrl: string; label: string; latestAt: string };

/** Every possible city marker: country capitals, the biggest cities, and province capitals. */
const ALL_CITIES: CityMarker[] = (() => {
  const provinceTests = PROVINCES.map((p) => ({ p, contains: featureTest(p.feature) }));
  const provinceAt = (iso: string, lat: number, lng: number) =>
    provinceTests.find((t) => t.p.iso === iso && t.contains([lng, lat]))?.p.id ?? null;

  const provinceCapitals: CityMarker[] = PROVINCES.map((p) => ({
    kind: 'city',
    rank: 'provinceCapital',
    iso: p.iso,
    province: p.id,
    ...p.capital,
  }));
  const near = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => Math.hypot(a.lat - b.lat, a.lng - b.lng) < 0.3;

  const others: CityMarker[] = [];
  for (const c of cities) {
    const rank: CityRank = 'capital' in c && c.capital ? 'capital' : 'city';
    const marker: CityMarker = { kind: 'city', rank, iso: c.iso, province: hasProvinces(c.iso) ? provinceAt(c.iso, c.lat, c.lng) : null, lat: c.lat, lng: c.lng, name: c.name };
    const twin = provinceCapitals.findIndex((p) => p.iso === c.iso && near(p, c));
    if (twin < 0) others.push(marker);
    // The same city as a province capital: a national capital wins, otherwise keep the province capital.
    else if (rank === 'capital') provinceCapitals.splice(twin, 1, { ...marker, province: provinceCapitals[twin].province });
  }
  return [...provinceCapitals, ...others];
})();

/** Photo bubbles sit on top of a short stem rising straight out of their spot. */
const STEM_ALT = 0.035;
/** Cities and symbols stand on top of raised (unlocked) land. */
const SYMBOL_ALT = 0.015;

/** At most this many photo bubbles on the globe: half the most recent places, half picked at random. */
const MAX_BUBBLES = 20;
function pickBubbles<T extends { latestAt: string }>(all: T[]): T[] {
  if (all.length <= MAX_BUBBLES) return all;
  const byNewest = [...all].sort((a, b) => b.latestAt.localeCompare(a.latestAt));
  const newest = byNewest.slice(0, MAX_BUBBLES / 2);
  const rest = byNewest.slice(MAX_BUBBLES / 2);
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  return [...newest, ...rest.slice(0, MAX_BUBBLES - newest.length)];
}

/** Thin ink stems from each bubble's spot up to the bubble, as one instanced mesh. */
const STEM_GEO = new THREE.CylinderGeometry(0.11, 0.11, 1, 6).translate(0, 0.5, 0);
const STEM_MATERIAL = new THREE.MeshBasicMaterial({ color: '#2b3a67' });
function buildStems(spots: { lat: number; lng: number }[], heightAt: HeightAt | null) {
  const mesh = new THREE.InstancedMesh(STEM_GEO, STEM_MATERIAL, Math.max(spots.length, 1));
  mesh.count = spots.length;
  const up = new THREE.Vector3(0, 1, 0);
  const base = new THREE.Vector3();
  spots.forEach((s, i) => {
    toVector(s.lat, s.lng, COUNTRY_ALT, base);
    const length = R * (STEM_ALT - COUNTRY_ALT + (heightAt?.(s.lat, s.lng) ?? 0));
    const q = new THREE.Quaternion().setFromUnitVectors(up, base.clone().normalize());
    mesh.setMatrixAt(i, new THREE.Matrix4().compose(base, q, new THREE.Vector3(1, length, 1)));
  });
  return mesh;
}

const DEFAULT_POV = { lat: 25, lng: 10, altitude: window.innerWidth < 600 ? 3.8 : 2.3 };
/** A pause this long ends one turn of the wheel and starts the next. */
const WHEEL_PAUSE_MS = 180;
/** "Around the globe" also counts as the globe for zooming: this much of its radius. */
const WHEEL_REACH = 1.12;

const FLY_MS = 900;
/** The slower flight to a newly unlocked place. */
const SHOW_MS = 2000;
/** How close to fly so a place fills about half the screen's height, whatever its size. */
const altitudeFor = (place: Country | Province) => THREE.MathUtils.clamp(4.3 * Math.sqrt(geoArea(place.feature) / Math.PI), 0.4, 1.4);
const AUTO_SPIN_RESUME_MS = 6000;

// Remembered across page visits (and reloads) so "back to globe" returns to the same view.
type Pov = { lat: number; lng: number; altitude: number };
const POV_KEY = 'globe-pov';
let savedPov: Pov | null = (() => {
  try {
    return JSON.parse(sessionStorage.getItem(POV_KEY) ?? 'null');
  } catch {
    return null;
  }
})();
function savePov(pov: Pov) {
  savedPov = pov;
  try {
    sessionStorage.setItem(POV_KEY, JSON.stringify(pov));
  } catch {
    // Storage unavailable (private mode etc.) — the in-memory copy still works.
  }
}

function makeClouds() {
  const group = new THREE.Group();
  const material = new THREE.MeshToonMaterial({ color: '#ffffff', transparent: true, opacity: 0.92 });
  const puff = new THREE.SphereGeometry(1, 16, 12);
  const spots = [
    [40, -30], [10, 60], [-25, 140], [55, 120], [-40, -80], [20, -150], [-10, 20], [65, -100],
  ];
  for (const [lat, lng] of spots) {
    const cloud = new THREE.Group();
    const n = 3 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) {
      const s = 3 + Math.random() * 2.5;
      const m = new THREE.Mesh(puff, material);
      m.renderOrder = 11; // after the night shade, which would otherwise darken them
      m.scale.set(s, s * 0.75, s);
      m.position.set((i - n / 2) * 3.6, Math.random() * 1.5, Math.random() * 2);
      cloud.add(m);
    }
    toVector(lat, lng, 0.17, cloud.position);
    cloud.lookAt(0, 0, 0);
    group.add(cloud);
  }
  return { group, material };
}

/** Clouds float at 17% of the radius: fade them out as the camera comes down to their height. */
function cloudOpacity(altitude: number) {
  return 0.92 * THREE.MathUtils.smoothstep(altitude, 0.6, 1.2);
}

type CountryRegion = Country & { key: string; farOnly: boolean };
type ProvinceRegion = Province & { key: string };
interface Land {
  countries: LandMesh<CountryRegion>;
  provinces: LandMesh<ProvinceRegion>;
}
const countryRegion = (c: Country): CountryRegion => ({ ...c, key: c.iso, farOnly: hasProvinces(c.iso) });
const provinceRegion = (p: Province): ProvinceRegion => ({ ...p, key: p.id });
/** Province borders are drawn softer than country borders. */
const PROVINCE_BORDER = '#6b779c';

/** How often the day/night line moves to the current time. */
const SUN_UPDATE_MS = 60_000;

export default function Globe({ unlocked, revealAll = false, view = 'day', filters = DEFAULT_FILTERS, progress, show = null, onShown, onOpen, onLockedClick }: Props) {
  const globeRef = useRef<GlobeMethods | undefined>(undefined);
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight });
  /** "c:ISO" or "p:PROVINCE" under the pointer. */
  const [hovered, setHovered] = useState<string | null>(null);
  const flyingRef = useRef(false);
  const tiltRef = useRef<ReturnType<typeof installCameraTilt> | null>(null);
  /** The view to remember: without the camera tilt, so restoring it doesn't drift. */
  const currentPov = () => tiltRef.current?.untiltedPov() ?? globeRef.current!.pointOfView();
  const resumeTimer = useRef<number | undefined>(undefined);
  const zoomedInRef = useRef(false);
  const nightRef = useRef<ReturnType<typeof buildNightShade> | null>(null);
  const cloudsRef = useRef<ReturnType<typeof makeClouds> | null>(null);
  const applyLiftsRef = useRef<() => void>(() => {});
  const sunRef = useRef(sunDirection());
  const cloudsOnRef = useRef(filters.clouds);
  cloudsOnRef.current = filters.clouds;
  const viewRef = useRef(view);
  viewRef.current = view;
  /** Markers in the night (day/night view only) glow; refreshed as the sun moves. */
  const markNight = useCallback((el: HTMLElement) => {
    const night = viewRef.current === 'daynight' && isNightAt(Number(el.dataset.lat), Number(el.dataset.lng), sunRef.current);
    el.classList.toggle('is-night', night);
  }, []);

  // What's really unlocked (drives clicks) and what is drawn unlocked (developer reveal shows everything).
  const unlockedCountries = useMemo(() => new Set(unlocked.map((u) => u.iso)), [unlocked]);
  const unlockedProvinces = useMemo(() => new Set(unlocked.flatMap((u) => u.provinces.map((p) => p.id))), [unlocked]);
  const shownCountry = useCallback((iso: string) => revealAll || unlockedCountries.has(iso), [revealAll, unlockedCountries]);
  const shownProvince = useCallback((id: string) => revealAll || unlockedProvinces.has(id), [revealAll, unlockedProvinces]);

  const tooltip = useCallback(
    ({ country, province }: GlobeTarget) => {
      const u = unlocked.find((x) => x.iso === country.iso);
      const photos = (n: number) => `${n} photo${n === 1 ? '' : 's'}`;
      if (province) {
        const p = u?.provinces.find((x) => x.id === province.id);
        const sub = p ? `${photos(p.count)} · click to open` : 'locked · click to unlock';
        return `<div class="globe-tip"><b>${flagHtml(country)} ${province.name}</b><span>${country.name} · ${sub}</span></div>`;
      }
      let sub = u ? `${photos(u.count)} · click to open` : 'locked · click to unlock';
      if (u && hasProvinces(country.iso)) sub = `${photos(u.count)} in ${u.provinces.length} ${u.provinces.length === 1 ? 'place' : 'places'} · click to open`;
      // A territory names its country: "French Guiana · France".
      const parent = getCountry(country.parent)?.name;
      return `<div class="globe-tip"><b>${flagHtml(country)} ${country.name}</b><span>${parent ? `${parent} · ` : ''}${sub}</span></div>`;
    },
    [unlocked],
  );
  const tooltipRef = useRef(tooltip);
  tooltipRef.current = tooltip;
  /** Re-reads what's under the pointer; set by the hover effect, also run when data or zoom change. */
  const refreshHoverRef = useRef<() => void>(() => {});
  useEffect(() => refreshHoverRef.current(), [tooltip]);

  // Countries, and the provinces of USA/Canada/China, each as one merged mesh (see lib/landMesh.ts).
  const landRef = useRef<Land | null>(null);
  const [landReady, setLandReady] = useState(false);
  // Topography: unlocked regions again, as finer meshes with mountains, standing in for the flat ones.
  const reliefRef = useRef<Land | null>(null);
  /** Changes whenever reliefRef does, so colours and heights are applied to the new meshes. */
  const [reliefVersion, setReliefVersion] = useState(0);
  const [heightAt, setHeightAt] = useState<HeightAt | null>(null);
  const tipRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const land = landRef.current;
    if (!land) return;
    const paint = (mesh: LandMesh<CountryRegion | ProvinceRegion>, key: string, open: boolean, hover: boolean) => {
      const top = hover ? (open ? COLORS.hoverUnlocked : COLORS.hoverLocked) : open ? COLORS.unlocked : COLORS.locked;
      // With Map Color on, a hovered country goes paler (the cream alone hardly shows on yellow land).
      mesh.setColor(key, top, open ? COLORS.unlockedSide : COLORS.lockedSide, open ? (hover ? 0.5 : 1) : 0);
    };
    for (const { countries, provinces } of reliefRef.current ? [land, reliefRef.current] : [land]) {
      for (const c of COUNTRIES) paint(countries, c.iso, shownCountry(c.iso), hovered === `c:${c.iso}`);
      for (const p of PROVINCES) paint(provinces, p.id, shownProvince(p.id), hovered === `p:${p.id}`);
    }
  }, [landReady, reliefVersion, shownCountry, shownProvince, hovered]);

  useEffect(() => showMapColor(filters.mapColor), [filters.mapColor]);

  useEffect(() => {
    showReliefShade(filters.topography);
    if (!filters.topography) return setHeightAt(null);
    let current = true;
    loadHeights()
      .then((h) => current && setHeightAt(() => h))
      .catch(() => {}); // the land just stays flat
    return () => {
      current = false;
    };
  }, [filters.topography]);

  useEffect(() => {
    const globe = globeRef.current;
    if (!globe || !landReady || !heightAt) return;
    let cancelled = false;
    let relief: Land | null = null;
    const build = async () => {
      const stop = () => cancelled;
      const countries = await buildLandMeshGently(stop, COUNTRIES.filter((c) => shownCountry(c.iso)).map(countryRegion), COUNTRY_ALT, undefined, heightAt);
      const provinces = await buildLandMeshGently(stop, PROVINCES.filter((p) => shownProvince(p.id)).map(provinceRegion), PROVINCE_ALT, PROVINCE_BORDER, heightAt);
      if (cancelled || !countries || !provinces) {
        countries?.dispose();
        provinces?.dispose();
        return;
      }
      relief = { countries, provinces };
      provinces.object.visible = zoomedInRef.current;
      globe.scene().add(countries.object, provinces.object);
      reliefRef.current = relief;
      setReliefVersion((v) => v + 1);
    };
    build();
    return () => {
      cancelled = true;
      if (!relief) return;
      globe.scene().remove(relief.countries.object, relief.provinces.object);
      relief.countries.dispose();
      relief.provinces.dispose();
      reliefRef.current = null;
      setReliefVersion((v) => v + 1);
    };
  }, [landReady, heightAt, shownCountry, shownProvince]);

  // Raise unlocked land; sink province countries' own shape while provinces show.
  const applyLifts = useCallback(() => {
    const land = landRef.current;
    if (!land) return;
    const zoomedIn = zoomedInRef.current;
    const relief = reliefRef.current;
    const unlockedLift = relief ? SUNK_LIFT : UNLOCKED_LIFT; // the relief meshes stand in for the flat ones
    const hidden = (iso: string) => zoomedIn && hasProvinces(iso);
    for (const c of COUNTRIES) {
      land.countries.setLift(c.iso, hidden(c.iso) ? SUNK_LIFT : shownCountry(c.iso) ? unlockedLift : 0);
      relief?.countries.setLift(c.iso, hidden(c.iso) ? SUNK_LIFT : UNLOCKED_LIFT);
    }
    for (const p of PROVINCES) {
      land.provinces.setLift(p.id, shownProvince(p.id) ? unlockedLift : 0);
      relief?.provinces.setLift(p.id, UNLOCKED_LIFT);
    }
  }, [shownCountry, shownProvince]);
  applyLiftsRef.current = applyLifts;
  useEffect(applyLifts, [applyLifts, landReady, reliefVersion]);

  // Filter: hide border lines between two locked places. Unlocked land keeps its own outline,
  // which also draws the edges it shares with locked neighbours.
  useEffect(() => {
    const land = landRef.current;
    if (!land) return;
    for (const c of COUNTRIES) land.countries.setBorderShown(c.iso, filters.lockedBorders || shownCountry(c.iso));
    for (const p of PROVINCES) land.provinces.setBorderShown(p.id, filters.lockedBorders || shownProvince(p.id));
  }, [landReady, filters.lockedBorders, shownCountry, shownProvince]);

  /** Country (and, when zoomed in on a province country, province) at a point. */
  const targetAt = useCallback((lat: number, lng: number): GlobeTarget | null => {
    const land = landRef.current;
    const country = land?.countries.regionAt(lat, lng);
    if (!land || !country) return null;
    const province = zoomedInRef.current && hasProvinces(country.iso) ? land.provinces.regionAt(lat, lng) : null;
    return { country, province };
  }, []);

  /**
   * What's on screen at a point. Follows the line of sight down onto the raised, mountainous land first:
   * in the tilted close-up view, the sea-level spot behind it can be a different country.
   */
  const heightAtRef = useRef(heightAt);
  heightAtRef.current = heightAt;
  const shownRef = useRef({ shownCountry, shownProvince });
  shownRef.current = { shownCountry, shownProvince };
  const targetOnScreen = useCallback((clientX: number, clientY: number): GlobeTarget | null => {
    const globe = globeRef.current;
    if (!globe) return null;
    const box = globe.renderer().domElement.getBoundingClientRect();
    const x = clientX - box.left, y = clientY - box.top;
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2((x / box.width) * 2 - 1, 1 - (y / box.height) * 2), globe.camera());
    const ground = COUNTRY_ALT + UNLOCKED_LIFT;
    const sphere = new THREE.Sphere();
    const hit = new THREE.Vector3();
    for (let alt = ground + (heightAtRef.current ? MAX_HEIGHT : 0); alt >= ground; alt -= 0.001) {
      sphere.radius = R * (1 + alt);
      if (!ray.ray.intersectSphere(sphere, hit)) continue;
      const { lat, lng } = globe.toGeoCoords(hit);
      if (alt - 0.001 >= ground + (heightAtRef.current?.(lat, lng) ?? 0)) continue;
      const t = targetAt(lat, lng);
      if (t && (t.province ? shownRef.current.shownProvince(t.province.id) : shownRef.current.shownCountry(t.country.iso))) return t;
    }
    const at = globe.toGlobeCoords(x, y);
    return at ? targetAt(at.lat, at.lng) : null;
  }, [targetAt]);

  const globeMaterial = useMemo(
    () => new THREE.MeshToonMaterial({ color: COLORS.ocean, emissive: '#3fa9e0', emissiveIntensity: 0.18 }),
    [],
  );

  useEffect(() => {
    const onResize = () => setSize({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Keep the latest callbacks reachable from the hand-built bubble DOM elements.
  const openRef = useRef(onOpen);
  openRef.current = onOpen;

  // Flies to a spot (a photo pin, or the country/province centre), then opens its page.
  const flyTo = useCallback(({ country, province }: GlobeTarget, lat?: number, lng?: number) => {
    const globe = globeRef.current;
    if (!globe || flyingRef.current) return;
    flyingRef.current = true;
    savePov(currentPov());
    globe.controls().autoRotate = false;
    const spot = province ?? country;
    globe.pointOfView({ lat: lat ?? spot.lat, lng: lng ?? spot.lng, altitude: 0.9 }, FLY_MS);
    window.setTimeout(() => openRef.current(country.iso, province?.id ?? null), FLY_MS);
  }, []);
  const flyRef = useRef(flyTo);
  flyRef.current = flyTo;

  const pauseSpin = useCallback(() => {
    const controls = globeRef.current?.controls();
    if (!controls) return;
    controls.autoRotate = false;
    window.clearTimeout(resumeTimer.current);
    resumeTimer.current = window.setTimeout(() => {
      if (!flyingRef.current) controls.autoRotate = true;
    }, AUTO_SPIN_RESUME_MS);
  }, []);

  // A newly unlocked place: turn to it and zoom in, then stay there.
  const onShownRef = useRef(onShown);
  onShownRef.current = onShown;
  useEffect(() => {
    const globe = globeRef.current;
    if (!show || !globe || !landReady || flyingRef.current) return;
    const place = show.province ?? show.country;
    const ms = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : SHOW_MS;
    flyingRef.current = true;
    globe.controls().autoRotate = false;
    globe.pointOfView({ lat: place.lat, lng: place.lng, altitude: altitudeFor(place) }, ms);
    window.setTimeout(() => {
      flyingRef.current = false;
      pauseSpin(); // the spin picks up again after a while, as after any touch
    }, ms);
    onShownRef.current?.();
  }, [show, landReady, pauseSpin]);

  // Zoom-dependent display, toggled directly (no React re-render of the globe).
  const wrapperRef = useRef<HTMLDivElement>(null);
  const handleZoom = useCallback((pov: { altitude: number }) => {
    const cl = wrapperRef.current?.classList;
    cl?.toggle('show-capital-names', pov.altitude < CAPITAL_NAMES_ALTITUDE);
    cl?.toggle('show-city-names', pov.altitude < CITY_NAMES_ALTITUDE);
    const zoomedIn = pov.altitude < PROVINCE_ALTITUDE;
    if (zoomedIn !== zoomedInRef.current) {
      zoomedInRef.current = zoomedIn;
      for (const l of [landRef.current, reliefRef.current]) if (l) l.provinces.object.visible = zoomedIn;
      applyLiftsRef.current();
      refreshHoverRef.current(); // the pointer may now be over a province instead of its country
    }
    nightRef.current?.setZoom(pov.altitude);
    const clouds = cloudsRef.current;
    if (clouds) {
      clouds.material.opacity = cloudOpacity(pov.altitude);
      clouds.group.visible = cloudsOnRef.current && clouds.material.opacity > 0.01;
    }
  }, []);

  useEffect(() => {
    wrapperRef.current?.classList.toggle('hide-city-names', !filters.cityNames);
    // Cities & capitals hides only their symbols: their names follow the City names switch.
    wrapperRef.current?.classList.toggle('hide-city-icons', !filters.cities);
    const clouds = cloudsRef.current;
    if (clouds) clouds.group.visible = filters.clouds && clouds.material.opacity > 0.01;
  }, [filters.cityNames, filters.cities, filters.clouds, landReady]);

  const handleReady = useCallback(() => {
    const globe = globeRef.current;
    if (!globe) return;
    const controls = globe.controls();
    // The camera never comes closer than 25 units to the surface, so a near plane of 1 (globe.gl uses
    // 0.05) gives ~20x the depth precision: thin stacked layers stop flickering through each other.
    const cam = globe.camera() as THREE.PerspectiveCamera;
    cam.near = 1;
    cam.updateProjectionMatrix();
    controls.autoRotate = true;
    controls.autoRotateSpeed = 0.45;
    controls.enableDamping = true;
    controls.minDistance = R * 1.25;
    controls.maxDistance = R * 5;
    controls.addEventListener('start', pauseSpin);

    const countries = buildLandMesh(COUNTRIES.map(countryRegion), COUNTRY_ALT);
    const provinces = buildLandMesh(PROVINCES.map(provinceRegion), PROVINCE_ALT, PROVINCE_BORDER);
    provinces.object.visible = false; // shown by handleZoom once zoomed in
    globe.scene().add(countries.object, provinces.object);
    landRef.current = { countries, provinces };
    const night = buildNightShade();
    night.mesh.visible = viewRef.current === 'daynight';
    globe.scene().add(night.mesh);
    nightRef.current = night;
    setLandReady(true);

    globe.pointOfView(savedPov ?? DEFAULT_POV, 0);
    handleZoom(globe.pointOfView());
    tiltRef.current = installCameraTilt(globe);

    // The default light sits fixed over the North Pole; this "sun" follows the camera from the
    // upper left instead, so every country is lit the same way.
    const sun = new THREE.DirectionalLight(0xffffff, 0.6 * Math.PI);
    globe.lights([new THREE.AmbientLight(0xcccccc, Math.PI), sun]);
    globe.scene().add(sun.target);
    const camera = globe.camera();
    const sunOffset = new THREE.Vector3();

    const { group: clouds, material: cloudMaterial } = makeClouds();
    clouds.name = 'clouds';
    globe.scene().add(clouds);
    cloudsRef.current = { group: clouds, material: cloudMaterial };
    handleZoom(currentPov()); // apply the zoom-dependent cloud fade straight away
    let frame = 0;
    const stars = buildStars();
    globe.scene().add(stars.points);
    const drift = () => {
      stars.update();
      clouds.rotation.y += 0.0006;
      sunOffset.set(-1, 1.2, 0).applyQuaternion(camera.quaternion).multiplyScalar(180);
      sun.position.copy(camera.position).setLength(320).add(sunOffset);
      frame = requestAnimationFrame(drift);
    };
    drift();
    clouds.userData.stop = () => cancelAnimationFrame(frame);
  }, [pauseSpin, handleZoom]);

  // The rise from below the screen: shifting the camera's picture, rather than the canvas, keeps the whole
  // screen covered in stars. Nothing is drawn while the front page hides it.
  const sizeRef = useRef(size);
  sizeRef.current = size;
  useEffect(() => {
    const globe = globeRef.current;
    if (!globe || !landReady) return;
    const camera = globe.camera() as THREE.PerspectiveCamera;
    let paused = false;
    const place = (p: number) => {
      const { w, h } = sizeRef.current;
      const left = 1 - THREE.MathUtils.clamp((p - 0.25) / 0.65, 0, 1);
      if (left > 0) camera.setViewOffset(w, h, 0, -h * left ** 2, w, h);
      else if (camera.view?.enabled) camera.clearViewOffset();
      wrapperRef.current!.style.opacity = String(THREE.MathUtils.smoothstep(p, 0.15, 0.6));
      if (paused !== p <= 0.1) {
        paused = p <= 0.1;
        if (paused) globe.pauseAnimation();
        else globe.resumeAnimation();
      }
    };
    place(progress.get());
    return progress.on('change', place);
  }, [progress, landReady, size]);

  // The wheel zooms on (or just around) the globe and scrolls the page in open space. What a turn of the wheel
  // does is settled when it starts, so arriving at the globe doesn't run straight on into zooming.
  useEffect(() => {
    const wrapper = wrapperRef.current;
    const globe = globeRef.current;
    if (!wrapper || !globe || !landReady) return;
    const canvas = globe.renderer().domElement;
    const ray = new THREE.Raycaster();
    const centre = new THREE.Vector3();
    let last = 0;
    let zooming = false;
    const onAnyWheel = (e: WheelEvent) => {
      if (!e.isTrusted) return;
      if (e.timeStamp - last > WHEEL_PAUSE_MS) {
        const box = canvas.getBoundingClientRect();
        const at = new THREE.Vector2(((e.clientX - box.left) / box.width) * 2 - 1, 1 - ((e.clientY - box.top) / box.height) * 2);
        ray.setFromCamera(at, globe.camera());
        zooming = wrapper.contains(e.target as Node) && ray.ray.distanceToPoint(centre) < R * WHEEL_REACH;
      }
      last = e.timeStamp;
    };
    const onWheel = (e: WheelEvent) => {
      if (!e.isTrusted) return; // our own copy, below
      if (!zooming) return e.stopPropagation(); // the page scrolls instead
      if (e.target === canvas) return; // the globe's own controls zoom
      // Over a photo bubble: hand it to the globe.
      e.preventDefault();
      e.stopPropagation();
      canvas.dispatchEvent(new WheelEvent('wheel', e));
    };
    window.addEventListener('wheel', onAnyWheel, { capture: true, passive: true });
    wrapper.addEventListener('wheel', onWheel, { capture: true, passive: false });
    return () => {
      window.removeEventListener('wheel', onAnyWheel, { capture: true });
      wrapper.removeEventListener('wheel', onWheel, { capture: true });
    };
  }, [landReady]);

  useEffect(() => {
    if (nightRef.current) nightRef.current.mesh.visible = view === 'daynight';
    const refresh = () => {
      sunRef.current = sunDirection();
      nightRef.current?.updateSun();
      wrapperRef.current?.querySelectorAll<HTMLElement>('[data-lat]').forEach(markNight);
    };
    refresh();
    if (view !== 'daynight') return;
    const timer = window.setInterval(refresh, SUN_UPDATE_MS);
    return () => window.clearInterval(timer);
  }, [view, landReady, markNight]);

  // Hover: find what's under the pointer from its lat/lng (the merged meshes have no per-region objects).
  useEffect(() => {
    const globe = globeRef.current;
    const tip = tipRef.current;
    if (!globe || !landReady || !tip) return;
    const canvas = globe.renderer().domElement;
    let frame = 0;
    let last: string | null = null;
    let lastHtml = '';
    let pointer: PointerEvent | null = null;
    const refresh = () => {
      const e = pointer;
      if (!e) return;
      const t = targetOnScreen(e.clientX, e.clientY);
      const key = t ? (t.province ? `p:${t.province.id}` : `c:${t.country.iso}`) : null;
      if (key !== last) {
        last = key;
        setHovered(key);
        if (t) pauseSpin();
        canvas.style.cursor = t ? 'pointer' : '';
      }
      const html = t ? tooltipRef.current(t) : '';
      if (html !== lastHtml) tip.innerHTML = lastHtml = html;
      tip.style.display = t ? 'block' : 'none';
      tip.style.transform = `translate(${e.clientX + 16}px, ${e.clientY + 16}px)`;
    };
    refreshHoverRef.current = refresh;
    const onMove = (e: PointerEvent) => {
      pointer = e;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(refresh);
    };
    const onLeave = () => {
      cancelAnimationFrame(frame);
      pointer = null;
      last = null;
      setHovered(null);
      tip.style.display = 'none';
    };
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerleave', onLeave);
    return () => {
      cancelAnimationFrame(frame);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerleave', onLeave);
    };
  }, [landReady, pauseSpin, targetOnScreen]);

  // On leaving: a layout effect, because by the time ordinary effects clean up the globe is already gone.
  useLayoutEffect(
    () => () => {
      window.clearTimeout(resumeTimer.current);
      const globe = globeRef.current;
      if (!globe || !tiltRef.current) return; // not ready yet: nothing to remember
      if (!flyingRef.current) savePov(currentPov());
      globe.scene().getObjectByName('clouds')?.userData.stop?.();
      // Browsers keep a removed canvas's graphics memory for a long time; enough visits crashed the graphics.
      globe.renderer().forceContextLoss();
    },
    [],
  );

  // Cities, place symbols and photo bubbles share globe.gl's single HTML-element layer.
  const allMarkers = useMemo<Marker[]>(() => {
    // Cities appear once their country (or, for USA/Canada/China, their province) is unlocked.
    const visibleCities = ALL_CITIES.filter((m) => (m.province ? shownProvince(m.province) : shownCountry(m.iso)));
    const out: Marker[] = [...visibleCities];
    const bubbles: (Marker & { kind: 'bubble' })[] = [];

    for (const u of unlocked) {
      const country = getCountry(u.iso);
      if (!country) continue;
      for (const p of u.pins) {
        const province = getProvince(p.province) ?? null;
        // A tagged place the globe doesn't show yet gets its own symbol.
        if (!visibleCities.some((c) => Math.hypot(c.lat - p.lat, c.lng - p.lng) < 0.25)) {
          out.push({ kind: 'place', place: p.kind, lat: p.lat, lng: p.lng, name: p.name });
        }
        bubbles.push({
          kind: 'bubble',
          lat: p.lat,
          lng: p.lng,
          target: { country, province },
          count: p.count,
          thumbUrl: p.thumbUrl,
          label: `${p.name || (province ?? country).name}, ${(province ?? country).name}`,
          latestAt: p.latestAt,
        });
      }
      // Photos without a place: one bubble at the centre of their province, or of the country.
      for (const p of u.provinces) {
        const province = getProvince(p.id);
        if (province && p.unplacedCount > 0) {
          bubbles.push({
            kind: 'bubble',
            lat: province.lat,
            lng: province.lng,
            target: { country, province },
            count: p.unplacedCount,
            thumbUrl: p.coverUrl!,
            label: `${province.name}, ${country.name}`,
            latestAt: p.unplacedLatestAt ?? '',
          });
        }
      }
      if (u.unplacedCount > 0) {
        bubbles.push({
          kind: 'bubble',
          lat: country.lat,
          lng: country.lng,
          target: { country, province: null },
          count: u.unplacedCount,
          thumbUrl: u.coverUrl!,
          label: country.name,
          latestAt: u.unplacedLatestAt ?? '',
        });
      }
    }
    return [...out, ...pickBubbles(bubbles)];
  }, [unlocked, shownCountry, shownProvince]);
  // Filtered separately, so a switch doesn't re-pick the random half of the bubbles.
  const markers = useMemo(
    () => allMarkers.filter((m) => (m.kind === 'bubble' ? filters.bubbles : m.kind === 'city' || filters.places)),
    [allMarkers, filters.bubbles, filters.places],
  );

  // A stem under each shown bubble, rebuilt when the bubbles change.
  useEffect(() => {
    const globe = globeRef.current;
    if (!globe || !landReady) return;
    const stems = buildStems(markers.filter((m) => m.kind === 'bubble'), heightAt);
    globe.scene().add(stems);
    return () => {
      globe.scene().remove(stems);
      stems.dispose();
    };
  }, [markers, landReady, heightAt]);

  const markerAltitude = useCallback(
    (d: object) => {
      const m = d as Marker;
      return (m.kind === 'bubble' ? STEM_ALT : SYMBOL_ALT) + (heightAt?.(m.lat, m.lng) ?? 0);
    },
    [heightAt],
  );

  // Stable so globe.gl doesn't rebuild every marker on each hover re-render.
  const buildMarker = useCallback(
    (d: object) => {
      const m = d as Marker;
      // The globe positions `el` with its own CSS transform, so animations live on inner elements.
      const el = document.createElement('div');
      el.dataset.lat = String(m.lat);
      el.dataset.lng = String(m.lng);
      if (m.kind === 'city' || m.kind === 'place') {
        const rankClass = m.kind === 'place' ? 'is-place' : m.rank === 'capital' ? 'is-capital' : m.rank === 'provinceCapital' ? 'is-province-capital' : '';
        el.className = `city-marker ${rankClass}`;
        el.innerHTML = m.kind === 'city' ? CITY_DOT : placeIconHtml(m.place);
        const label = document.createElement('span');
        label.className = 'city-label';
        label.textContent = m.name;
        el.append(label);
        markNight(el);
        return el;
      }
      el.className = 'photo-bubble-anchor';
      const btn = document.createElement('button');
      btn.className = 'photo-bubble';
      btn.title = `${m.label}: ${m.count} photo${m.count === 1 ? '' : 's'}`;
      btn.innerHTML = `<img src="${m.thumbUrl}" alt="" draggable="false" /><span class="photo-bubble-count">${m.count}</span>`;
      btn.onclick = (e) => {
        e.stopPropagation();
        flyRef.current(m.target, m.lat, m.lng);
      };
      btn.onpointerenter = pauseSpin;
      el.appendChild(btn);
      markNight(el);
      return el;
    },
    [pauseSpin, markNight],
  );

  return (
    <>
      <div ref={wrapperRef} className="globe-wrapper">
        <GlobeGL
          ref={globeRef}
          width={size.w}
          height={size.h}
          backgroundColor="rgba(0,0,0,0)"
          globeMaterial={globeMaterial}
          showAtmosphere
          atmosphereColor="#c9f0ff"
          atmosphereAltitude={0.22}
          onGlobeReady={handleReady}
          showPointerCursor={false}
          onGlobeClick={(_, event) => {
            const t = targetOnScreen(event.clientX, event.clientY);
            if (!t) return;
            const open = t.province ? unlockedProvinces.has(t.province.id) : unlockedCountries.has(t.country.iso);
            if (open) flyTo(t);
            else onLockedClick(t, event.clientX, event.clientY);
          }}
          onZoom={handleZoom}
          htmlElementsData={markers}
          htmlLat="lat"
          htmlLng="lng"
          htmlAltitude={markerAltitude}
          htmlElement={buildMarker}
          htmlElementVisibilityModifier={(el, visible) => {
            el.style.opacity = visible ? '1' : '0';
            // Cities and symbols are decoration: clicks pass through them to the land underneath.
            if (el.classList.contains('photo-bubble-anchor')) el.style.pointerEvents = visible ? 'auto' : 'none';
          }}
        />
      </div>
      {/* Outside the globe's stacking layer, so the tooltip draws above every marker. */}
      <div ref={tipRef} className="globe-tip-floating" />
    </>
  );
}
