import { motion } from 'motion/react';
import type { CSSProperties } from 'react';
import type { Photo } from '../lib/api';
import './PhotoGrid.css';

interface ViewProps {
  photos: Photo[];
  onOpen: (index: number) => void;
}

/**
 * Photos at their own shape, never cropped, in justified rows that keep the saved order left to right.
 * Each cell grows in proportion to its aspect ratio (`--r`), so every photo in a row gets the same height;
 * the grid's ::after soaks up the last row so it isn't stretched.
 */
export function PhotoGrid({ photos, onOpen }: ViewProps) {
  return (
    <div className="photo-rows">
      {photos.map((p, i) => {
        const r = p.width && p.height ? p.width / p.height : 1;
        return (
          <motion.button
            key={p.id}
            className="photo-cell"
            style={{ '--r': r } as CSSProperties}
            onClick={() => onOpen(i)}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: Math.min(i * 0.03, 0.5), duration: 0.5 }}
          >
            <motion.img
              layoutId={`photo-${p.id}`}
              src={p.thumbUrl}
              srcSet={`${p.thumbUrl} 640w, ${p.webUrl} 2048w`}
              sizes={`${Math.round(r * 320)}px`}
              width={p.width}
              height={p.height}
              alt={p.caption}
              loading="lazy"
            />
          </motion.button>
        );
      })}
    </div>
  );
}
