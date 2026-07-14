import { Cpu } from 'lucide-react';
import type { PipelineStats } from '../../types';
import { pct } from '../../lib/utils';

interface LatencyPanelProps {
  stats: PipelineStats;
}

export function LatencyPanel({ stats }: LatencyPanelProps) {
  const overhead = Math.max(
    0,
    stats.lastWorkerLatencyMs - stats.lastInferenceLatencyMs
  );

  return (
    <div className="card latency-panel">
      <div className="panel-header">
        <div className="panel-title">
          <Cpu size={16} style={{ color: 'var(--emerald)' }} />
          ML Pipeline Latency
        </div>
      </div>
      {stats.lastWorkerLatencyMs === 0 ? (
        <div className="latency-empty">
          No telemetry yet. Transcribe a note to stream latency.
        </div>
      ) : (
        <div className="latency-bars">
          <div className="latency-bar-row">
            <div className="latency-bar-label">
              <span>Whisper Inference</span>
              <strong style={{ color: 'var(--emerald)' }}>
                {stats.lastInferenceLatencyMs.toFixed(0)} ms
              </strong>
            </div>
            <div className="latency-bar-track">
              <div
                className="latency-bar-fill emerald"
                style={{
                  width: `${pct(stats.lastInferenceLatencyMs, stats.lastWorkerLatencyMs)}%`,
                }}
              />
            </div>
          </div>
          <div className="latency-bar-row">
            <div className="latency-bar-label">
              <span>Overhead (FFmpeg / DB / HTTP)</span>
              <strong style={{ color: 'var(--indigo-light)' }}>
                {overhead.toFixed(0)} ms
              </strong>
            </div>
            <div className="latency-bar-track">
              <div
                className="latency-bar-fill indigo"
                style={{
                  width: `${pct(overhead, stats.lastWorkerLatencyMs)}%`,
                }}
              />
            </div>
          </div>
          <div className="latency-bar-row">
            <div className="latency-bar-label">
              <span>Total End-to-End</span>
              <strong style={{ color: 'var(--text-primary)' }}>
                {stats.lastWorkerLatencyMs.toFixed(0)} ms
              </strong>
            </div>
            <div className="latency-bar-track">
              <div className="latency-bar-fill full" style={{ width: '100%' }} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}