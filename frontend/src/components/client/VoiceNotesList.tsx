import { Volume2 } from 'lucide-react';
import type { VoiceNote } from '../../types';
import { EmptyState } from '../shared/EmptyState';
import { Badge } from '../shared/Badge';
import { NoteItem } from './NoteItem';

interface VoiceNotesListProps {
  voiceNotes: VoiceNote[];
  playingNoteId: string | null;
  playbackProgress: number;
  onPlayPause: (note: VoiceNote) => void;
  onSeek: (note: VoiceNote, fraction: number) => void;
  onTranscribe: (msgId: string) => void;
}

export function VoiceNotesList({
  voiceNotes,
  playingNoteId,
  playbackProgress,
  onPlayPause,
  onSeek,
  onTranscribe,
}: VoiceNotesListProps) {
  return (
    <div className="card notes-card">
      <div className="notes-header">
        <div>
          <h3>Voice Notes</h3>
          <p>Transcribed on demand · 30s cache TTL</p>
        </div>
        <Badge variant="count" value={voiceNotes.length} />
      </div>

      <div className="notes-list">
        {voiceNotes.length === 0 ? (
          <EmptyState
            icon={<Volume2 size={36} />}
            title="No recordings yet"
            description="Record a voice note to get started"
          />
        ) : (
          voiceNotes.map((note) => (
            <NoteItem
              key={note.msgId}
              note={note}
              playingNoteId={playingNoteId}
              playbackProgress={playbackProgress}
              onPlayPause={onPlayPause}
              onSeek={onSeek}
              onTranscribe={onTranscribe}
            />
          ))
        )}
      </div>
    </div>
  );
}