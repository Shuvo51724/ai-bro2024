import { lazy, memo, Suspense, useEffect, useState } from 'react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { MessageCircle, MoreHorizontal, Pencil, Trash2 } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/hooks/use-toast';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  type CarouselApi,
} from '@/components/ui/carousel';
import ReactionBar from './ReactionBar';
const CommentsSheet = lazy(() => import('./CommentsSheet'));
const EditPostDialog = lazy(() => import('./EditPostDialog'));
import type { FeedPost } from '@/hooks/useFeed';

const safeAgo = (iso: string) => {
  try { return formatDistanceToNow(new Date(iso), { addSuffix: true }); } catch { return ''; }
};

/** Build a width-limited Supabase storage URL for images so we don't ship full originals. */
const transformedImageUrl = (url: string, width = 800) => {
  if (!url) return url;
  const marker = '/storage/v1/object/public/';
  const idx = url.indexOf(marker);
  if (idx === -1) return url;
  const path = url.slice(idx + marker.length); // "<bucket>/<key>"
  const slash = path.indexOf('/');
  if (slash === -1) return url;
  const bucket = path.slice(0, slash);
  const key = path.slice(slash + 1);
  const base = url.slice(0, idx);
  return `${base}/storage/v1/render/image/public/${bucket}/${key}?width=${width}&quality=75&resize=contain`;
};

const PostCard = ({ post, eager = false }: { post: FeedPost; eager?: boolean }) => {
  const { user } = useAuth();
  const { toast } = useToast();
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [api, setApi] = useState<CarouselApi | null>(null);
  const [current, setCurrent] = useState(0);
  const isMine = user?.id === post.user_id;
  const media = post.media.length ? post.media : [{ url: post.media_url, type: post.media_type, duration_seconds: post.duration_seconds }];

  useEffect(() => {
    if (!api) return;
    const onSelect = () => setCurrent(api.selectedScrollSnap());
    onSelect();
    api.on('select', onSelect);
    return () => { api.off('select', onSelect); };
  }, [api]);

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

  const renderMediaItem = (m: { url: string; type: 'image' | 'video' }, i: number) => (
    m.type === 'image' ? (
      <img
        src={transformedImageUrl(m.url, 800)}
        alt={post.caption ?? `Post image ${i + 1}`}
        loading={eager && i === 0 ? 'eager' : 'lazy'}
        decoding="async"
        // @ts-expect-error fetchpriority is valid HTML, not yet in TS DOM lib
        fetchpriority={eager && i === 0 ? 'high' : 'auto'}
        width={800}
        height={1000}
        className="w-full max-h-[80vh] object-contain bg-black/40"
      />
    ) : (
      <video
        src={m.url}
        controls
        playsInline
        preload="metadata"
        className="w-full max-h-[80vh] bg-black"
      />
    )
  );

  return (
    <article className="rounded-2xl border border-border/70 bg-card overflow-hidden shadow-sm hover:shadow-md transition-shadow animate-fade-in">
      <header className="flex items-center gap-2.5 px-3 sm:px-4 py-2.5 sm:py-3">
        <Avatar className="h-9 w-9 shrink-0">
          <AvatarImage src={post.author?.avatar_url ?? ''} />
          <AvatarFallback>{(post.author?.username ?? '?').slice(0, 1).toUpperCase()}</AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold truncate">{post.author?.username ?? 'Unknown'}</p>
          <p className="text-[11px] text-muted-foreground">
            {safeAgo(post.created_at)}
            {post.edited_at && <span className="ml-1 opacity-70">· edited</span>}
          </p>
        </div>
        {isMine && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Post options">
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => setEditOpen(true)}>
                <Pencil className="h-4 w-4 mr-2" /> Edit
              </DropdownMenuItem>
              <DropdownMenuItem onClick={handleDelete} className="text-destructive focus:text-destructive">
                <Trash2 className="h-4 w-4 mr-2" /> Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </header>

      {post.caption && (
        <p className="px-3 sm:px-4 pb-2.5 sm:pb-3 text-[14px] sm:text-[15px] leading-relaxed whitespace-pre-wrap break-words">{post.caption}</p>
      )}

      <div className="bg-muted relative">
        {media.length > 1 ? (
          <>
            <Carousel setApi={setApi} opts={{ loop: false }}>
              <CarouselContent className="ml-0">
                {media.map((m, i) => (
                  <CarouselItem key={i} className="pl-0">
                    {renderMediaItem(m, i)}
                  </CarouselItem>
                ))}
              </CarouselContent>
            </Carousel>
            <div className="absolute top-2 right-2 px-2 py-0.5 rounded-full bg-black/60 text-white text-[11px]">
              {current + 1}/{media.length}
            </div>
            <div className="absolute bottom-2 left-1/2 -translate-x-1/2 flex gap-1">
              {media.map((_, i) => (
                <span
                  key={i}
                  className={`h-1.5 w-1.5 rounded-full ${i === current ? 'bg-white' : 'bg-white/40'}`}
                />
              ))}
            </div>
          </>
        ) : (
          renderMediaItem(media[0], 0)
        )}
      </div>

      <div className="px-3 sm:px-4 py-2.5 sm:py-3 flex flex-col gap-2 border-t border-border/50">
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

      <Suspense fallback={null}>
        {commentsOpen && (
          <CommentsSheet open={commentsOpen} onOpenChange={setCommentsOpen} postId={post.id} />
        )}
        {isMine && editOpen && (
          <EditPostDialog post={post} open={editOpen} onOpenChange={setEditOpen} />
        )}
      </Suspense>
    </article>
  );
};

export default memo(PostCard);
