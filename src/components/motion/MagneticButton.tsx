import React, { useRef, useState } from 'react';
import { motion, useMotionValue, useSpring, useReducedMotion } from 'motion/react';
import { Link } from 'react-router-dom';
import { cn } from '../../utils/ui';

export interface MagneticButtonProps {
  children: React.ReactNode;
  to?: string;
  onClick?: () => void;
  variant?: 'solidLight' | 'solidDark' | 'outlineLight' | 'outlineDark';
  size?: 'md' | 'lg';
  strength?: number;
  className?: string;
  trailingIcon?: React.ReactNode;
  ariaLabel?: string;
  type?: 'button' | 'submit';
}

const variantStyles: Record<NonNullable<MagneticButtonProps['variant']>, string> = {
  solidLight:
    'bg-[#F4F4F2] text-[#0A0A0B] border border-[#F4F4F2] hover:bg-white',
  solidDark:
    'bg-[#0E0E10] text-[#F4F4F2] border border-[#0E0E10] hover:bg-[#1E1F22]',
  outlineLight:
    'bg-transparent text-[#F4F4F2] border border-white/30 hover:border-white/75 hover:bg-white/5',
  outlineDark:
    'bg-transparent text-[#0E0E10] border border-[#0E0E10]/30 hover:border-[#0E0E10] hover:bg-black/[0.03]',
};

const sizeStyles: Record<NonNullable<MagneticButtonProps['size']>, string> = {
  md: 'h-11 px-5 text-[13px] gap-2.5',
  lg: 'h-[52px] px-7 text-[14px] gap-3',
};

/**
 * Tactile cursor-responsive button with spring magnetic displacement and metallic sheen sweep.
 */
export const MagneticButton: React.FC<MagneticButtonProps> = ({
  children,
  to,
  onClick,
  variant = 'solidLight',
  size = 'lg',
  strength = 0.28,
  className,
  trailingIcon,
  ariaLabel,
  type = 'button',
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const rectRef = useRef<DOMRect | null>(null);
  const reduced = useReducedMotion();
  const [hovered, setHovered] = useState(false);

  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);
  const innerRawX = useMotionValue(0);
  const innerRawY = useMotionValue(0);
  const x = useSpring(rawX, { stiffness: 360, damping: 26, mass: 0.35 });
  const y = useSpring(rawY, { stiffness: 360, damping: 26, mass: 0.35 });

  const innerX = useSpring(innerRawX, { stiffness: 320, damping: 24, mass: 0.35 });
  const innerY = useSpring(innerRawY, { stiffness: 320, damping: 24, mass: 0.35 });

  const handleEnter = () => {
    setHovered(true);
    if (ref.current) {
      rectRef.current = ref.current.getBoundingClientRect();
    }
  };

  const handleMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (reduced) return;
    const rect = rectRef.current ?? ref.current?.getBoundingClientRect();
    if (!rect) return;
    const dx = e.clientX - (rect.left + rect.width / 2);
    const dy = e.clientY - (rect.top + rect.height / 2);
    rawX.set(dx * strength);
    rawY.set(dy * strength);
    innerRawX.set(dx * strength * 0.45);
    innerRawY.set(dy * strength * 0.45);
  };

  const handleLeave = () => {
    setHovered(false);
    rectRef.current = null;
    rawX.set(0);
    rawY.set(0);
    innerRawX.set(0);
    innerRawY.set(0);
  };

  const content = (
    <>
      <span
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute inset-0 overflow-hidden rounded-[var(--radius-s)]',
        )}
      >
        <motion.span
          initial={false}
          animate={{
            x: hovered && !reduced ? '125%' : '-125%',
            opacity: hovered && !reduced ? 0.28 : 0,
          }}
          transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
          className={cn(
            'block h-full w-1/2 -skew-x-12 bg-gradient-to-r from-transparent to-transparent',
            variant === 'solidLight' || variant === 'outlineDark'
              ? 'via-black/20'
              : 'via-white/50',
          )}
        />
      </span>
      <motion.span
        style={reduced ? undefined : { x: innerX, y: innerY }}
        className="relative z-10 inline-flex items-center gap-2.5 whitespace-nowrap"
      >
        <span>{children}</span>
        {trailingIcon && (
          <motion.span
            aria-hidden="true"
            animate={{ x: hovered && !reduced ? 4 : 0 }}
            transition={{ duration: 0.2, ease: [0.2, 0, 0, 1] }}
            className="inline-flex shrink-0"
          >
            {trailingIcon}
          </motion.span>
        )}
      </motion.span>
    </>
  );

  const sharedClasses = cn(
    'group relative inline-flex items-center justify-center font-medium tracking-[-0.01em] rounded-[var(--radius-s)] select-none overflow-hidden',
    'transition-colors duration-200 ease-out focus-visible:outline-2 focus-visible:outline-offset-3',
    variantStyles[variant],
    sizeStyles[size],
    className,
  );

  return (
    <motion.div
      ref={ref}
      style={reduced ? undefined : { x, y }}
      onPointerEnter={handleEnter}
      onPointerMove={handleMove}
      onPointerLeave={handleLeave}
      whileTap={reduced ? undefined : { scale: 0.97 }}
      className="inline-flex will-change-transform"
    >
      {to ? (
        <Link to={to} aria-label={ariaLabel} className={sharedClasses}>
          {content}
        </Link>
      ) : (
        <button type={type} onClick={onClick} aria-label={ariaLabel} className={sharedClasses}>
          {content}
        </button>
      )}
    </motion.div>
  );
};
