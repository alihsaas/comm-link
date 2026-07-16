import { Volume2 } from 'lucide-react';
import type { VoiceNote, ChatMessage, ActiveUser } from '../../types';
import { EmptyState } from '../shared/EmptyState';
import { Badge } from '../shared/Badge';
import { NoteItem } from './NoteItem';
import { ChatMessageBubble } from './ChatMessageBubble';
import { MentionInput } from '../shared/MentionInput';

interface VoiceNotesListProps {
  voiceNotes: VoiceNote[];
  chatMessages: ChatMessage[];
  activeUsers: ActiveUser[];
  playingNoteId: string | null;
  playbackProgress: number;
  onPlayPause: (note: VoiceNote) => void;
  onSeek: (note: VoiceNote, fraction: number) => void;
  onTranscribe: (msgId: string) => void;
  onSendMessage: (text: string) => void;
}

export function VoiceNotesList({
  voiceNotes,
  chatMessages,
  activeUsers,
  playingNoteId,
  playbackProgress,
  onPlayPause,
  onSeek,
  onTranscribe,
  onSendMessage,
}: VoiceNotesListProps) {
  // Handle mentions - combine them with text and send to server
  const handleMessageSubmit = (text: string, _mentions: { id: string; name: string; color: string }[]) => {
    // Text already contains @mentions in the proper format
    onSendMessage(text.trim());
  };

  // Combine and sort voice notes and chat messages by timestamp (newest at bottom)
  const allItems = [
    ...voiceNotes.map((n) => ({ type: 'voice' as const, data: n, timestamp: n.timestamp })),
    ...chatMessages.map((m) => ({ type: 'chat' as const, data: m, timestamp: m.timestamp })),
  ].sort((a, b) => a.timestamp - b.timestamp);

  return (
    <div className="card notes-card">
      <div className="notes-header">
        <div>
          <h3>Messages</h3>
          <p>Voice notes & chat · 30s cache TTL</p>
        </div>
        <Badge variant="count" value={voiceNotes.length} />
      </div>

      <div className="notes-list">
        {allItems.length === 0 ? (
          <EmptyState
            icon={<Volume2 size={36} />}
            title="No messages yet"
            description="Record a voice note or send a text message"
          />
        ) : (
          allItems.map((item) => {
            if (item.type === 'chat') {
              return (
                <ChatMessageBubble
                  key={item.data.msgId}
                  message={item.data}
                />
              );
            }
            return (
              <NoteItem
                key={item.data.msgId}
                note={item.data}
                playingNoteId={playingNoteId}
                playbackProgress={playbackProgress}
                onPlayPause={onPlayPause}
                onSeek={onSeek}
                onTranscribe={onTranscribe}
              />
            );
          })
        )}
      </div>

      <MentionInput
        placeholder="Type a message... (use @ to mention users)"
        onSubmit={handleMessageSubmit}
        activeUsers={activeUsers}
      />
    </div>
  );
}