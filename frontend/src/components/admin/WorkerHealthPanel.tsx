import { Gauge, ServerCog } from 'lucide-react';
import type { PipelineStats } from '../../types';

interface WorkerHealthPanelProps {
  stats: PipelineStats;
}

export function WorkerHealthPanel({ stats }: WorkerHealthPanelProps) {
  const queueTotal =
    stats.decodeQueueDepth + stats.dispatchQueueDepth + stats.ioQueueDepth;
  const activeMlWork = stats.inFlightTranscriptions + stats.activeMirRequests;
  const hasPressure = queueTotal > 0 || stats.delayedExecutorWork > 0 || activeMlWork > 0;

  return (
    <div className="card health-panel">
      <div className="panel-header">
        <div className="panel-title">
          <ServerCog size={16} style={{ color: 'var(--indigo-light)' }} />
          Worker Health
        </div>
        <span className={`health-state${hasPressure ? ' busy' : ''}`}>
          {hasPressure ? 'Busy' : 'Nominal'}
        </span>
      </div>

      <div className="health-summary">
        <div>
          <span className="health-label">Queue Depth</span>
          <strong>{queueTotal}</strong>
        </div>
        <div>
          <span className="health-label">Delayed Work</span>
          <strong>{stats.delayedExecutorWork}</strong>
        </div>
        <div>
          <span className="health-label">In Flight</span>
          <strong>{activeMlWork}</strong>
        </div>
      </div>

      <div className="queue-list">
        <QueueRow label="Decode" value={stats.decodeQueueDepth} total={queueTotal} />
        <QueueRow
          label="Dispatch"
          value={stats.dispatchQueueDepth}
          total={queueTotal}
        />
        <QueueRow label="I/O" value={stats.ioQueueDepth} total={queueTotal} />
      </div>
    </div>
  );
}

interface QueueRowProps {
  label: string;
  value: number;
  total: number;
}

function QueueRow({ label, value, total }: QueueRowProps) {
  const width = total === 0 ? 0 : Math.max(8, Math.round((value / total) * 100));

  return (
    <div className="queue-row">
      <div className="queue-label">
        <span>
          <Gauge size={13} />
          {label}
        </span>
        <strong>{value}</strong>
      </div>
      <div className="queue-track">
        <div className="queue-fill" style={{ width: `${width}%` }} />
      </div>
    </div>
  );
}
