import { useEffect, useRef } from 'react';
import { Link } from 'react-router';
import { motion } from 'motion/react';
import type { Photo } from '../lib/api';
import './PhotoDetail.css';

interface Props {
  photos: Photo[];
  index: number;
  onIndex: (index: number) => void;
  onClose: () => void;
  /** Where the photo lives, linked beside it (on the front page, whose photos come from everywhere). */
  home?: { to: string; label: string };
}

/**
 * One photo up close: enlarged on the left, with its caption as a title and its story (a little blog)
 * beside it. Captions and stories only ever show here, never on the page's grid.
 */
export default function PhotoDetail({ photos, index, home, onIndex, onClose }: Props) {
  const photo = photos[index];
  // Only the photo it opened on grows out of the grid; the next/previous ones just fade in.
  const openedId = useRef(photo?.id).current;

  const go = (step: number) => {
    const next = index + step;
    if (next >= 0 && next < photos.length) onIndex(next);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft') go(-1);
      if (e.key === 'ArrowRight') go(1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Keep the page behind from scrolling while this is open.
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  if (!photo) return null;
  const hasText = !!(photo.location || photo.caption || photo.story || home);

  return (
    <motion.div
      className={`photo-detail ${hasText ? '' : 'is-bare'}`}
      role="dialog"
      aria-modal="true"
      aria-label={photo.caption || 'Photo'}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.25 }}
    >
      <div className="photo-detail-bar">
        <button className="btn btn-quiet" onClick={onClose}>
          ← Back
        </button>
        <span className="eyebrow">
          {index + 1} / {photos.length}
        </span>
      </div>

      <div className="photo-detail-stage">
        <button className="photo-detail-nav" onClick={() => go(-1)} disabled={index === 0} aria-label="Previous photo">
          ‹
        </button>
        <motion.img
          key={photo.id}
          layoutId={photo.id === openedId ? `photo-${photo.id}` : undefined}
          src={photo.webUrl}
          alt={photo.caption}
          initial={photo.id === openedId ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ type: 'spring', stiffness: 260, damping: 32 }}
        />
        <button className="photo-detail-nav" onClick={() => go(1)} disabled={index === photos.length - 1} aria-label="Next photo">
          ›
        </button>
      </div>

      {hasText && (
        <aside className="photo-detail-text">
          {photo.location && <div className="eyebrow">{photo.location.name}</div>}
          {photo.caption && <h2 className="photo-detail-title">{photo.caption}</h2>}
          {photo.story && <div className="photo-detail-story">{photo.story}</div>}
          {home && (
            <Link className="photo-detail-home eyebrow" to={home.to} state={{ from: 'front' }}>
              See {home.label} →
            </Link>
          )}
        </aside>
      )}
    </motion.div>
  );
}
