import { useEffect, useMemo, useState } from 'react';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Send, Trash2, X, CornerDownRight, Pencil, Smile, Check } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';

interface Comment {
  id: string;
  user_id: string;
  content: string;
  created_at: string;
  updated_at: string;
  parent_id: string | null;
  author?: { username: string; avatar_url: string | null } | null;
}

interface CReaction {
  comment_id: string;
  user_id: string;
  emoji: string;
}

const REACTION_EMOJIS = ['❤️', '😂', '🔥', '👍', '😮', '😢'];

const safeAgo = (iso: string) => {
  try { return formatDistanceToNow(new Date(iso), { addSuffix: true }); } catch { return ''; }
};

const wasEdited = (c: Comment) => {
  try {
    return new Date(c.updated_at).getTime() - new Date(c.created_at).getTime() > 2000;
  } catch { return false; }
};

const CommentsSheet = ({ open, onOpenChange, postId }: { open: boolean; onOpenChange: (o: boolean) => void; postId: string }) => {
  const { user } = useAuth();
  const { toast } = useToast();
  const [comments, setComments] = useState<Comment[]>([]);
  const [reactions, setReactions] = useState<CReaction[]>([]);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [replyingTo, setReplyingTo] = useState<{ id: string; username: string } | null>(null);
  const [expandedThreads, setExpandedThreads] = useState<Set<string>>(new Set());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');

  const enrich = async (rows: any[]): Promise<Comment[]> => {
    if (!rows.length) return [];
    const ids = Array.from(new Set(rows.map((r) => r.user_id)));
    const { data: profs } = await supabase.from('profiles').select('user_id, username, avatar_url').in('user_id', ids);
    const map = new Map((profs || []).map((p: any) => [p.user_id, p]));
    return rows.map((r) => ({ ...r, author: (map.get(r.user_id) as any) ?? null }));
  };

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    (async () => {
      const { data } = await supabase
        .from('post_comments').select('*').eq('post_id', postId)
        .order('created_at', { ascending: true });
      const enriched = await enrich(data || []);
      if (cancelled) return;
      setComments(enriched);
      const ids = enriched.map((c) => c.id);
      if (ids.length) {
        const { data: rxs } = await supabase
          .from('post_comment_reactions').select('comment_id, user_id, emoji').in('comment_id', ids);
        if (!cancelled) setReactions((rxs as CReaction[]) || []);
      } else {
        setReactions([]);
      }
    })();

    const channel = supabase
      .channel(`comments-${postId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'post_comments', filter: `post_id=eq.${postId}` }, async (payload) => {
        const [c] = await enrich([payload.new]);
        setComments((prev) => (prev.some((p) => p.id === c.id) ? prev : [...prev, c]));
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'post_comments', filter: `post_id=eq.${postId}` }, (payload) => {
        const u = payload.new as any;
        setComments((prev) => prev.map((p) => (p.id === u.id ? { ...p, content: u.content, updated_at: u.updated_at } : p)));
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'post_comments', filter: `post_id=eq.${postId}` }, (payload) => {
        const id = (payload.old as any)?.id;
        if (id) {
          setComments((prev) => prev.filter((p) => p.id !== id));
          setReactions((prev) => prev.filter((r) => r.comment_id !== id));
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'post_comment_reactions' }, (payload) => {
        const row: any = payload.new || payload.old;
        if (!row) return;
        setReactions((prev) => {
          if (payload.eventType === 'DELETE') {
            return prev.filter((r) => !(r.comment_id === row.comment_id && r.user_id === row.user_id));
          }
          const without = prev.filter((r) => !(r.comment_id === row.comment_id && r.user_id === row.user_id));
          return [...without, { comment_id: row.comment_id, user_id: row.user_id, emoji: row.emoji }];
        });
      })
      .subscribe();
    return () => { cancelled = true; supabase.removeChannel(channel); };
  }, [open, postId]);

  const send = async () => {
    const trimmed = text.trim();
    if (!trimmed || !user || sending) return;
    if (trimmed.length > 500) { toast({ title: 'Comment too long (max 500)', variant: 'destructive' }); return; }
    setSending(true);
    const parent_id = replyingTo?.id ?? null;
    setText('');
    setReplyingTo(null);
    const { error } = await supabase.from('post_comments').insert({ post_id: postId, user_id: user.id, content: trimmed, parent_id });
    setSending(false);
    if (error) toast({ title: 'Could not comment', description: error.message, variant: 'destructive' });
    else if (parent_id) setExpandedThreads((prev) => new Set(prev).add(parent_id));
  };

  const remove = async (id: string) => {
    if (!confirm('Delete this comment?')) return;
    await supabase.from('post_comments').delete().eq('id', id);
  };

  const startEdit = (c: Comment) => {
    setEditingId(c.id);
    setEditText(c.content);
  };

  const saveEdit = async (id: string) => {
    const trimmed = editText.trim();
    if (!trimmed) return;
    if (trimmed.length > 500) { toast({ title: 'Too long (max 500)', variant: 'destructive' }); return; }
    const { error } = await supabase.from('post_comments')
      .update({ content: trimmed, updated_at: new Date().toISOString() })
      .eq('id', id);
    if (error) { toast({ title: 'Could not save', description: error.message, variant: 'destructive' }); return; }
    setEditingId(null);
    setEditText('');
  };

  const toggleReaction = async (commentId: string, emoji: string) => {
    if (!user) return;
    const mine = reactions.find((r) => r.comment_id === commentId && r.user_id === user.id);
    if (mine?.emoji === emoji) {
      await supabase.from('post_comment_reactions').delete().eq('comment_id', commentId).eq('user_id', user.id);
    } else if (mine) {
      await supabase.from('post_comment_reactions').update({ emoji }).eq('comment_id', commentId).eq('user_id', user.id);
    } else {
      await supabase.from('post_comment_reactions').insert({ comment_id: commentId, user_id: user.id, emoji });
    }
  };

  const { topLevel, repliesByParent } = useMemo(() => {
    const top: Comment[] = [];
    const map = new Map<string, Comment[]>();
    for (const c of comments) {
      if (c.parent_id) {
        const arr = map.get(c.parent_id) || [];
        arr.push(c);
        map.set(c.parent_id, arr);
      } else {
        top.push(c);
      }
    }
    return { topLevel: top, repliesByParent: map };
  }, [comments]);

  const reactionsByComment = useMemo(() => {
    const map = new Map<string, Map<string, number>>();
    const mine = new Map<string, string>();
    for (const r of reactions) {
      const m = map.get(r.comment_id) || new Map<string, number>();
      m.set(r.emoji, (m.get(r.emoji) || 0) + 1);
      map.set(r.comment_id, m);
      if (user && r.user_id === user.id) mine.set(r.comment_id, r.emoji);
    }
    return { map, mine };
  }, [reactions, user]);

  const startReply = (c: Comment) => {
    const uname = c.author?.username ?? 'user';
    setReplyingTo({ id: c.parent_id ?? c.id, username: uname });
    setText((t) => (t.startsWith(`@${uname} `) ? t : `@${uname} ${t.replace(/^@\S+\s*/, '')}`));
  };

  const renderReactions = (c: Comment) => {
    const counts = reactionsByComment.map.get(c.id);
    const myEmoji = reactionsByComment.mine.get(c.id);
    if (!counts || counts.size === 0) return null;
    return (
      <div className="mt-1.5 flex flex-wrap gap-1">
        {Array.from(counts.entries()).map(([emoji, count]) => (
          <button
            key={emoji}
            type="button"
            onClick={() => toggleReaction(c.id, emoji)}
            className={cn(
              'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] transition-colors',
              myEmoji === emoji
                ? 'border-primary/60 bg-primary/15 text-foreground'
                : 'border-border bg-muted/50 hover:bg-muted'
            )}
          >
            <span>{emoji}</span>
            <span className="text-muted-foreground">{count}</span>
          </button>
        ))}
      </div>
    );
  };

  const renderComment = (c: Comment, isReply = false) => {
    const isMine = c.user_id === user?.id;
    const isEditing = editingId === c.id;
    return (
      <li key={c.id} className={`flex items-start gap-3 p-3 ${isReply ? 'pl-10 border-l border-border/50 ml-4' : ''}`}>
        <Avatar className={isReply ? 'h-7 w-7' : 'h-8 w-8'}>
          <AvatarImage src={c.author?.avatar_url ?? ''} />
          <AvatarFallback>{(c.author?.username ?? '?').slice(0, 1).toUpperCase()}</AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold">
            {c.author?.username ?? 'Unknown'}
            <span className="ml-2 font-normal text-muted-foreground">
              {safeAgo(c.created_at)}
              {wasEdited(c) && <span className="ml-1 opacity-70">· edited</span>}
            </span>
          </p>

          {isEditing ? (
            <div className="mt-1 flex items-center gap-2">
              <Input
                value={editText}
                onChange={(e) => setEditText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); saveEdit(c.id); }
                  if (e.key === 'Escape') { setEditingId(null); setEditText(''); }
                }}
                autoFocus
                maxLength={500}
                className="h-8 text-sm"
              />
              <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => saveEdit(c.id)} aria-label="Save">
                <Check className="h-3.5 w-3.5" />
              </Button>
              <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => { setEditingId(null); setEditText(''); }} aria-label="Cancel">
                <X className="h-3.5 w-3.5" />
              </Button>
            </div>
          ) : (
            <p className="text-sm break-words whitespace-pre-wrap">{c.content}</p>
          )}

          {renderReactions(c)}

          {!isEditing && (
            <div className="mt-1 flex items-center gap-3">
              <button
                type="button"
                onClick={() => startReply(c)}
                className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
              >
                <CornerDownRight className="h-3 w-3" /> Reply
              </button>
              <Popover>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
                    aria-label="React"
                  >
                    <Smile className="h-3 w-3" /> React
                  </button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-1.5" align="start">
                  <div className="flex gap-0.5">
                    {REACTION_EMOJIS.map((e) => (
                      <button
                        key={e}
                        type="button"
                        onClick={() => toggleReaction(c.id, e)}
                        className="h-8 w-8 rounded-md text-base hover:bg-muted transition-colors"
                      >
                        {e}
                      </button>
                    ))}
                  </div>
                </PopoverContent>
              </Popover>
              {isMine && (
                <>
                  <button
                    type="button"
                    onClick={() => startEdit(c)}
                    className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
                  >
                    <Pencil className="h-3 w-3" /> Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => remove(c.id)}
                    className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-destructive"
                  >
                    <Trash2 className="h-3 w-3" /> Delete
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </li>
    );
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="h-[80vh] p-0 flex flex-col">
        <SheetHeader className="px-4 py-3 border-b border-border">
          <SheetTitle>Comments</SheetTitle>
        </SheetHeader>
        <ScrollArea className="flex-1">
          <ul className="divide-y divide-border">
            {topLevel.length === 0 && (
              <li className="p-6 text-center text-sm text-muted-foreground">Be the first to comment.</li>
            )}
            {topLevel.map((c) => {
              const replies = repliesByParent.get(c.id) || [];
              const expanded = expandedThreads.has(c.id);
              const visible = expanded ? replies : replies.slice(0, 2);
              const hidden = replies.length - visible.length;
              return (
                <div key={c.id}>
                  {renderComment(c)}
                  {visible.map((r) => renderComment(r, true))}
                  {hidden > 0 && (
                    <button
                      type="button"
                      onClick={() => setExpandedThreads((prev) => new Set(prev).add(c.id))}
                      className="ml-14 mb-2 text-[11px] text-muted-foreground hover:text-foreground"
                    >
                      View {hidden} more {hidden === 1 ? 'reply' : 'replies'}
                    </button>
                  )}
                </div>
              );
            })}
          </ul>
        </ScrollArea>
        <div className="border-t border-border p-3 flex flex-col gap-2">
          {replyingTo && (
            <div className="flex items-center justify-between rounded-md bg-muted px-2 py-1 text-xs text-muted-foreground">
              <span>Replying to <span className="font-semibold text-foreground">@{replyingTo.username}</span></span>
              <Button size="icon" variant="ghost" className="h-5 w-5" onClick={() => setReplyingTo(null)} aria-label="Cancel reply">
                <X className="h-3 w-3" />
              </Button>
            </div>
          )}
          <div className="flex items-center gap-2">
            <Input
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
              placeholder={replyingTo ? `Reply to @${replyingTo.username}…` : 'Write a comment…'}
              maxLength={500}
            />
            <Button size="icon" onClick={send} disabled={!text.trim() || sending} aria-label="Send comment">
              <Send className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
};

export default CommentsSheet;
