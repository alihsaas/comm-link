import { Play, Pause, RefreshCw, CheckCircle, Clock, AlertTriangle } from 'lucide-react';
import type { VoiceNote } from '../../types';
import { fmtTs, remainingSeconds } from '../../lib/utils';
import { Badge } from '../shared/Badge';
import { Waveform } from './Waveform';
import { TranscriptionBubble } from './TranscriptionBubble';
import { NoteFooter } from './NoteFooter';
import { useTick } from '../../hooks/useTick';

interface NoteItemProps {
  note: VoiceNote;
  playingNoteId: string | null;
  playbackProgress: number;
  onPlayPause: (note: VoiceNote) => void;
  onSeek: (note: VoiceNote, fraction: number) => void;
  onTranscribe: (msgId: string) => void;
}

export function NoteItem({
  note,
  playingNoteId,
  playbackProgress,
  onPlayPause,
  onSeek,
  onTranscribe,
}: NoteItemProps) {
  // Force re-render every second for countdown updates
  useTick();

  const displayStatus = getDisplayStatus(note);
  const remaining = remainingSeconds(note.expiresAt);
  const isExpired =
    note.status === 'EXPIRED' ||
    (note.status === 'COMPLETED' && remaining <= 0);
  const finalStatus = isExpired && note.status !== 'ERROR' ? 'EXPIRED' : note.status;

  const variantClass =
    finalStatus === 'PENDING'
      ? 'pending'
      : finalStatus === 'COMPLETED'
        ? 'ready'
        : finalStatus === 'EXPIRED'
          ? 'expired'
          : '';

  return (
    <div className={`note-item${variantClass ? ` ${variantClass}` : ''}`}>
      <div className="note-top">
        <div className="note-left">
          <button
            className={`btn-play${playingNoteId === note.msgId ? ' playing' : ''}`}
            onClick={() => onPlayPause(note)}
            title="Play / Pause"
          >
            {playingNoteId === note.msgId ? (
              <Pause size={15} />
            ) : (
              <Play size={15} style={{ marginLeft: 1 }} />
            )}
          </button>
          <div className="note-meta">
            <span className="note-id">{note.msgId}</span>
            <span className="note-time">{fmtTs(note.timestamp)}</span>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
          {finalStatus === 'COMPLETED' && (
            <>
              <Badge variant="ready" icon={<CheckCircle size={10} />}>
                Ready
              </Badge>
              {remaining > 0 && (
                <div className="ttl-badge">
                  <Clock size={9} />
                  {remaining}s
                </div>
              )}
            </>
          )}
          {finalStatus === 'EXPIRED' && (
            <Badge variant="expired" icon={<Clock size={10} />}>
              Expired
            </Badge>
          )}
          {(finalStatus === 'ERROR' || finalStatus === 'FAILED') && (
            <Badge variant="error" icon={<AlertTriangle size={10} />}>
              {finalStatus === 'FAILED' ? 'Failed' : 'Error'}
            </Badge>
          )}
        </div>
      </div>

      <Waveform
        note={note}
        playingNoteId={playingNoteId}
        playbackProgress={playbackProgress}
        onSeek={onSeek}
      />

      {finalStatus === 'COMPLETED' && !isExpired && note.transcription && (
        <TranscriptionBubble transcription={note.transcription} />
      )}

      <NoteFooter note={note} onTranscribe={onTranscribe} />
    </div>
  );
}

function getDisplayStatus(note: VoiceNote): VoiceNote['status'] {
  const remaining = note.expiresAt
    ? Math.max(0, Math.round((note.expiresAt - Date.now()) / 1000))
    : 0;
  const isExpired =
    note.status === 'EXPIRED' ||
    (note.status === 'COMPLETED' && remaining <= 0);
  return isExpired && note.status !== 'ERROR' ? 'EXPIRED' : note.status;
}