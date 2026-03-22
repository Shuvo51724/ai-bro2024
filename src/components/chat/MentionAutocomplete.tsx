import { useState, useRef, useEffect } from 'react';
import { cn } from '@/lib/utils';

interface MentionUser {
  user_id: string;
  username: string;
  avatar_url: string | null;
}

interface MentionAutocompleteProps {
  inputValue: string;
  cursorPosition: number;
  participants: MentionUser[];
  onSelect: (username: string) => void;
  visible: boolean;
}

const MentionAutocomplete = ({ inputValue, cursorPosition, participants, onSelect, visible }: MentionAutocompleteProps) => {
  if (!visible) return null;

  // Extract the current @mention being typed
  const textBeforeCursor = inputValue.slice(0, cursorPosition);
  const mentionMatch = textBeforeCursor.match(/@(\w*)$/);
  if (!mentionMatch) return null;

  const query = mentionMatch[1].toLowerCase();
  const filtered = participants.filter(p =>
    p.username.toLowerCase().includes(query)
  );

  if (filtered.length === 0) return null;

  return (
    <div className="absolute bottom-full left-0 right-0 mb-1 mx-3 bg-card border border-border rounded-lg shadow-lg overflow-hidden z-20 max-h-40 overflow-y-auto">
      {filtered.map(p => (
        <button
          key={p.user_id}
          onClick={() => onSelect(p.username)}
          className="flex items-center gap-2 w-full px-3 py-2 text-left text-sm hover:bg-accent transition-colors"
        >
          <div className="h-6 w-6 rounded-full bg-primary/20 flex items-center justify-center text-[10px] font-medium text-primary shrink-0">
            {p.username.charAt(0).toUpperCase()}
          </div>
          <span className="text-foreground truncate">@{p.username}</span>
        </button>
      ))}
    </div>
  );
};

export default MentionAutocomplete;
