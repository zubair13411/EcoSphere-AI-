import React, { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { cn } from '../../utils/ui';

export interface SectionChapter {
  id: string;
  index: string;
  label: string;
  tone: 'dark' | 'light';
}

export interface SectionNavRailProps {
  chapters: SectionChapter[];
}

/**
 * Quiet fixed right-edge chapter rail with scroll spy and smooth navigation.
 * Hidden on mobile (< xl) so narrow viewports stay unobstructed.
 */
export const SectionNavRail: React.FC<SectionNavRailProps> = ({ chapters }) => {
  const [activeId, setActiveId] = useState<string>(chapters[0]?.id ?? '');
  const reduced = useReducedMotion();

  useEffect(() => {
    let raf = 0;
    let lastId = chapters[0]?.id ?? '';
    const update = () => {
      raf = 0;
      const mid = window.innerHeight * 0.42;
      let current = chapters[0]?.id ?? '';
      for (const ch of chapters) {
        const el = document.getElementById(ch.id);
        if (!el) continue;
        if (el.getBoundingClientRect().top <= mid) {
          current = ch.id;
        }
      }
      if (current !== lastId) {
        lastId = current;
        setActiveId(current);
      }
    };
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(update);
    };

    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener('scroll', onScroll);
    };
  }, [chapters]);

  const activeChapter = chapters.find((c) => c.id === activeId) ?? chapters[0];
  const isDark = activeChapter?.tone === 'dark';

  const scrollTo = (id: string) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
  };

  return (
    <nav
      aria-label="Page sections"
      className="hidden xl:flex fixed right-4 top-1/2 -translate-y-1/2 z-[90] flex-col items-end gap-4"
    >
      {chapters.map((ch) => {
        const active = ch.id === activeId;
        return (
          <button
            key={ch.id}
            type="button"
            onClick={() => scrollTo(ch.id)}
            aria-label={`Jump to ${ch.label}`}
            aria-current={active ? 'true' : undefined}
            className="group flex items-center gap-2.5 py-0.5 cursor-pointer focus-visible:outline-offset-4"
          >
            <span
              className={cn(
                'pointer-events-none font-mono text-[10px] uppercase tracking-[0.14em] px-2 py-0.5 rounded-[2px] opacity-0 translate-x-2 transition-all duration-200 group-hover:opacity-100 group-hover:translate-x-0 group-focus-visible:opacity-100 group-focus-visible:translate-x-0',
                isDark
                  ? 'bg-[#0A0A0B]/90 text-[#F4F4F2] border border-white/15'
                  : 'bg-[#F4F4F2]/95 text-[#0E0E10] border border-black/15',
              )}
            >
              {ch.index} · {ch.label}
            </span>
            <motion.span
              animate={{ scaleX: active ? 1 : 0.41, opacity: active ? 1 : 0.35 }}
              transition={{ duration: reduced ? 0 : 0.24, ease: [0.16, 1, 0.3, 1] }}
              style={{ transformOrigin: 'right' }}
              className={cn(
                'block w-[22px] h-[1px] transition-colors will-change-transform',
                isDark ? 'bg-[#F4F4F2]' : 'bg-[#0E0E10]',
              )}
            />
          </button>
        );
      })}
    </nav>
  );
};
