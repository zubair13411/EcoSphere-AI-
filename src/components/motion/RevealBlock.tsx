import React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { cn } from '../../utils/ui';

export interface RevealBlockProps {
  children: React.ReactNode;
  delay?: number;
  y?: number;
  className?: string;
}

export const RevealBlock: React.FC<RevealBlockProps> = ({
  children,
  delay = 0,
  y = 22,
  className,
}) => {
  const reduced = useReducedMotion();

  if (reduced) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      initial={{ opacity: 0, y }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.08 }}
      transition={{ duration: 0.45, delay, ease: [0.22, 1, 0.36, 1] }}
      className={cn('will-change-transform', className)}
    >
      {children}
    </motion.div>
  );
};
