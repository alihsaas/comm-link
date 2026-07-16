import { useState, useRef, useCallback, useEffect } from 'react';
import type { KeyboardEvent, RefObject } from 'react';
import { UserMentionAutocomplete } from './UserMentionAutocomplete';

interface Mention {
  id: string;
  name: string;
  color: string;
}

interface ActiveUser {
  id: string;
  name: string;
  avatar?: string;
  color?: string;
  online?: boolean;
}

interface MentionInputProps {
  placeholder?: string;
  onSubmit: (text: string, mentions: Mention[]) => void;
  onTypingChange?: (typing: boolean) => void;
  disabled?: boolean;
  activeUsers?: ActiveUser[];
}

/**
 * A chat input with @ mention autocomplete support.
 * Uses contenteditable for proper styling of mention "pills".
 * Firefox-compatible: Handles selection and caret position differences across browsers.
 */
export function MentionInput({
  placeholder = 'Type a message...',
  onSubmit,
  onTypingChange,
  disabled = false,
  activeUsers = [],
}: MentionInputProps) {
  const [showAutocomplete, setShowAutocomplete] = useState(false);
  const [mentionQuery, setMentionQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [filteredUsers, setFilteredUsers] = useState<ActiveUser[]>([]);
  const contentRef = useRef<HTMLDivElement>(null);
  const [text, setText] = useState('');
  const typingTimerRef = useRef<number | null>(null);
  const isTypingRef = useRef(false);
  const lastMentionInfoRef = useRef<{ atIndex: number; query: string } | null>(null);
  const setTyping = useCallback(
    (typing: boolean) => {
      if (isTypingRef.current === typing) return;
      isTypingRef.current = typing;
      onTypingChange?.(typing);
    },
    [onTypingChange]
  );

  const refreshTypingState = useCallback(
    (value: string) => {
      if (typingTimerRef.current !== null) {
        window.clearTimeout(typingTimerRef.current);
        typingTimerRef.current = null;
      }

      if (!value.trim()) {
        setTyping(false);
        return;
      }

      setTyping(true);
      typingTimerRef.current = window.setTimeout(() => {
        setTyping(false);
        typingTimerRef.current = null;
      }, 1200);
    },
    [setTyping]
  );

  useEffect(() => {
    return () => {
      if (typingTimerRef.current !== null) {
        window.clearTimeout(typingTimerRef.current);
      }
      if (isTypingRef.current) {
        onTypingChange?.(false);
      }
    };
  }, [onTypingChange]);
  // Reset selected index when autocomplete opens or query changes
  useEffect(() => {
    if (showAutocomplete) {
      setSelectedIndex(null);
    }
  }, [showAutocomplete, mentionQuery]);

  // Get the raw text content (without HTML tags)
  const getPlainText = useCallback(() => {
    if (!contentRef.current) return '';
    return contentRef.current.textContent || '';
  }, []);

  // Get all mentions currently in the content
  const getMentions = useCallback((): Mention[] => {
    if (!contentRef.current) return [];
    const mentionElements = contentRef.current.querySelectorAll('.mention-pill');
    return Array.from(mentionElements).map((el) => ({
      id: el.getAttribute('data-mention-id') || '',
      name: el.getAttribute('data-mention-name') || '',
      color: el.getAttribute('data-mention-color') || '#4f46e5',
    }));
  }, []);

  // Firefox-compatible mention detection
  const checkForMention = useCallback((fullText: string) => {
    const selection = window.getSelection();
    if (!selection?.focusNode || !contentRef.current) return;
    
    // Get cursor position - Firefox compatible
    let cursorPos = 0;
    const focusNode = selection.focusNode;
    if (focusNode.nodeType === Node.TEXT_NODE) {
      cursorPos = selection.anchorOffset;
    }
    
    // Walk through all text nodes to calculate absolute position
    let absolutePos = 0;
    const walker = document.createTreeWalker(
      contentRef.current,
      NodeFilter.SHOW_TEXT,
      null
    );
    
    let currentNode: Node | null = walker.nextNode();
    while (currentNode) {
      const textNode = currentNode as Text;
      if (textNode === focusNode) {
        absolutePos += cursorPos;
        break;
      }
      absolutePos += textNode.length || 0;
      currentNode = walker.nextNode();
    }

    // Find the last @ before cursor
    const textBeforeCursor = fullText.slice(0, absolutePos);
    const lastAtIndex = textBeforeCursor.lastIndexOf('@');

    if (lastAtIndex === -1) {
      setShowAutocomplete(false);
      return;
    }

    const textAfterAt = fullText.slice(lastAtIndex, absolutePos);
    if (textAfterAt.includes(' ') || textAfterAt.includes('\n')) {
      setShowAutocomplete(false);
      return;
    }

    const query = textAfterAt.slice(1);
    setMentionQuery(query);
    
    // Calculate filtered users for keyboard navigation
    // Only use connected (online) users - dummy users removed
    const allUsers = activeUsers.filter(user => user.online === true);
    const filtered = allUsers.filter(
      (user) => user.name.toLowerCase().includes(query.toLowerCase())
    );
    setFilteredUsers(filtered);
    
    lastMentionInfoRef.current = { atIndex: lastAtIndex, query };
    setShowAutocomplete(true);
  }, [activeUsers]);

  // Firefox-compatible mention insertion - preserves existing mentions
  const insertMention = useCallback(
    (user: ActiveUser) => {
      const currentElement = contentRef.current;
      if (!currentElement) return;

      const mentionInfo = lastMentionInfoRef.current;
      if (!mentionInfo) return;

      // Get current selection to find the text node to modify
      const selection = window.getSelection();
      if (!selection?.rangeCount) return;
      
      const range = selection.getRangeAt(0);
      const focusNode = selection.focusNode;
      
      // Only handle if focus is on a text node
      if (!focusNode || focusNode.nodeType !== Node.TEXT_NODE) return;
      
      const textNode = focusNode as Text;
      const textNodeText = textNode.nodeValue || '';
      
      // Create the mention span
      const mentionSpan = document.createElement('span');
      mentionSpan.className = 'mention-pill';
      mentionSpan.contentEditable = 'false';
      mentionSpan.setAttribute('data-mention-id', user.id);
      mentionSpan.setAttribute('data-mention-name', user.name);
      mentionSpan.setAttribute('data-mention-color', user.color || '#4f46e5');
      mentionSpan.textContent = '@' + user.name;

      // Calculate where the @query is within the text node
      // The cursor is at the end of the @query we're completing
      const queryWithAt = '@' + mentionInfo.query;
      const queryIndex = textNodeText.indexOf(queryWithAt);
      
      if (queryIndex === -1) return;

      // Split the text: before @query, after @query
      const beforeText = textNodeText.slice(0, queryIndex);
      const afterText = textNodeText.slice(queryIndex + queryWithAt.length);

      // Get the parent element
      const parent = textNode.parentNode;
      if (!parent) return;

      // Create a document fragment to hold the new content
      const fragment = document.createDocumentFragment();

      // Add text before the @query (if any)
      if (beforeText) {
        fragment.appendChild(document.createTextNode(beforeText));
      }

      // Add the mention pill
      fragment.appendChild(mentionSpan);

      // Add a space after the mention
      fragment.appendChild(document.createTextNode('\u00A0')); // &nbsp;

      // Add text after the @query (if any)
      if (afterText) {
        fragment.appendChild(document.createTextNode(afterText));
      }

      // Replace the text node with the new fragment
      parent.replaceChild(fragment, textNode);

      // Move cursor after the mention pill
      const newRange = document.createRange();
      const spaceNode = mentionSpan.nextSibling;
      if (spaceNode) {
        newRange.setStartAfter(spaceNode);
        newRange.setEndAfter(spaceNode);
      } else {
        newRange.setStartAfter(mentionSpan);
        newRange.setEndAfter(mentionSpan);
      }
      const sel = window.getSelection();
      if (sel) {
        sel.removeAllRanges();
        sel.addRange(newRange);
      }

      setShowAutocomplete(false);
      lastMentionInfoRef.current = null;
      setText(getPlainText());
    },
    [getPlainText]
  );

  const handleInput = useCallback(
    () => {
      const newText = getPlainText();
      setText(newText);
      refreshTypingState(newText);
      checkForMention(newText);
    },
    [getPlainText, refreshTypingState, checkForMention]
  );

  // Firefox-compatible input detection
  const handleCompositionEnd = useCallback(
    () => {
      const newText = getPlainText();
      setText(newText);
      refreshTypingState(newText);
      checkForMention(newText);
    },
    [getPlainText, refreshTypingState, checkForMention]
  );

  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLDivElement>) => {
      if (showAutocomplete) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setSelectedIndex(prev => prev === null ? 0 : Math.min(prev + 1, filteredUsers.length - 1));
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          setSelectedIndex(prev => prev === null ? filteredUsers.length - 1 : Math.max(prev - 1, 0));
        } else if (e.key === 'Enter') {
          e.preventDefault();
          const selectedUser = filteredUsers[selectedIndex ?? 0];
          if (selectedUser) {
            insertMention(selectedUser);
          }
        } else if (e.key === 'Escape') {
          e.preventDefault();
          setShowAutocomplete(false);
        }
        return;
      }
      
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        const plainText = getPlainText();
        const mentions = getMentions();
        if (plainText.trim()) {
          onSubmit(plainText.trim(), mentions);
          if (contentRef.current) {
            contentRef.current.innerHTML = '';
          }
          setText('');
          setTyping(false);
        }
      }
    },
    [showAutocomplete, getPlainText, getMentions, onSubmit, insertMention, selectedIndex, filteredUsers, setTyping]
  );

  const handleSubmit = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      const plainText = getPlainText();
      const mentions = getMentions();
      if (plainText.trim()) {
        onSubmit(plainText.trim(), mentions);
        if (contentRef.current) {
          contentRef.current.innerHTML = '';
        }
        setText('');
        setTyping(false);
        setShowAutocomplete(false);
      }
    },
    [getPlainText, getMentions, onSubmit, setTyping]
  );

  // Create a properly typed ref for the autocomplete
  const anchorRef = contentRef as unknown as RefObject<HTMLElement>;

  return (
    <div className="mention-input-wrapper">
      <form className="chat-input-form" onSubmit={handleSubmit}>
        <div
          ref={contentRef}
          className="chat-input mention-input"
          contentEditable={!disabled}
          data-placeholder={placeholder}
          onInput={handleInput}
          onCompositionEnd={handleCompositionEnd}
          onKeyDown={handleKeyDown}
          onFocus={() => {
            const currentText = getPlainText();
            checkForMention(currentText);
          }}
          onBlur={() => {
            setTimeout(() => {
              if (!contentRef.current?.contains(document.activeElement)) {
                setShowAutocomplete(false);
                setTyping(false);
              }
            }, 200);
          }}
          role="textbox"
          aria-multiline={false}
          aria-label={placeholder}
        />
        <button
          type="submit"
          className="chat-send-btn"
          disabled={disabled || !text.trim()}
          aria-label="Send message"
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M22 2L11 13" />
            <path d="M22 2L15 22L11 13L2 9L22 2" />
          </svg>
        </button>
      </form>
      {showAutocomplete && (
        <UserMentionAutocomplete
          query={mentionQuery}
          activeUsers={activeUsers}
          onSelect={insertMention}
          onClose={() => setShowAutocomplete(false)}
          anchorRef={anchorRef}
          selectedIndex={selectedIndex}
          onHighlight={setSelectedIndex}
          filteredUsers={filteredUsers}
        />
      )}
    </div>
  );
}
