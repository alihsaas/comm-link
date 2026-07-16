import type { ChatMessage } from '../../types';
import { fmtTs } from '../../lib/utils';

interface ChatMessageBubbleProps {
  message: ChatMessage;
}

// Parse @mentions from text and return parts with mention info
function parseMentions(text: string) {
  const parts: { text: string; isMention: boolean; mentionName?: string }[] = [];
  let lastIndex = 0;
  const mentionRegex = /@([\w-]+)/g;
  let match;

  while ((match = mentionRegex.exec(text)) !== null) {
    // Add text before the mention
    if (match.index > lastIndex) {
      parts.push({ text: text.slice(lastIndex, match.index), isMention: false });
    }
    // Add the mention
    parts.push({ text: match[0], isMention: true, mentionName: match[1] });
    lastIndex = match.index + match[0].length;
  }

  // Add remaining text
  if (lastIndex < text.length) {
    parts.push({ text: text.slice(lastIndex), isMention: false });
  }

  // If no mentions found, return the whole text as one part
  if (parts.length === 0) {
    parts.push({ text, isMention: false });
  }

  return parts;
}

export function ChatMessageBubble({ message }: ChatMessageBubbleProps) {
  const parts = parseMentions(message.text);

  return (
    <div className="chat-message-bubble">
      <span className="chat-from">{message.from}:</span>{' '}
      <span className="chat-text">
        {parts.map((part, index) =>
          part.isMention ? (
            <span key={index} className="mention-pill-inline">
              {part.text}
            </span>
          ) : (
            <span key={index}>{part.text}</span>
          )
        )}
      </span>
      <span className="chat-time">{fmtTs(message.timestamp)}</span>
    </div>
  );
}