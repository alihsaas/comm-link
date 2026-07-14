import type { ReactNode } from 'react';

interface MetricCardProps {
  icon: ReactNode;
  iconClass: string;
  label: string;
  value: string | number;
  sub?: string;
  valueClass?: string;
}

export function MetricCard({
  icon,
  iconClass,
  label,
  value,
  sub,
  valueClass,
}: MetricCardProps) {
  return (
    <div className="card metric-card">
      <div className={`metric-icon ${iconClass}`}>{icon}</div>
      <div className="metric-body">
        <span className="metric-label">{label}</span>
        <span className={`metric-value${valueClass ? ` ${valueClass}` : ''}`}>
          {value}
        </span>
        {sub && <span className="metric-sub">{sub}</span>}
      </div>
    </div>
  );
}