import { RefreshCw, Loader2 } from 'lucide-react';
import type { VoiceNote } from '../../types';
import { useTick } from '../../hooks/useTick';

interface NoteFooterProps {
  note: VoiceNote;
  onTranscribe: (msgId: string) => void;
}

export function NoteFooter({ note, onTranscribe }: NoteFooterProps) {
  // Force re-render every second for countdown updates
  useTick();
  const displayStatus = getDisplayStatus(note);
  const isPending = displayStatus === 'PENDING';
  const needsTranscribe = displayStatus !== 'COMPLETED' && !isPending;

  return (
    <div className="note-footer">
      <span className="note-rms">
        {note.rms != null
          ? `RMS ${note.rms.toFixed(0)}`
          : 'Awaiting decode'}
      </span>

      {isPending ? (
        <span className="badge pending" style={{ fontSize: 11, padding: '6px 14px' }}>
          <Loader2 size={11} className="spin" />
          Transcribing…
        </span>
      ) : needsTranscribe ? (
        <button
          className="btn-transcribe"
          onClick={() => onTranscribe(note.msgId)}
        >
          <RefreshCw size={11} />
          {displayStatus === 'EXPIRED' ? 'Re-transcribe' : 'Transcribe'}
        </button>
      ) : null}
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