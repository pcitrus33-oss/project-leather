import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { AnimatePresence, motion, useTransform, type MotionValue } from 'motion/react';
import Globe, { type GlobeTarget } from '../components/Globe';
import { api, type GlobeView, type UnlockedCountry } from '../lib/api';
import GlobeBoundary from '../components/GlobeBoundary';
import Flag from '../components/Flag';
import SideDock from '../components/SideDock';
import CountriesSheet from '../components/CountriesSheet';
import { DEV, useRevealAll } from '../lib/devMode';
import { DEFAULT_FILTERS, setGlobeFilters, useGlobeFilters, type GlobeFilters } from '../lib/globeFilters';
import { useSiteTitle } from '../lib/siteTitle';
import './GlobePage.css';

interface Props {
  unlocked: UnlockedCountry[];
  loaded: boolean;
  loadError: string | null;
  /** 0 while on the front page, 1 once the globe has risen into place. */
  progress: MotionValue<number>;
  /** The globe has arrived: show its menus and let it be used. */
  active: boolean;
  /** False at first, so building the globe doesn't hold up the front page. */
  mounted: boolean;
  /** A newly unlocked place to fly to once the globe is on screen. */
  show: GlobeTarget | null;
  onShown: () => void;
  onAdd: (iso?: string, province?: string) => void;
  onFront: () => void;
}

