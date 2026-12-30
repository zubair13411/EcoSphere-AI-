import React from 'react';
import type { AvatarPreset } from '../../app/auth/authLogic';
import { cn } from '../../utils/ui';

export interface AvatarGlyphProps {
  displayName: string;
  preset: AvatarPreset;
  dataUrl?: string | null;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<AvatarGlyphProps['size']>, string> = {
  sm: 'w-6 h-6 text-[11px]',
  md: 'w-10 h-10 text-[13px]',
  lg: 'w-16 h-16 text-[18px]',
};

const PRESET_CLASSES: Record<AvatarPreset, string> = {
  initials: 'bg-[var(--color-action-primary)] text-[var(--color-action-primary-text)]',
  contour: 'bg-[var(--color-bg-info)] text-[var(--color-info)] border border-[var(--color-info)]/40',
  eucalyptus: 'bg-[var(--color-bg-success)] text-[var(--color-success)] border border-[var(--color-success)]/40',
  ochre: 'bg-[var(--color-bg-warning)] text-[var(--color-warning)] border border-[var(--color-warning)]/40',
};

export function getInitials(displayName: string): string {
  const parts = displayName
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'ES';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export const AvatarGlyph: React.FC<AvatarGlyphProps> = ({
  displayName,
  preset,
  dataUrl,
  size = 'md',
  className,
}) => {
  if (dataUrl) {
    return (
      <img
        src={dataUrl}
        alt={`${displayName} avatar`}
        loading="lazy"
        decoding="async"
        className={cn(
          'rounded-[var(--radius-full)] object-cover border border-[var(--color-border-strong)] shrink-0',
          SIZE_CLASSES[size],
          className,
        )}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className={cn(
        'relative inline-flex items-center justify-center rounded-[var(--radius-full)] font-semibold shrink-0 overflow-hidden select-none',
        SIZE_CLASSES[size],
        PRESET_CLASSES[preset],
        className,
      )}
    >
      {preset === 'contour' && (
        <svg
          viewBox="0 0 32 32"
          className="absolute inset-0 w-full h-full opacity-25"
          fill="none"
          aria-hidden="true"
        >
          <circle cx="16" cy="16" r="12" stroke="currentColor" strokeWidth="1.2" />
          <circle cx="16" cy="16" r="7" stroke="currentColor" strokeWidth="1.2" />
        </svg>
      )}
      {preset === 'eucalyptus' && (
        <svg
          viewBox="0 0 32 32"
          className="absolute inset-0 w-full h-full opacity-25"
          fill="none"
          aria-hidden="true"
        >
          <path d="M8 24C10 14 16 9 24 8C23 16 18 22 8 24Z" stroke="currentColor" strokeWidth="1.4" />
        </svg>
      )}
      {preset === 'ochre' && (
        <svg
          viewBox="0 0 32 32"
          className="absolute inset-0 w-full h-full opacity-25"
          fill="none"
          aria-hidden="true"
        >
          <path d="M4 20H28M7 14H25M10 8H22" stroke="currentColor" strokeWidth="1.4" />
        </svg>
      )}
      <span className="relative z-10">{getInitials(displayName)}</span>
    </span>
  );
};
