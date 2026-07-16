import { useEffect, useRef, useCallback } from 'react';
import type { MouseEvent } from 'react';

interface ActiveUser {
  id: string;
  name: string;
  avatar?: string;
  color?: string;
  online?: boolean;
}

interface UserMentionAutocompleteProps {
  query: string;
  activeUsers?: ActiveUser[];
  onSelect: (user: ActiveUser) => void;
  onClose: () => void;
  anchorRef: React.RefObject<HTMLElement>;
  selectedIndex?: number | null;
  onHighlight?: (index: number) => void;
  filteredUsers?: ActiveUser[];
}

export function UserMentionAutocomplete({
  query,
  activeUsers = [],
  onSelect,
  onClose,
  anchorRef,
  selectedIndex,
  onHighlight,
  filteredUsers: propsFilteredUsers,
}: UserMentionAutocompleteProps) {
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Use passed filteredUsers if available, otherwise calculate from activeUsers
  const usersToList = activeUsers.filter(user => user.online === true);
  const filteredUsers = propsFilteredUsers ?? usersToList.filter(
    (user) => user.name.toLowerCase().includes(query.toLowerCase())
  );

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(e.target as Node) &&
        anchorRef.current &&
        !anchorRef.current.contains(e.target as Node)
      ) {
        onClose();
      }
    };

    document.addEventListener('mousedown', handleClickOutside as any);
    return () => document.removeEventListener('mousedown', handleClickOutside as any);
  }, [onClose, anchorRef]);

  // Calculate caret/focus position for dropdown placement
  // Returns viewport coordinates for fixed positioning
  const getCaretCoordinates = useCallback(() => {
    const scrollY = window.pageYOffset || document.documentElement.scrollTop;
    const scrollX = window.pageXOffset || document.documentElement.scrollLeft;

    // If no anchor element, use a reasonable default
    if (!anchorRef.current) {
      return { top: 100 + scrollY, left: 100 + scrollX };
    }

    // Try to get caret position via selection
    const selection = window.getSelection();
    if (selection?.rangeCount && selection.rangeCount > 0) {
      const range = selection.getRangeAt(0).cloneRange();
      range.collapse(true);

      const rects = range.getClientRects();
      const rect = rects[0];

      if (rect) {
        return {
          top: rect.bottom + scrollY,
          left: rect.left + scrollX,
        };
      }
    }

    // Fallback: position below the anchor element
    const anchorRect = anchorRef.current.getBoundingClientRect();
    return {
      top: anchorRect.bottom + scrollY,
      left: anchorRect.left + scrollX,
    };
  }, [anchorRef]);

  if (filteredUsers.length === 0) {
    return null;
  }

  const coords = getCaretCoordinates();

  return (
    <div
      ref={dropdownRef}
      className="user-mention-dropdown"
      style={{
        position: 'fixed',
        top: `${coords.top}px`,
        left: `${coords.left}px`,
      }}
    >
      {filteredUsers.map((user, index) => (
        <button
          key={user.id}
          className={`mention-option ${
            index === selectedIndex ? 'mention-option-selected' : ''
          }`}
          onMouseEnter={() => onHighlight?.(index)}
          onClick={() => onSelect(user)}
        >
          <span
            className="mention-avatar"
            style={{ backgroundColor: user.color || '#4f46e5' }}
          >
            {user.avatar || user.name[0]}
          </span>
          <span className="mention-name">{user.name}</span>
        </button>
      ))}
    </div>
  );
}