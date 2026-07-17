import { useWS } from '../context/WebSocketContext';
import { MetricsRow } from '../components/admin/MetricsRow';
import { LatencyPanel } from '../components/admin/LatencyPanel';
import { WorkerHealthPanel } from '../components/admin/WorkerHealthPanel';
import { TerminalPanel } from '../components/admin/TerminalPanel';

export function AdminPage() {
  const { stats, systemLogs, clearLogs } = useWS();

  return (
    <div className="admin-layout fade-in">
      <MetricsRow stats={stats} />

      <div className="admin-grid">
        <LatencyPanel stats={stats} />
        <WorkerHealthPanel stats={stats} />
        <TerminalPanel systemLogs={systemLogs} onClear={clearLogs} />
      </div>
    </div>
  );
}
