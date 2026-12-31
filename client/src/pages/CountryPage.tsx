import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { AnimatePresence, motion } from 'motion/react';
import { loadSite, type Photo, type UnlockedCountry, type UnlockedProvince } from '../lib/api';
import { getCountry, territoriesOf } from '../lib/countries';
import { getProvince, hasProvinces, provinceWord } from '../lib/provinces';
import CountrySilhouette from '../components/CountrySilhouette';
import { PhotoGrid } from '../components/PhotoGrid';
import Flag from '../components/Flag';
import PhotoDetail from '../components/PhotoDetail';
import PlaceRow from '../components/PlaceRow';
import './CountryPage.css';

/**
 * A country's photo page, or for USA/Canada/China either the country's catalogue of visited
 * provinces (/country/CAN) or one province's photo page (/country/CAN/CA-ON).
 */
export default function CountryPage() {
  const { iso = '', province: provinceParam } = useParams();
  const navigate = useNavigate();
  /** Opened from a flag or photo on the front page, so that's where the back button goes. */
  const fromFront = useLocation().state?.from === 'front';
  const country = getCountry(iso);
  const province = getProvince(provinceParam);
  const validProvince = !provinceParam || province?.iso === iso;
  const catalogue = hasProvinces(iso) && !province;
  const place = province ?? country;
  const parent = getCountry(country?.parent);

  const [site, setSite] = useState<{ countries: UnlockedCountry[]; photos: Photo[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openIndex, setOpenIndex] = useState(-1);

  useEffect(() => {
    loadSite().then(setSite, (e: Error) => setError(e.message));
  }, []);
  useEffect(() => {
    window.scrollTo(0, 0);
    setOpenIndex(-1);
  }, [iso, provinceParam]);

  const loading = !site && !error;
  const visited = site?.countries.find((c) => c.iso === iso);
  const provinces = visited?.provinces ?? [];
  const unlocked = province ? provinces.some((p) => p.id === province.id) : !!visited;
  const photos = useMemo(
    () => (site?.photos ?? []).filter((p) => p.iso === iso && (!province || p.province === province.id)),
    [site, iso, province],
  );
  // A country with overseas territories links to the visited ones.
  const openTerritories = territoriesOf(iso).filter((t) => site?.countries.some((c) => c.iso === t.iso));

  const goBack = () => {
    // Use real history when we came from inside the site, so browser Back/Forward stay in sync.
    if ((window.history.state?.idx ?? 0) > 0) navigate(-1);
    else navigate('/globe');
  };

  if (!country || !validProvince) {
    return (
      <div className="country-page">
        <div className="country-empty">
          <h2 className="title">Hmm, that place isn’t on the map.</h2>
          <button className="btn btn-pink" onClick={() => navigate('/globe')}>
            Back to the globe
          </button>
        </div>
      </div>
    );
  }

  return (
    <motion.div
      className="country-page"
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, ease: 'easeOut' }}
    >
      <header className="country-header">
        <div className="country-header-side">
          <button className="btn btn-quiet" onClick={province && !fromFront ? () => navigate('/globe') : goBack}>
            ← {fromFront ? 'Front page' : 'Globe'}
          </button>
        </div>

        <div className="country-heading">
          <div className="country-silhouette">
            <CountrySilhouette country={place!} size={64} />
          </div>
          <h1 className="title country-name">{place!.name}</h1>
          <div className="eyebrow country-sub">
            <Flag country={country} />
            <span>
              {province && `${province.type} · ${country.name} · `}
              {parent && `Territory · ${parent.name} · `}
              {loading
                ? 'Loading…'
                : catalogue
                  ? `${provinces.length} ${provinceWord(iso)}${provinces.length === 1 ? '' : 's'} · ${photos.length} photo${photos.length === 1 ? '' : 's'}`
                  : `${photos.length} photo${photos.length === 1 ? '' : 's'}`}
            </span>
          </div>
          {openTerritories.length > 0 && (
            <div className="eyebrow country-territories">
              Also{' '}
              {openTerritories.map((t, i) => (
                <span key={t.iso}>
                  {i > 0 && ' · '}
                  <Link to={`/country/${t.iso}`}>{t.name}</Link>
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="country-header-side is-end">
          {province && (
            <button className="btn btn-quiet" onClick={() => navigate(`/country/${iso}`)}>
              ← {country.name}
            </button>
          )}
          {parent && (
            <button className="btn btn-quiet" onClick={() => navigate(`/country/${parent.iso}`)}>
              ← {parent.name}
            </button>
          )}
        </div>
      </header>

      <main className="country-main">
        {error && <div className="country-error">{error}</div>}

        {site && unlocked && !catalogue && photos.length === 0 && <p className="country-shy">Too shy to post~</p>}

        {site && !unlocked && (
          <div className="country-empty">
            <h2 className="title">Not visited yet</h2>
            <p>There are no photos from {place!.name} so far.</p>
          </div>
        )}

        {catalogue ? (
          <ProvinceCatalogue iso={iso} provinces={provinces} onOpen={(id) => navigate(`/country/${iso}/${id}`)} />
        ) : (
          photos.length > 0 && <PhotoGrid photos={photos} onOpen={setOpenIndex} />
        )}
      </main>

      <AnimatePresence>
        {photos[openIndex] && <PhotoDetail photos={photos} index={openIndex} onIndex={setOpenIndex} onClose={() => setOpenIndex(-1)} />}
      </AnimatePresence>
    </motion.div>
  );
}

function ProvinceCatalogue({ iso, provinces, onOpen }: { iso: string; provinces: UnlockedProvince[]; onOpen: (id: string) => void }) {
  const rows = provinces
    .map((p) => ({ ...p, info: getProvince(p.id) }))
    .filter((p) => p.info)
    .sort((a, b) => a.info!.name.localeCompare(b.info!.name));
  return (
    <ul className="province-catalogue">
      {rows.map((p, i) => (
        <motion.li
          key={p.id}
          initial={{ opacity: 0, x: -20 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ delay: Math.min(i * 0.05, 0.5), type: 'spring', stiffness: 300, damping: 24 }}
        >
          <PlaceRow
            imageUrl={p.coverUrl}
            title={p.info!.name}
            sub={`${p.info!.type} · ${p.count} photo${p.count === 1 ? '' : 's'}`}
            onClick={() => onOpen(p.id)}
          />
        </motion.li>
      ))}
      {rows.length > 0 && (
        <li className="province-catalogue-hint">
          Zoom in on the globe to see every {provinceWord(iso)}.
        </li>
      )}
    </ul>
  );
}
