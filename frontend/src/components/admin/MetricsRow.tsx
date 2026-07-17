import { Activity, AlertTriangle, HardDrive, Layers } from 'lucide-react';
import type { PipelineStats } from '../../types';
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
        icon={<Layers size={20} />}
        iconClass="amber"
        label="Active Transcriptions"
        value={stats.activeTranscriptions}
        sub={`Audio ${stats.inFlightTranscriptions} · Mir ${stats.activeMirRequests}`}
        valueClass={stats.activeTranscriptions > 0 ? 'amber' : ''}
      />
      <MetricCard
        icon={<AlertTriangle size={20} />}
        iconClass={stats.failedWork > 0 ? 'rose' : 'emerald'}
        label="Failed Work"
        value={stats.failedWork}
        sub={`Total runs: ${stats.totalTranscriptions}`}
        valueClass={stats.failedWork > 0 ? 'rose' : 'emerald'}
      />
    </div>
  );
}
