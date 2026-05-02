import { useState } from 'react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { MessageCircle, Trash2 } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/hooks/use-toast';
import ReactionBar from './ReactionBar';
import CommentsSheet from './CommentsSheet';
import type { FeedPost } from '@/hooks/useFeed';

const safeAgo = (iso: string) => {
  try { return formatDistanceToNow(new Date(iso), { addSuffix: true }); } catch { return ''; }
};

const PostCard = ({ post }: { post: FeedPost }) => {
  const { user } = useAuth();
  const { toast } = useToast();
  const [commentsOpen, setCommentsOpen] = useState(false);
  const isMine = user?.id === post.user_id;

  const handleReact = async (emoji: string) => {
    if (!user) return;
    const myCurrent = post.reactions.find((r) => r.user_id === user.id);
    if (myCurrent?.emoji === emoji) {
      await supabase.from('post_reactions').delete().eq('post_id', post.id).eq('user_id', user.id);
    } else if (myCurrent) {
      await supabase.from('post_reactions').update({ emoji }).eq('post_id', post.id).eq('user_id', user.id);
    } else {
      await supabase.from('post_reactions').insert({ post_id: post.id, user_id: user.id, emoji });
    }
  };

  const handleDelete = async () => {
    if (!confirm('Delete this post?')) return;
    const { error } = await supabase.from('posts').delete().eq('id', post.id);
    if (error) toast({ title: 'Could not delete', description: error.message, variant: 'destructive' });
  };

  return (
    <article className="rounded-2xl border border-border bg-card overflow-hidden">
      <header className="flex items-center gap-3 px-4 py-3">
        <Avatar className="h-9 w-9">
          <AvatarImage src={post.author?.avatar_url ?? ''} />
          <AvatarFallback>{(post.author?.username ?? '?').slice(0, 1).toUpperCase()}</AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold truncate">{post.author?.username ?? 'Unknown'}</p>
          <p className="text-[11px] text-muted-foreground">{safeAgo(post.created_at)}</p>
        </div>
        {isMine && (
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={handleDelete} aria-label="Delete post">
            <Trash2 className="h-4 w-4" />
          </Button>
        )}
      </header>

      {post.caption && (
        <p className="px-4 pb-3 text-[15px] whitespace-pre-wrap break-words">{post.caption}</p>
      )}

      <div className="bg-muted">
        {post.media_type === 'image' ? (
          <img
            src={post.media_url}
            alt={post.caption ?? 'Post image'}
            loading="lazy"
            className="w-full max-h-[80vh] object-contain bg-black/40"
          />
        ) : (
          <video
            src={post.media_url}
            controls
            playsInline
            preload="metadata"
            className="w-full max-h-[80vh] bg-black"
          />
        )}
      </div>

      <div className="px-4 py-3 flex flex-col gap-2.5">
        <ReactionBar
          reactions={post.reactions}
          myUserId={user?.id}
          onReact={handleReact}
        />
        <button
          type="button"
          onClick={() => setCommentsOpen(true)}
          className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground self-start"
        >
          <MessageCircle className="h-4 w-4" />
          {post.comment_count > 0 ? `${post.comment_count} comment${post.comment_count === 1 ? '' : 's'}` : 'Add a comment'}
        </button>
      </div>

      <CommentsSheet open={commentsOpen} onOpenChange={setCommentsOpen} postId={post.id} />
    </article>
  );
};

export default PostCard;