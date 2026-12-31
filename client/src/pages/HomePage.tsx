import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router';
import { animate, useMotionValue, useReducedMotion, useSpring } from 'motion/react';
import FrontPage from '../components/FrontPage';
import UnlockModal from '../components/UnlockModal';
import { api, type Photo, type UnlockedCountry, type UploadResult } from '../lib/api';
import { celebrate } from '../lib/celebrate';
import GlobePage from './GlobePage';
import type { GlobeTarget } from '../components/Globe';
import { getCountry } from '../lib/countries';
import { getProvince } from '../lib/provinces';
import './HomePage.css';

/** How far down the way to the globe (0 to 1) the globe has arrived and can be used. */
const ARRIVED = 0.94;
const GLIDE_S = 2;
/** The globe takes about a second to build: let the front page appear first. */
const GLOBE_DELAY_MS = 500;

/** Where the front page was scrolled to, for coming Back to it. */
let savedScroll = 0;

const globeTop = () => document.documentElement.scrollHeight - window.innerHeight;

/**
 * The front page and the globe as one long scroll. The front page scrolls normally; after it comes an empty
 * stretch (.home-descent) whose scroll position darkens the page, brings out the stars and raises the globe,
 * which is all drawn on a fixed layer behind. `/` is the front page and `/globe` the end of the scroll;
 * the address follows along without adding history entries.
 */
