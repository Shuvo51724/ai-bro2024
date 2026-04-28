import { cn } from '@/lib/utils';
import type { AggregatedReaction } from '@/hooks/useMessageReactions';

interface MessageReactionsProps {
  items: AggregatedReaction[];
  onToggle: (emoji: string) => void;
  align?: 'start' | 'end';
}

const MessageReactions = ({ items, onToggle, align = 'start' }: MessageReactionsProps) => {
  if (!items.length) return null;
  return (
    <div className={cn('flex flex-wrap gap-1 mt-1', align === 'end' ? 'justify-end' : 'justify-start')}>
      {items.map((r) => (
        <button
          key={r.emoji}
          type="button"
          onClick={() => onToggle(r.emoji)}
          className={cn(
            'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] leading-none border transition-colors',
            r.reactedByMe
              ? 'bg-primary/15 border-primary/40 text-foreground'
              : 'bg-card/80 border-border text-foreground/80 hover:bg-accent',
          )}
          aria-pressed={r.reactedByMe}
          aria-label={`${r.emoji} ${r.count}`}
        >
          <span className="text-sm leading-none">{r.emoji}</span>
          <span className="tabular-nums">{r.count}</span>
        </button>
      ))}
    </div>
  );
};

export default MessageReactions;