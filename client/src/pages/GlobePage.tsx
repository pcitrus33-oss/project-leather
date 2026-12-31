import { useCallback, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { motion, useTransform, type MotionValue } from 'motion/react';
import Globe from '../components/Globe';
import type { GlobeView, UnlockedCountry } from '../lib/api';
import GlobeBoundary from '../components/GlobeBoundary';
import SideDock from '../components/SideDock';
import CountriesSheet from '../components/CountriesSheet';
import { DEFAULT_FILTERS, setGlobeFilters, useGlobeFilters, type GlobeFilters } from '../lib/globeFilters';
import { SITE_TITLE } from '../lib/siteTitle';
import './GlobePage.css';

interface Props {
  unlocked: UnlockedCountry[];
  /** How the globe is drawn until the visitor chooses. */
  defaultView: GlobeView;
  loadError: string | null;
  /** 0 while on the front page, 1 once the globe has risen into place. */
  progress: MotionValue<number>;
  /** The globe has arrived: show its menus and let it be used. */
  active: boolean;
  /** False at first, so building the globe doesn't hold up the front page. */
  mounted: boolean;
  onFront: () => void;
}

const VIEW_KEY = 'globe-view';
/** The visitor's own day/night choice, remembered on their device. */
function savedView(): GlobeView | null {
  try {
    const v = localStorage.getItem(VIEW_KEY);
    return v === 'day' || v === 'daynight' ? v : null;
  } catch {
    return null;
  }
}

/** Space and the globe, on a fixed layer behind the front page (see HomePage). */
export default function GlobePage({ unlocked, defaultView, loadError, progress, active, mounted, onFront }: Props) {
  const navigate = useNavigate();
  const [chosenView, setChosenView] = useState(savedView);
  const view = chosenView ?? defaultView;
  const filters = useGlobeFilters();
  const [filterOpen, setFilterOpen] = useState(false);
  // Map Color and Topography are looks (like Night side), so switching them off doesn't count as hiding something.
  const somethingHidden = FILTER_SWITCHES.some(([key]) => !filters[key]);
  // In the URL (replacing, not pushing), so Back from a country opened from the list returns to the list.
  const [params, setParams] = useSearchParams();
  const listOpen = active && params.has('countries');
  const darkness = useTransform(progress, [0, 0.45], [0, 1]);
  const setListOpen = useCallback((open: boolean) => setParams(open ? { countries: '' } : {}, { replace: true }), [setParams]);

  const photoTotal = unlocked.reduce((n, u) => n + u.count, 0);

  const chooseView = (next: GlobeView) => {
    setChosenView(next);
    try {
      localStorage.setItem(VIEW_KEY, next);
    } catch {
      // storage unavailable: the choice just won't be remembered
    }
  };

  return (
    <div className={`globe-page ${active ? 'is-active' : ''}`}>
      <motion.div className="globe-space" style={{ opacity: darkness }} />
      {mounted && (
        <GlobeBoundary>
          <Globe
            unlocked={unlocked}
            view={view}
            filters={filters}
            progress={progress}
            onOpen={(iso, province) => navigate(province ? `/country/${iso}/${province}` : `/country/${iso}`)}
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
          {SITE_TITLE}
        </button>
      </motion.header>

      {active && <SideDock pinned={false} label="Globe menu" dot={somethingHidden}>
        <div className="globe-dock-stat">
          <b>{unlocked.length}</b>
          <span>{unlocked.length === 1 ? 'Country' : 'Countries'} visited</span>
        </div>
        <div className="globe-dock-stat">
          <b>{photoTotal}</b>
          <span>{photoTotal === 1 ? 'Photo' : 'Photos'}</span>
        </div>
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
      </SideDock>}

      {active && <CountriesSheet unlocked={unlocked} open={listOpen} onOpenChange={setListOpen} />}

      {loadError && <div className="globe-alert chip cartoon">😿 The photos couldn’t be loaded. Try refreshing the page.</div>}
    </div>
  );
}

const FILTER_SWITCHES: [keyof GlobeFilters, string][] = [
  ['bubbles', 'Photo bubbles'],
  ['cities', 'Cities & capitals'],
  ['places', 'Place symbols'],
  ['lockedBorders', 'Unvisited borders'],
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
