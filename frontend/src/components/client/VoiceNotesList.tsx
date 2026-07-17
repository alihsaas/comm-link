import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Volume2 } from 'lucide-react';
import type { VoiceNote, ChatMessage, ActiveUser, TypingUser } from '../../types';
import { EmptyState } from '../shared/EmptyState';
import { Badge } from '../shared/Badge';
import { NoteItem } from './NoteItem';
import { ChatMessageBubble } from './ChatMessageBubble';
import { MentionInput } from '../shared/MentionInput';

interface VoiceNotesListProps {
  voiceNotes: VoiceNote[];
  chatMessages: ChatMessage[];
  typingUsers: TypingUser[];
  activeUsers: ActiveUser[];
  playingNoteId: string | null;
  playbackProgress: number;
  onPlayPause: (note: VoiceNote) => void;
  onSeek: (note: VoiceNote, fraction: number) => void;
  onTranscribe: (msgId: string) => void;
  onSendMessage: (text: string) => void;
  onTypingChange: (typing: boolean) => void;
}

export function VoiceNotesList({
  voiceNotes,
  chatMessages,
  typingUsers,
  activeUsers,
  playingNoteId,
  playbackProgress,
  onPlayPause,
  onSeek,
  onTranscribe,
  onSendMessage,
  onTypingChange,
}: VoiceNotesListProps) {
  // Handle mentions - combine them with text and send to server
  const handleMessageSubmit = (text: string, _mentions: { id: string; name: string; color: string }[]) => {
    // Text already contains @mentions in the proper format
    onSendMessage(text.trim());
  };

  const notesListRef = useRef<HTMLDivElement>(null);
  const isPinnedToBottomRef = useRef(true);

  // Combine and sort voice notes and chat messages by timestamp (newest at bottom)
  const allItems = useMemo(() => [
    ...voiceNotes.map((n) => ({ type: 'voice' as const, data: n, timestamp: n.timestamp, id: n.msgId })),
    ...chatMessages.map((m) => ({ type: 'chat' as const, data: m, timestamp: m.timestamp, id: m.msgId })),
  ].sort((a, b) => a.timestamp - b.timestamp), [voiceNotes, chatMessages]);

  const lastItemId = allItems.at(-1)?.id;

  useEffect(() => {
    const list = notesListRef.current;
    if (!list) return;

    const updatePinnedState = () => {
      isPinnedToBottomRef.current = isNearBottom(list);
    };

    updatePinnedState();
    list.addEventListener('scroll', updatePinnedState, { passive: true });
    return () => list.removeEventListener('scroll', updatePinnedState);
  }, []);

  useLayoutEffect(() => {
    const list = notesListRef.current;
    if (!list || !isPinnedToBottomRef.current) return;

    list.scrollTo({ top: list.scrollHeight, behavior: 'smooth' });
  }, [allItems.length, lastItemId]);

  useEffect(() => {
    const list = notesListRef.current;
    if (!list) return;

    const resizeObserver = new ResizeObserver(() => {
      if (!isPinnedToBottomRef.current) return;
      list.scrollTo({ top: list.scrollHeight });
    });

    resizeObserver.observe(list);
    return () => resizeObserver.disconnect();
  }, []);

  return (
    <div className="card notes-card">
      <div className="notes-header">
        <div>
          <h3>Messages</h3>
        </div>
        <Badge variant="count" value={voiceNotes.length} />
      </div>

      <div className="notes-list" ref={notesListRef}>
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

      {typingUsers.length > 0 && (
        <div className="typing-indicator" aria-live="polite">
          <div className="typing-dots" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
          <span>{formatTypingUsers(typingUsers)}</span>
        </div>
      )}

      <MentionInput
        placeholder="Type a message... (use @ to mention users)"
        onSubmit={handleMessageSubmit}
        activeUsers={activeUsers}
        onTypingChange={onTypingChange}
      />
    </div>
  );
}

function isNearBottom(element: HTMLElement) {
  const bottomGap = element.scrollHeight - element.scrollTop - element.clientHeight;
  return bottomGap <= 24;
}

function formatTypingUsers(users: TypingUser[]) {
  const bot = users.find((user) => user.isBot);
  const people = users.filter((user) => !user.isBot);

  if (bot && people.length === 0) return `${bot.name} is thinking`;
  if (people.length === 1 && !bot) return `${people[0].name} is typing`;
  if (people.length === 2 && !bot) return `${people[0].name} and ${people[1].name} are typing`;
  if (people.length > 2 && !bot) return `${people.length} people are typing`;
  if (bot && people.length === 1) return `${people[0].name} is typing, ${bot.name} is thinking`;
  return `${people.length} people are typing, ${bot?.name ?? 'Mir'} is thinking`;
}
