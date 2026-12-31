import { useState, type RefObject } from 'react';
import { Link } from 'react-router';
import { AnimatePresence, motion } from 'motion/react';
import type { Photo, UnlockedCountry } from '../lib/api';
import { getCountry } from '../lib/countries';
import { getProvince } from '../lib/provinces';
import Flag from './Flag';
import PhotoDetail from './PhotoDetail';
import { PhotoGrid } from './PhotoGrid';
import { SITE_TITLE } from '../lib/siteTitle';
import './FrontPage.css';

interface Props {
  /** The scrolling part, measured to know where the way down to the globe starts. */
  sectionRef: RefObject<HTMLElement | null>;
  unlocked: UnlockedCountry[];
  photos: Photo[];
  /** False until the countries and gallery have loaded. */
  loaded: boolean;
  /** Whether the front page is on screen (its button hides on the way to the globe). */
  active: boolean;
  onGlobe: () => void;
}

/** Where a gallery photo lives: its province's page, or its country's. */
function homeOf(photo: Photo) {
  const province = getProvince(photo.province);
  const country = getCountry(photo.iso);
  return {
    to: province ? `/country/${photo.iso}/${province.id}` : `/country/${photo.iso}`,
    label: (province ?? country)?.name ?? 'its page',
  };
}

/** The first thing you see: title, travel totals with every visited country's flag, and hand-picked photos. */
export default function FrontPage({ sectionRef, unlocked, photos, loaded, active, onGlobe }: Props) {
  const [openIndex, setOpenIndex] = useState(-1);
  const photoTotal = unlocked.reduce((n, u) => n + u.count, 0);
  const open = photos[openIndex];

  return (
    <>
      <section ref={sectionRef} className="front">
        <div className={`front-hero ${photos.length ? '' : 'is-alone'}`}>
          <div className="front-tuck">
            <motion.h1
              className="title front-title"
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.9, ease: 'easeOut' }}
            >
              {SITE_TITLE}
            </motion.h1>
          </div>

          <div className="front-tuck is-dashboard">
            {loaded && (
              <motion.div className="front-dashboard" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.8, delay: 0.2 }}>
                <dl className="front-stats">
                  <div>
                    <dd>{unlocked.length}</dd>
                    <dt className="eyebrow">{unlocked.length === 1 ? 'Country' : 'Countries'} visited</dt>
                  </div>
                  <div>
                    <dd>{photoTotal}</dd>
                    <dt className="eyebrow">{photoTotal === 1 ? 'Photo' : 'Photos'}</dt>
                  </div>
                </dl>
                {unlocked.length > 0 && (
                  <ul className="front-flags">
                    {unlocked.map((u) => {
                      const country = getCountry(u.iso);
                      return (
                        country && (
                          <li key={u.iso}>
                            <Link to={`/country/${u.iso}`} state={{ from: 'front' }} title={country.name}>
                              <Flag country={country} />
                            </Link>
                          </li>
                        )
                      );
                    })}
                  </ul>
                )}
              </motion.div>
            )}
          </div>
        </div>

        {photos.length > 0 && (
          <div className="front-gallery">
            <PhotoGrid photos={photos} onOpen={setOpenIndex} />
          </div>
        )}
      </section>

      <AnimatePresence>
        {active && (
          <motion.button
            className="front-globe"
            initial={{ y: 80 }}
            animate={{ y: 0 }}
            exit={{ y: 80 }}
            transition={{ type: 'spring', stiffness: 400, damping: 34 }}
            onClick={onGlobe}
          >
            To the globe <span aria-hidden="true">↓</span>
          </motion.button>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {open && (
          <PhotoDetail
            photos={photos}
            index={openIndex}
            home={homeOf(open)}
            onIndex={setOpenIndex}
            onClose={() => setOpenIndex(-1)}
          />
        )}
      </AnimatePresence>
    </>
  );
}
