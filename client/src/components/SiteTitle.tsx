import { useRef, useState } from 'react';
import { motion } from 'motion/react';
import { MAX_TITLE, saveSiteTitle, useSiteTitle } from '../lib/siteTitle';

/** The front page's title. Click it to rename the site: Enter or clicking away saves, Esc cancels. */
export default function SiteTitle() {
  const title = useSiteTitle();
  const [draft, setDraft] = useState<string | null>(null);
  const cancelled = useRef(false);

  const finish = async () => {
    const next = draft?.trim();
    setDraft(null);
    if (cancelled.current || !next || next === title) return;
    try {
      await saveSiteTitle(next);
    } catch (e) {
      alert(`Couldn't save the title: ${(e as Error).message}`);
    }
  };

  if (draft !== null) {
    return (
      <input
        className="title front-title front-title-input"
        aria-label="Site title"
        value={draft}
        maxLength={MAX_TITLE}
        onChange={(e) => setDraft(e.target.value)}
        onFocus={(e) => e.target.select()}
        onBlur={finish}
        onKeyDown={(e) => {
          if (e.key === 'Escape') cancelled.current = true;
          if (e.key === 'Escape' || e.key === 'Enter') e.currentTarget.blur();
        }}
        autoFocus
      />
    );
  }
  return (
    <motion.h1
      className="title front-title"
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.9, ease: 'easeOut' }}
    >
      <button
        onClick={() => {
          cancelled.current = false;
          setDraft(title);
        }}
        title="Click to rename"
      >
        {title}
      </button>
    </motion.h1>
  );
}
