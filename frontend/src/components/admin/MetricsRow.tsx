import { Activity, HardDrive, Database, Layers } from 'lucide-react';
import type { PipelineStats } from '../../types';
import { hitRate } from '../../lib/utils';
import { MetricCard } from './MetricCard';

interface MetricsRowProps {
  stats: PipelineStats;
}

export function MetricsRow({ stats }: MetricsRowProps) {
  return (
    <div className="metrics-row">
      <MetricCard
        icon={<Activity size={20} />}
        iconClass="indigo"
        label="Active Connections"
        value={stats.activeConnections}
      />
      <MetricCard
        icon={<HardDrive size={20} />}
        iconClass="slate"
        label="Notes Recorded"
        value={stats.totalVoiceNotes}
      />
      <MetricCard
        icon={<Database size={20} />}
        iconClass="emerald"
        label="Cache Hit Rate"
        value={`${hitRate(stats.cacheHits, stats.cacheMisses)}%`}
        sub={`Hits ${stats.cacheHits} · Misses ${stats.cacheMisses}`}
        valueClass="emerald"
      />
      <MetricCard
        icon={<Layers size={20} />}
        iconClass="amber"
        label="Active Transcriptions"
        value={stats.activeTranscriptions}
        sub={`Total runs: ${stats.totalTranscriptions}`}
        valueClass={stats.activeTranscriptions > 0 ? 'amber' : ''}
      />
    </div>
  );
}