import { Zap } from 'lucide-react';
import type { VoiceNote } from '../../types';
import { remainingSeconds } from '../../lib/utils';

interface CacheInspectorProps {
  voiceNotes: VoiceNote[];
}

export function CacheInspector({ voiceNotes }: CacheInspectorProps) {
  const cached = voiceNotes.filter(
    (n) => n.status === 'COMPLETED' && n.expiresAt > Date.now()
  );

  return (
    <div className="card cache-panel">
      <div className="panel-header">
        <div className="panel-title">
          <Zap size={16} style={{ color: '#fcd34d' }} />
          Cache Inspector ({cached.length})
        </div>
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table className="cache-table">
          <thead>
            <tr>
              <th>Message ID</th>
              <th>Transcription</th>
              <th style={{ textAlign: 'right' }}>TTL</th>
            </tr>
          </thead>
          <tbody>
            {cached.length === 0 ? (
              <tr>
                <td colSpan={3} className="empty">
                  Cache is empty
                  <span>Transcribe a note to populate the cache</span>
                </td>
              </tr>
            ) : (
              cached.map((note) => (
                <tr key={note.msgId}>
                  <td className="msgid">{note.msgId}</td>
                  <td className="trans" title={note.transcription ?? ''}>
                    &ldquo;{note.transcription}&rdquo;
                  </td>
                  <td className="ttl">
                    {remainingSeconds(note.expiresAt)}s
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}