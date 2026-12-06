import React from 'react';
import { motion } from 'motion/react';

export const EASE_ANANDA = [0.22, 1, 0.36, 1] as const;

interface RevealBlockProps {
  children: React.ReactNode;
  className?: string;
  delay?: number;
  y?: number;
}

/**
 * Scroll-reveal entrance for headings, sections, forms, and content panels.
 * Uses GPU-composited transform + opacity and generous trigger threshold so mobile screens always reveal cleanly.
 */
export const RevealBlock: React.FC<RevealBlockProps> = ({
  children,
  className,
  delay = 0,
  y = 18,
}) => (
  <motion.div
    initial={{ opacity: 0, y }}
    whileInView={{ opacity: 1, y: 0 }}
    viewport={{ once: true, amount: 0.08 }}
    transition={{ duration: 0.45, delay, ease: EASE_ANANDA }}
    className={className}
  >
    {children}
  </motion.div>
);

interface RevealCardProps {
  children: React.ReactNode;
  className?: string;
  index?: number;
  hoverLift?: boolean;
}

/**
 * Staggered card entrance with optional refined hover elevation.
 */
export const RevealCard: React.FC<RevealCardProps> = ({
  children,
  className,
  index = 0,
  hoverLift = true,
}) => (
  <motion.div
    initial={{ opacity: 0, y: 16 }}
    whileInView={{ opacity: 1, y: 0 }}
    viewport={{ once: true, amount: 0.08 }}
    transition={{ duration: 0.42, delay: Math.min(index * 0.06, 0.24), ease: EASE_ANANDA }}
    whileHover={hoverLift ? { y: -3, transition: { duration: 0.22, ease: EASE_ANANDA } } : undefined}
    className={className}
  >
    {children}
  </motion.div>
);

interface PageHeaderMotionProps {
  children: React.ReactNode;
  className?: string;
}

/**
 * Immediate mount entrance for above-the-fold page banners & headers.
 */
export const PageHeaderMotion: React.FC<PageHeaderMotionProps> = ({ children, className }) => (
  <motion.div
    initial={{ opacity: 0, y: 14 }}
    animate={{ opacity: 1, y: 0 }}
    transition={{ duration: 0.42, ease: EASE_ANANDA }}
    className={className}
  >
    {children}
  </motion.div>
);
