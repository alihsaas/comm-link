import { Terminal } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { SystemLog } from '../../types';
import { fmtTs } from '../../lib/utils';

interface TerminalPanelProps {
  systemLogs: SystemLog[];
  onClear: () => void;
}

export function TerminalPanel({ systemLogs, onClear }: TerminalPanelProps) {
  const logEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [systemLogs]);

  return (
    <div className="card terminal-panel">
      <div className="panel-header">
        <div className="panel-title">
          <Terminal size={16} style={{ color: 'var(--indigo-light)' }} />
          Pipeline Event Log
        </div>
        <button className="btn-clear" onClick={onClear}>
          Clear
        </button>
      </div>
      <div className="terminal-body">
        {systemLogs.length === 0 ? (
          <div className="terminal-empty">Awaiting events…</div>
        ) : (
          systemLogs.map((log) => (
            <div key={log.id} className="log-line">
              <span className="log-ts">[{fmtTs(log.timestamp)}]</span>
              <span className="log-level">INFO</span>
              <span className="log-msg">{log.message}</span>
            </div>
          ))
        )}
        <div ref={logEndRef} />
      </div>
    </div>
  );
}