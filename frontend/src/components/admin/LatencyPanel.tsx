import { Bot, Cpu } from 'lucide-react';
import type { PipelineStats } from '../../types';
import { pct } from '../../lib/utils';

interface LatencyPanelProps {
  stats: PipelineStats;
}

export function LatencyPanel({ stats }: LatencyPanelProps) {
  const audioOverhead = Math.max(
    0,
    stats.lastWorkerLatencyMs - stats.lastInferenceLatencyMs
  );
  const mirOverhead = Math.max(
    0,
    stats.lastMirRoundTripLatencyMs - stats.lastLlmLatencyMs
  );
  const hasAudioTelemetry = stats.lastWorkerLatencyMs > 0;
  const hasMirTelemetry = stats.lastMirRoundTripLatencyMs > 0 || stats.activeMirRequests > 0;

  return (
    <div className="card latency-panel">
      <div className="panel-header">
        <div className="panel-title">
          <Cpu size={16} style={{ color: 'var(--emerald)' }} />
          ML Pipeline Latency
        </div>
      </div>
      {!hasAudioTelemetry && !hasMirTelemetry ? (
        <div className="latency-empty">
          No telemetry yet. Transcribe a note or mention Mir to stream latency.
        </div>
      ) : (
        <div className="latency-bars">
          {hasAudioTelemetry && (
            <div className="latency-group">
              <div className="latency-group-title">
                <Cpu size={14} />
                Whisper audio
              </div>
              <LatencyRow
                label="Inference"
                value={stats.lastInferenceLatencyMs}
                total={stats.lastWorkerLatencyMs}
                color="emerald"
              />
              <LatencyRow
                label="FFmpeg / DB / HTTP"
                value={audioOverhead}
                total={stats.lastWorkerLatencyMs}
                color="indigo"
              />
              <LatencyTotal value={stats.lastWorkerLatencyMs} />
            </div>
          )}

          {hasMirTelemetry && (
            <div className="latency-group">
              <div className="latency-group-title">
                <Bot size={14} />
                Mir LLM
                {stats.activeMirRequests > 0 && (
                  <span className="latency-live">{stats.activeMirRequests} active</span>
                )}
              </div>
              {stats.lastMirRoundTripLatencyMs > 0 ? (
                <>
                  <LatencyRow
                    label="LLM generation"
                    value={stats.lastLlmLatencyMs}
                    total={stats.lastMirRoundTripLatencyMs}
                    color="emerald"
                  />
                  <LatencyRow
                    label="Java / HTTP / DB"
                    value={mirOverhead}
                    total={stats.lastMirRoundTripLatencyMs}
                    color="indigo"
                  />
                  <LatencyTotal value={stats.lastMirRoundTripLatencyMs} />
                </>
              ) : (
                <div className="latency-empty compact">Waiting for Mir response...</div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

interface LatencyRowProps {
  label: string;
  value: number;
  total: number;
  color: 'emerald' | 'indigo';
}

function LatencyRow({ label, value, total, color }: LatencyRowProps) {
  return (
    <div className="latency-bar-row">
      <div className="latency-bar-label">
        <span>{label}</span>
        <strong style={{ color: color === 'emerald' ? 'var(--emerald)' : 'var(--indigo-light)' }}>
          {value.toFixed(0)} ms
        </strong>
      </div>
      <div className="latency-bar-track">
        <div
          className={`latency-bar-fill ${color}`}
          style={{ width: `${pct(value, total)}%` }}
        />
      </div>
    </div>
  );
}

function LatencyTotal({ value }: { value: number }) {
  return (
    <div className="latency-bar-row">
      <div className="latency-bar-label">
        <span>Total round trip</span>
        <strong style={{ color: 'var(--text-primary)' }}>
          {value.toFixed(0)} ms
        </strong>
      </div>
      <div className="latency-bar-track">
        <div className="latency-bar-fill full" style={{ width: '100%' }} />
      </div>
    </div>
  );
}