/** Space and the globe, on a fixed layer behind the front page (see HomePage). */
export default function GlobePage({ unlocked, loaded, loadError, progress, active, mounted, show, onShown, onAdd, onFront }: Props) {
  const navigate = useNavigate();
  const siteTitle = useSiteTitle();
  const [lockedPopup, setLockedPopup] = useState<{ target: GlobeTarget; x: number; y: number } | null>(null);
  const revealAll = useRevealAll();
  const [view, setView] = useState<GlobeView>('day');
  const filters = useGlobeFilters();
  const [filterOpen, setFilterOpen] = useState(false);
  // Map Color and Topography are looks (like Night side), so switching them off doesn't count as hiding something.
  const somethingHidden = FILTER_SWITCHES.some(([key]) => !filters[key]);
  // In the URL (replacing, not pushing), so Back from a country opened from the list returns to the list.
  const [params, setParams] = useSearchParams();
  const listOpen = active && params.has('countries');
  const darkness = useTransform(progress, [0, 0.45], [0, 1]);
  const setListOpen = useCallback((open: boolean) => setParams(open ? { countries: '' } : {}, { replace: true }), [setParams]);

  useEffect(() => {
    api
      .settings()
      .then((s) => setView(s.globeView))
      .catch(() => {}); // the globe still works in the default view
  }, []);

  useEffect(() => {
    if (!active) setLockedPopup(null);
  }, [active]);

  const photoTotal = unlocked.reduce((n, u) => n + u.count, 0);

  // Saved to settings like the Settings page's globe view; put back if saving fails.
  const chooseView = (next: GlobeView) => {
    const previous = view;
    setView(next);
    api.saveSettings({ globeView: next }).catch(() => setView(previous));
  };

  return (
    // Close on pointer-down: the globe reports clicks on pointer-up, so a new popup opens after this.
    <div className={`globe-page ${active ? 'is-active' : ''}`} onPointerDown={() => setLockedPopup(null)}>
      <motion.div className="globe-space" style={{ opacity: darkness }} />
      {mounted && (
        <GlobeBoundary>
          <Globe
            unlocked={unlocked}
            revealAll={revealAll}
            view={view}
            filters={filters}
            progress={progress}
            show={active ? show : null}
            onShown={onShown}
            onOpen={(iso, province) => navigate(province ? `/country/${iso}/${province}` : `/country/${iso}`)}
            onLockedClick={(target, x, y) => setLockedPopup({ target, x, y })}
          />
        </GlobeBoundary>
      )}

      <motion.header
        className="globe-header"
        initial={false}
        animate={active ? { y: 0, opacity: 1 } : { y: -40, opacity: 0 }}
        transition={{ type: 'spring', stiffness: 300, damping: 26 }}
      >
        <button className="title globe-logo" onClick={onFront} title="Back up to the front page">
          {siteTitle}
        </button>
      </motion.header>

      {/* Kept out while there's nothing on the globe yet, so "Unlock a country" is easy to find. */}
      {active && <SideDock pinned={loaded && unlocked.length === 0} label="Globe menu" dot={somethingHidden}>
        <div className="globe-dock-stat">
          <b>{unlocked.length}</b>
          <span>{unlocked.length === 1 ? 'Country' : 'Countries'} visited</span>
        </div>
        <div className="globe-dock-stat">
          <b>{photoTotal}</b>
          <span>{photoTotal === 1 ? 'Photo' : 'Photos'} uploaded</span>
        </div>
        <button className="btn btn-pink" onClick={() => onAdd()}>
          Unlock a country
        </button>
        <button className="btn" onClick={() => setFilterOpen((o) => !o)} aria-expanded={filterOpen}>
          Filter {filterOpen ? '▴' : '▾'}
        </button>
        {filterOpen && (
          <div className="globe-filter">
            {FILTER_SWITCHES.map(([key, name]) => (
              <Switch key={key} name={name} on={filters[key]} onChange={(on) => setGlobeFilters({ ...filters, [key]: on })} />
            ))}
            <Switch name="Map Color" on={filters.mapColor} onChange={(on) => setGlobeFilters({ ...filters, mapColor: on })} />
            <Switch name="Topography" on={filters.topography} onChange={(on) => setGlobeFilters({ ...filters, topography: on })} />
            <Switch name="Night side" on={view === 'daynight'} onChange={(on) => chooseView(on ? 'daynight' : 'day')} />
            <button className="btn btn-quiet" disabled={!somethingHidden} onClick={() => setGlobeFilters({ ...DEFAULT_FILTERS, mapColor: filters.mapColor, topography: filters.topography })}>
              Show all
            </button>
          </div>
        )}
        <button className="btn" onClick={onFront}>
          Front page
        </button>
        <Link to="/settings" className="btn">
          Settings
        </Link>
        {DEV && (
          <Link to="/settings" className="chip dev-chip" title="Developer site: sandbox data, see Settings for tools">
            Developer site{revealAll ? ' · all shown' : ''}
          </Link>
        )}
      </SideDock>}

      {active && <CountriesSheet unlocked={unlocked} open={listOpen} onOpenChange={setListOpen} />}

      {loadError && <div className="globe-alert chip cartoon">😿 Can’t reach the photo server — is it running?</div>}

      <AnimatePresence>
        {active && loaded && !loadError && unlocked.length === 0 && (
          <motion.div
            className="globe-hint card cartoon"
            initial={{ y: 20, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 20, opacity: 0 }}
          >
            Your globe is all gray! Unlock your first country from the menu 👉
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {lockedPopup && (
          <motion.div
            className="locked-popup card cartoon"
            style={{
              left: Math.min(lockedPopup.x, window.innerWidth - 240),
              top: Math.min(lockedPopup.y + 12, window.innerHeight - 150),
            }}
            initial={{ scale: 0.5, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.5, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 500, damping: 25 }}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <b>
              <Flag country={lockedPopup.target.country} /> {(lockedPopup.target.province ?? lockedPopup.target.country).name}
            </b>
            <span>
              {lockedPopup.target.province ? `${lockedPopup.target.country.name} · ` : ''}Not unlocked yet!
            </span>
            <button
              className="btn btn-yellow"
              onClick={() => {
                onAdd(lockedPopup.target.country.iso, lockedPopup.target.province?.id);
                setLockedPopup(null);
              }}
            >
              📸 Add photos
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

const FILTER_SWITCHES: [keyof GlobeFilters, string][] = [
  ['bubbles', 'Photo bubbles'],
  ['cities', 'Cities & capitals'],
  ['places', 'Place symbols'],
  ['lockedBorders', 'Locked borders'],
  ['cityNames', 'City names'],
  ['clouds', 'Clouds'],
];

function Switch({ name, on, onChange }: { name: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="globe-switch">
      <span>{name}</span>
      <input type="checkbox" role="switch" checked={on} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}
