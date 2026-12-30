import { useState, type RefObject } from 'react';
import { Link } from 'react-router';
import { AnimatePresence, motion } from 'motion/react';
import { api, type Photo, type UnlockedCountry } from '../lib/api';
import { getCountry, searchCodes } from '../lib/countries';
import { getProvince } from '../lib/provinces';
import Flag from './Flag';
import PhotoDetail from './PhotoDetail';
import { EditablePhotoGrid, PhotoGrid } from './PhotoGrid';
import SideDock from './SideDock';
import './FrontPage.css';

interface Props {
  /** The scrolling part, measured to know where the way down to the globe starts. */
  sectionRef: RefObject<HTMLElement | null>;
  unlocked: UnlockedCountry[];
  photos: Photo[];
  /** False until the countries and gallery have loaded. */
  loaded: boolean;
  /** Whether the front page is on screen (its menu and button hide on the way to the globe). */
  active: boolean;
  onPhotos: (photos: Photo[]) => void;
  /** Photos were deleted, so the counts may have changed. */
  onDeleted: () => void;
  onAdd: () => void;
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
export default function FrontPage({ sectionRef, unlocked, photos, loaded, active, onPhotos, onDeleted, onAdd, onGlobe }: Props) {
  const [openIndex, setOpenIndex] = useState(-1);
  /** The gallery while it's being rearranged; saved all at once. */
  const [draft, setDraft] = useState<Photo[] | null>(null);
  const [saving, setSaving] = useState(false);
  const photoTotal = unlocked.reduce((n, u) => n + u.count, 0);
  const open = photos[openIndex];

  const dropFromGallery = (id: string) => {
    const left = photos.filter((p) => p.id !== id);
    onPhotos(left);
    setOpenIndex((i) => Math.min(i, left.length - 1));
  };

  const deletePhoto = async (photo: Photo) => {
    if (!confirm('Delete this photo for good? This removes the file too.')) return;
    try {
      await api.deletePhoto(photo.id);
      dropFromGallery(photo.id);
      onDeleted();
    } catch (e) {
      alert(`Couldn't delete: ${(e as Error).message}`);
    }
  };

  const save = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      for (const p of photos) if (!draft.some((d) => d.id === p.id)) await api.setInGallery(p.id, false);
      const { photos: saved } = await api.setGalleryOrder(draft.map((p) => p.id));
      onPhotos(saved);
      setDraft(null);
    } catch (e) {
      alert(`Couldn't save: ${(e as Error).message}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <section ref={sectionRef} className="front">
        <div className={`front-hero ${photos.length ? '' : 'is-alone'}`}>
          <motion.h1
            className="title front-title"
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.9, ease: 'easeOut' }}
          >
            Project Leather
          </motion.h1>

          {loaded && (
            <motion.div className="front-dashboard" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.8, delay: 0.2 }}>
              <dl className="front-stats">
                <div>
                  <dd>{unlocked.length}</dd>
                  <dt className="eyebrow">{unlocked.length === 1 ? 'Country' : 'Countries'} visited</dt>
                </div>
                <div>
                  <dd>{photoTotal}</dd>
                  <dt className="eyebrow">{photoTotal === 1 ? 'Photo' : 'Photos'} uploaded</dt>
                </div>
              </dl>
              {unlocked.length > 0 ? (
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
              ) : (
                <button className="btn btn-pink btn-big" onClick={onAdd}>
                  Unlock your first country
                </button>
              )}
              {photoTotal > 0 && photos.length === 0 && (
                <p className="front-hint">Your favourite photos can go here. Open any photo and choose “Add to front page” in its menu.</p>
              )}
            </motion.div>
          )}
        </div>

        {draft ? (
          <div className="front-gallery">
            <p className="front-edit-hint">Drag photos to rearrange them. × takes one off the front page; it stays on its country’s page.</p>
            <EditablePhotoGrid
              photos={draft}
              onReorder={setDraft}
              onDelete={(photo) => setDraft(draft.filter((p) => p.id !== photo.id))}
              deleteLabel="Take off front page"
            />
          </div>
        ) : (
          photos.length > 0 && (
            <div className="front-gallery">
              <PhotoGrid photos={photos} onOpen={setOpenIndex} />
            </div>
          )
        )}
      </section>

      {active && (
        <SideDock pinned={!!draft} label="Front page menu">
          {draft ? (
            <>
              <button className="btn btn-pink" onClick={save} disabled={saving}>
                {saving ? 'Saving…' : 'Save'}
              </button>
              <button className="btn" onClick={() => setDraft(null)} disabled={saving}>
                Cancel
              </button>
            </>
          ) : (
            <>
              <button className="btn btn-pink" onClick={onAdd}>
                Add photos
              </button>
              {photos.length > 0 && (
                <button className="btn" onClick={() => setDraft(photos)}>
                  Edit gallery
                </button>
              )}
              <Link to="/settings" className="btn">
                Settings
              </Link>
            </>
          )}
        </SideDock>
      )}

      <AnimatePresence>
        {active && !draft && (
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
            alpha2={searchCodes(getCountry(open.iso)!)}
            home={homeOf(open)}
            onIndex={setOpenIndex}
            onClose={() => setOpenIndex(-1)}
            onChange={(next) => (next.inGallery ? onPhotos(photos.map((p) => (p.id === next.id ? next : p))) : dropFromGallery(next.id))}
            onDelete={deletePhoto}
          />
        )}
      </AnimatePresence>
    </>
  );
}
