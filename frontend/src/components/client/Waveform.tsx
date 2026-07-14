import { fmtDuration } from '../../lib/utils';
import type { VoiceNote } from '../../types';

interface WaveformProps {
  note: VoiceNote;
  playingNoteId: string | null;
  playbackProgress: number;
  onSeek: (note: VoiceNote, fraction: number) => void;
}

export function Waveform({ note, playingNoteId, playbackProgress, onSeek }: WaveformProps) {
  if (!note.waveform) {
    if (note.audioUrl) {
      return (
        <div className="waveform-placeholder">
          <span>Play to visualize waveform</span>
        </div>
      );
    }
    return null;
  }

  return (
    <div
      className="waveform-container"
      title="Click to seek"
      onClick={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        onSeek(note, (e.clientX - rect.left) / rect.width);
      }}
    >
      <div className="waveform-bars">
        {note.waveform.map((amp, i) => {
          const barFraction = i / note.waveform!.length;
          const isPlayed = playingNoteId === note.msgId && barFraction <= playbackProgress;
          return (
            <div
              key={i}
              className={`waveform-bar${isPlayed ? ' played' : ''}`}
              style={{ height: `${Math.max(3, amp * 44)}px` }}
            />
          );
        })}
      </div>
      <div className="waveform-time">
        {playingNoteId === note.msgId
          ? `${fmtDuration(playbackProgress * (note.audioDurationS ?? 0))} / ${fmtDuration(note.audioDurationS ?? 0)}`
          : fmtDuration(note.audioDurationS ?? 0)}
      </div>
    </div>
  );
}