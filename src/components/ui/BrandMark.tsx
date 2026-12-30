import React from 'react';
import { cn } from '../../utils/ui';

export interface BrandMarkProps {
  size?: number;
  className?: string;
}

/**
 * EcoSphere AI Brand Mark (§3.2):
 * A circle with three offset contour lines. Single colour (currentColor).
 */
export const BrandMark: React.FC<BrandMarkProps> = ({ size = 24, className }) => {
  const clampedSize = Math.max(20, size);
  return (
    <svg
      width={clampedSize}
      height={clampedSize}
      viewBox="0 0 28 28"
      fill="none"
      aria-hidden="true"
      className={cn('shrink-0', className)}
    >
      <circle cx="14" cy="14" r="12" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M5.5 11.2C8.8 9.2 12.6 9.5 15.8 11.2C18.6 12.7 21.1 12.4 23.6 10.6"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
      <path
        d="M3.2 15.4C7.2 13.1 11.7 13.7 15.4 15.7C18.8 17.5 21.8 16.9 24.9 14.9"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
      <path
        d="M5.8 19.6C9.3 17.8 12.9 18.2 16.1 19.9C18.4 21.1 20.6 20.9 22.8 19.5"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
};

export interface WordmarkProps {
  size?: 'sm' | 'md' | 'lg';
  showMark?: boolean;
  className?: string;
}

const wordmarkSizing = {
  sm: { mark: 20, title: 'text-[20px]', ai: 'text-[11px]' },
  md: { mark: 24, title: 'text-[24px]', ai: 'text-[12px]' },
  lg: { mark: 30, title: 'text-[30px]', ai: 'text-[14px]' },
};

/**
 * EcoSphere AI Wordmark (§3.2):
 * "EcoSphere" in Cormorant Garamond SemiBold, "AI" in Inter Medium small caps with 0.08em tracking.
 * Minimum height 20px.
 */
export const Wordmark: React.FC<WordmarkProps> = ({
  size = 'md',
  showMark = true,
  className,
}) => {
  const dims = wordmarkSizing[size];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-2.5 min-h-[20px] whitespace-nowrap shrink-0 select-none text-[var(--color-text-primary)]',
        className,
      )}
    >
      {showMark && <BrandMark size={dims.mark} />}
      <span className="inline-flex items-baseline gap-1.5 leading-none">
        <span
          className={cn(dims.title, 'font-semibold tracking-[-0.01em]')}
          style={{ fontFamily: 'var(--font-display)' }}
        >
          EcoSphere
        </span>
        <span
          className={cn(dims.ai, 'font-medium uppercase tracking-[0.08em]')}
          style={{ fontFamily: 'var(--font-sans)', fontVariantCaps: 'small-caps' }}
        >
          AI
        </span>
      </span>
    </span>
  );
};
