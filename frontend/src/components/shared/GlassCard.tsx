import type { ReactNode, HTMLAttributes } from 'react';

interface GlassCardProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
}

/**
 * Reusable glass-morphism card with backdrop blur, subtle border, and hover glow.
 */
export function GlassCard({ children, className = '', ...props }: GlassCardProps) {
  return (
    <div
      className={`card${className ? ` ${className}` : ''}`}
      {...props}
    >
      {children}
    </div>
  );
}