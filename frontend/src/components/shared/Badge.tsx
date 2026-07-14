import { type ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';

export type BadgeVariant =
  | 'pending'
  | 'ready'
  | 'expired'
  | 'error'
  | 'count';

interface BadgeProps {
  variant: BadgeVariant;
  children?: ReactNode;
  icon?: ReactNode;
  spin?: boolean;
  value?: string | number;
}

const variantClasses: Record<BadgeVariant, string> = {
  pending: 'badge pending',
  ready: 'badge ready',
  expired: 'badge expired',
  error: 'badge error',
  count: 'badge-count',
};

export function Badge({ variant, children, icon, spin, value }: BadgeProps) {
  if (variant === 'count') {
    return <span className="badge-count">{value ?? children}</span>;
  }

  return (
    <span className={variantClasses[variant]}>
      {icon}
      {spin && <RefreshCw size={10} className="spin" />}
      {children}
    </span>
  );
}