import { useWS } from '../context/WebSocketContext';
import { MetricsRow } from '../components/admin/MetricsRow';
import { LatencyPanel } from '../components/admin/LatencyPanel';
import { CacheInspector } from '../components/admin/CacheInspector';
import { TerminalPanel } from '../components/admin/TerminalPanel';

export function AdminPage() {
  const { stats, voiceNotes, systemLogs, clearLogs } = useWS();

  return (
    <div className="admin-layout fade-in">
      <MetricsRow stats={stats} />

      <div className="admin-grid">
        <LatencyPanel stats={stats} />
        <CacheInspector voiceNotes={voiceNotes} />
        <TerminalPanel systemLogs={systemLogs} onClear={clearLogs} />
      </div>
    </div>
  );
}