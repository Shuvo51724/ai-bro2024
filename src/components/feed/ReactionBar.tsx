import { cn } from '@/lib/utils';

export const REACTION_EMOJIS = ['❤️', '😂', '😮', '😢', '🔥', '👍'] as const;
export type ReactionEmoji = typeof REACTION_EMOJIS[number];

interface ReactionBarProps {
  reactions: { user_id: string; emoji: string }[];
  myUserId?: string | null;
  onReact: (emoji: string) => void;
  size?: 'sm' | 'md';
  /** When true, render a compact one-line summary (counts of unique emojis). */
  compact?: boolean;
}

const ReactionBar = ({ reactions, myUserId, onReact, size = 'md', compact = false }: ReactionBarProps) => {
  const myEmoji = myUserId ? reactions.find((r) => r.user_id === myUserId)?.emoji : undefined;
  const counts = new Map<string, number>();
  reactions.forEach((r) => counts.set(r.emoji, (counts.get(r.emoji) || 0) + 1));
  const top = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 3);
  const total = reactions.length;

  if (compact) {
    return (
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
        {top.length > 0 ? (
          <>
            <span className="flex -space-x-1">
              {top.map(([e]) => (
                <span key={e} className="text-sm leading-none">{e}</span>
              ))}
            </span>
            <span>{total}</span>
          </>
        ) : null}
      </div>
    );
  }

  return (
    <div className="flex items-center gap-1 flex-wrap">
      {REACTION_EMOJIS.map((e) => {
        const active = myEmoji === e;
        return (
          <button
            key={e}
            type="button"
            onClick={() => onReact(e)}
            className={cn(
              'rounded-full flex items-center gap-1 transition-all active:scale-90',
              size === 'sm' ? 'px-2 py-1 text-xs' : 'px-2.5 py-1.5 text-sm',
              active ? 'bg-primary/15 text-primary border border-primary/30' : 'bg-muted/50 hover:bg-muted',
            )}
            aria-label={`React with ${e}`}
          >
            <span className="leading-none">{e}</span>
            {counts.get(e) ? <span className="text-[10px] opacity-80">{counts.get(e)}</span> : null}
          </button>
        );
      })}
    </div>
  );
};

export default ReactionBar;