export default function HomePage() {
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const cameBack = useNavigationType() === 'POP';
  const reducedMotion = useReducedMotion();

  const [unlocked, setUnlocked] = useState<UnlockedCountry[]>([]);
  const [gallery, setGallery] = useState<Photo[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [modal, setModal] = useState<{ open: boolean; iso?: string; province?: string }>({ open: false });

  const [onGlobe, setOnGlobe] = useState(pathname === '/globe');
  const onGlobeRef = useRef(onGlobe);
  const [onFront, setOnFront] = useState(!onGlobe);
  const [globeMounted, setGlobeMounted] = useState(onGlobe);
  const frontRef = useRef<HTMLElement>(null);

  /** 0 on the front page, 1 at the globe; the spring smooths out the steps of a mouse wheel. */
  const progress = useMotionValue(onGlobe ? 1 : 0);
  const smooth = useSpring(progress, { stiffness: 220, damping: 40 });

  const refresh = useCallback(
    () =>
      Promise.all([api.countries(), api.gallery()])
        .then(([countries, { photos }]) => {
          setUnlocked(countries);
          setGallery(photos);
          setLoadError(null);
        })
        .catch((e: Error) => setLoadError(e.message))
        .finally(() => setLoaded(true)),
    [],
  );
  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    if (!loaded || globeMounted) return;
    const timer = window.setTimeout(() => setGlobeMounted(true), GLOBE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [loaded, globeMounted]);

  // ---------- Scrolling ----------

  const readScroll = useCallback(() => {
    const front = frontRef.current;
    if (!front) return;
    // The way down starts when the end of the front page comes into view.
    const start = Math.max(0, front.offsetHeight - window.innerHeight);
    const p = Math.min(1, Math.max(0, (window.scrollY - start) / Math.max(1, globeTop() - start)));
    progress.set(p);
    if (!onGlobeRef.current) savedScroll = window.scrollY;
    if (p > 0) setGlobeMounted(true);
    setOnFront(p < 0.12);
    onGlobeRef.current = p >= ARRIVED;
    setOnGlobe(onGlobeRef.current);
  }, [progress]);

  const restored = useRef(false);
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.classList.add('is-home');
    const restoration = window.history.scrollRestoration;
    window.history.scrollRestoration = 'manual';
    // The gallery changes the page's height as it loads; stay at the globe when we're there.
    const stay = () => {
      if (onGlobeRef.current) window.scrollTo(0, globeTop());
      readScroll();
    };
    if (!onGlobeRef.current) window.scrollTo(0, 0);
    stay();
    smooth.jump(progress.get());
    const observer = new ResizeObserver(stay);
    observer.observe(frontRef.current!);
    window.addEventListener('scroll', readScroll, { passive: true });
    window.addEventListener('resize', stay);
    return () => {
      root.classList.remove('is-home');
      window.history.scrollRestoration = restoration;
      observer.disconnect();
      window.removeEventListener('scroll', readScroll);
      window.removeEventListener('resize', stay);
    };
  }, [readScroll, progress, smooth]);

  // Back from a photo's country: return to the same spot once the gallery is there to scroll through.
  const backTo = useRef(cameBack && !onGlobe ? savedScroll : 0);
  useLayoutEffect(() => {
    if (!loaded || restored.current) return;
    restored.current = true;
    if (backTo.current > 0 && !onGlobeRef.current) window.scrollTo(0, backTo.current);
  }, [loaded]);

  // Keep the address in step (and out of the list's ?countries once we leave the globe).
  useEffect(() => {
    const path = onGlobe ? '/globe' : '/';
    if (pathname !== path) navigate({ pathname: path, search: onGlobe ? search : '' }, { replace: true });
  }, [onGlobe, pathname, search, navigate]);

  const glide = useRef<{ stop: () => void } | null>(null);
  const glideTo = useCallback(
    (top: () => number) => {
      glide.current?.stop();
      if (reducedMotion) return window.scrollTo(0, top());
      const from = window.scrollY;
      // The end is measured as it goes: the page grows while new gallery photos load.
      glide.current = animate(0, 1, { duration: GLIDE_S, ease: [0.45, 0, 0.2, 1], onUpdate: (t) => window.scrollTo(0, from + (top() - from) * t) });
    },
    [reducedMotion],
  );
  useEffect(() => {
    // Scrolling by hand takes over from a glide.
    const stop = () => glide.current?.stop();
    window.addEventListener('wheel', stop, { passive: true });
    window.addEventListener('touchstart', stop, { passive: true });
    return () => {
      stop();
      window.removeEventListener('wheel', stop);
      window.removeEventListener('touchstart', stop);
    };
  }, []);

  // No scrolling away behind the upload window or the countries list.
  const locked = modal.open || (onGlobe && new URLSearchParams(search).has('countries'));
  useEffect(() => {
    if (!locked) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [locked]);

  // ---------- Adding photos ----------

  const unlockedIsos = useMemo(() => new Set(unlocked.map((u) => u.iso)), [unlocked]);
  const unlockedProvinces = useMemo(() => new Set(unlocked.flatMap((u) => u.provinces.map((p) => p.id))), [unlocked]);
  const add = useCallback((iso?: string, province?: string) => setModal({ open: true, iso, province }), []);

  /** Just unlocked: the globe turns to it and zooms in, once it's on screen. */
  const [show, setShow] = useState<GlobeTarget | null>(null);
  const handleUploaded = async (iso: string, result: UploadResult, province: string | null) => {
    setModal({ open: false });
    if (result.newlyUnlocked) celebrate();
    await refresh();
    if (!result.newlyUnlocked) return;
    setShow({ country: getCountry(iso)!, province: getProvince(province) ?? null });
    if (!onGlobeRef.current) glideTo(globeTop);
  };

  return (
    <div className="home">
      <GlobePage
        unlocked={unlocked}
        loaded={loaded}
        loadError={loadError}
        progress={smooth}
        active={onGlobe}
        mounted={globeMounted}
        show={show}
        onShown={() => setShow(null)}
        onAdd={add}
        onFront={() => glideTo(() => 0)}
      />
      <FrontPage
        sectionRef={frontRef}
        unlocked={unlocked}
        photos={gallery}
        loaded={loaded}
        active={onFront}
        onPhotos={setGallery}
        onDeleted={refresh}
        onAdd={() => add()}
        onGlobe={() => glideTo(globeTop)}
      />
      <div className="home-descent" />

      <UnlockModal
        open={modal.open}
        iso={modal.iso}
        province={modal.province}
        unlockedIsos={unlockedIsos}
        unlockedProvinces={unlockedProvinces}
        onClose={() => setModal({ open: false })}
        onUploaded={handleUploaded}
      />
    </div>
  );
}
