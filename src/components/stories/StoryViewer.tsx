import { useState, useEffect, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { X, ChevronLeft, ChevronRight, Eye, Play, Pause, Trash2 } from 'lucide-react';
import { safeFormat } from '@/lib/date-utils';
import { motion, AnimatePresence } from 'framer-motion';
import type { Tables } from '@/integrations/supabase/types';
import LazyImage from '@/components/ui/LazyImage';
import { formatDuration } from '@/components/chat/MessageBubble';
import StoryViewersSheet from './StoryViewersSheet';

type Story = Tables<'stories'>;

interface StoryGroup {
  userId: string;
  username: string;
  avatarUrl: string | null;
  stories: Story[];
}

interface StoryViewerProps {
  group: StoryGroup;
  onClose: () => void;
  onDeleted?: () => void;
}

const StoryViewer = ({ group, onClose, onDeleted }: StoryViewerProps) => {
  const { user } = useAuth();
  const [currentIndex, setCurrentIndex] = useState(0);
  const [viewCount, setViewCount] = useState(0);
  const [videoProgress, setVideoProgress] = useState(0); // 0..1 for active video
  const [videoDuration, setVideoDuration] = useState<number | null>(null);
  const [isPaused, setIsPaused] = useState(false);
  const [reacting, setReacting] = useState(false);
  const [viewersOpen, setViewersOpen] = useState(false);
  const [myReaction, setMyReaction] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const story = group.stories[currentIndex];
  const isVideo = story?.media_type === 'video';
  const isOwner = story?.user_id === user?.id;

  // Count unique users who either viewed or reacted (matches the Viewers sheet)
  const fetchOwnerCount = async (storyId: string) => {
    const [viewsRes, reactionsRes] = await Promise.all([
      supabase.from('story_views').select('viewer_id').eq('story_id', storyId),
      supabase.from('story_reactions').select('user_id').eq('story_id', storyId),
    ]);
    const ids = new Set<string>();
    (viewsRes.data || []).forEach((v: any) => v?.viewer_id && ids.add(v.viewer_id));
    (reactionsRes.data || []).forEach((r: any) => r?.user_id && ids.add(r.user_id));
    setViewCount(ids.size);
  };

  const handleDelete = async () => {
    if (!story || !isOwner) return;
    if (!confirm('Delete this story?')) return;
    await supabase.from('stories').delete().eq('id', story.id);
    if (onDeleted) onDeleted();
    else onClose();
  };

  const sendReaction = async (emoji: string) => {
    if (!user || !story || isOwner || reacting) return;
    setReacting(true);
    try {
      if (myReaction === emoji) {
        await supabase.from('story_reactions').delete().eq('story_id', story.id).eq('user_id', user.id);
        setMyReaction(null);
      } else if (myReaction) {
        await supabase.from('story_reactions').update({ emoji }).eq('story_id', story.id).eq('user_id', user.id);
        setMyReaction(emoji);
      } else {
        await supabase.from('story_reactions').insert({ story_id: story.id, user_id: user.id, emoji });
        setMyReaction(emoji);
      }
    } finally {
      setReacting(false);
    }
  };

  useEffect(() => {
    if (!story || !user) return;

    // Record view (only if not the owner) and log any failure
    if (story.user_id !== user.id) {
      supabase
        .from('story_views')
        .upsert(
          { story_id: story.id, viewer_id: user.id },
          { onConflict: 'story_id,viewer_id' },
        )
        .then(({ error }) => {
          if (error) console.error('story_views upsert failed', error);
        });
    }

    // Get merged audience count if owner (views ∪ reactions)
    if (story.user_id === user.id) {
      fetchOwnerCount(story.id);
    } else {
      // Load my existing reaction for this story
      supabase
        .from('story_reactions')
        .select('emoji')
        .eq('story_id', story.id)
        .eq('user_id', user.id)
        .maybeSingle()
        .then(({ data }) => setMyReaction((data as any)?.emoji ?? null));
    }

    // Reset per-story state
    setVideoProgress(0);
    setVideoDuration(null);
    setIsPaused(false);

    // For images, use a fixed 5s timer. Video stories advance via onEnded.
    if (story.media_type === 'image') {
      const timer = setTimeout(() => {
        if (currentIndex < group.stories.length - 1) {
          setCurrentIndex(prev => prev + 1);
        } else {
          onClose();
        }
      }, 5000);
      return () => clearTimeout(timer);
    }
  }, [story, currentIndex, user]);

  // Realtime: keep owner's view count + reaction badge live
  useEffect(() => {
    if (!story || !isOwner) return;
    const channel = supabase
      .channel(`story-owner-${story.id}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'story_views', filter: `story_id=eq.${story.id}` },
        () => fetchOwnerCount(story.id),
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'story_reactions', filter: `story_id=eq.${story.id}` },
        () => fetchOwnerCount(story.id),
      )
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [story?.id, isOwner]);

  const goNext = () => {
    if (currentIndex < group.stories.length - 1) setCurrentIndex(prev => prev + 1);
    else onClose();
  };

  const goPrev = () => {
    if (currentIndex > 0) setCurrentIndex(prev => prev - 1);
  };

  if (!story) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/95 backdrop-blur-sm">
      <div className="relative h-full w-full max-w-lg">
        {/* Progress bars */}
        <div className="absolute top-4 left-4 right-4 z-10 flex gap-1">
          {group.stories.map((_, i) => (
            <div key={i} className="h-0.5 flex-1 rounded-full bg-foreground/20 overflow-hidden">
              {(() => {
                if (i < currentIndex) {
                  return <div className="h-full w-full rounded-full bg-foreground/80" />;
                }
                if (i !== currentIndex) {
                  return <div className="h-full w-0 rounded-full bg-foreground/80" />;
                }
                // Active bar
                if (isVideo) {
                  return (
                    <div
                      className="h-full rounded-full bg-foreground/80 transition-[width] duration-150 ease-linear"
                      style={{ width: `${Math.min(100, videoProgress * 100)}%` }}
                    />
                  );
                }
                return (
                  <div
                    className="h-full rounded-full bg-foreground/80"
                    style={{ animation: 'grow 5s linear forwards' }}
                  />
                );
              })()}
            </div>
          ))}
        </div>

        {/* Header */}
        <div className="absolute top-8 left-4 right-4 z-10 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="h-8 w-8 rounded-full bg-secondary overflow-hidden">
              {group.avatarUrl && <img src={group.avatarUrl} alt="" className="h-full w-full object-cover" />}
            </div>
            <div>
              <p className="text-sm font-medium text-foreground">{group.username}</p>
              <p className="text-[10px] text-muted-foreground">
                {safeFormat(story.created_at, 'HH:mm')}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="rounded-full p-2 hover:bg-foreground/10">
            <X className="h-5 w-5 text-foreground" />
          </button>
        </div>

        {/* Story content */}
        <AnimatePresence mode="wait">
          <motion.div
            key={story.id}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="flex h-full items-center justify-center"
          >
            {story.media_type === 'video' ? (
              <video
                ref={videoRef}
                src={story.media_url}
                className="max-h-full max-w-full object-contain"
                autoPlay
                playsInline
                onLoadedMetadata={(e) => setVideoDuration((e.target as HTMLVideoElement).duration)}
                onTimeUpdate={(e) => {
                  const v = e.target as HTMLVideoElement;
                  if (v.duration > 0) setVideoProgress(v.currentTime / v.duration);
                }}
                onPlay={() => setIsPaused(false)}
                onPause={() => setIsPaused(true)}
                onEnded={() => {
                  if (currentIndex < group.stories.length - 1) {
                    setCurrentIndex(prev => prev + 1);
                  } else {
                    onClose();
                  }
                }}
              />
            ) : (
              <LazyImage
                src={story.media_url}
                alt={group.username + "'s story"}
                wrapperClassName="h-full w-full flex items-center justify-center bg-transparent"
                className="max-h-full max-w-full object-contain"
                sizes="(max-width: 640px) 100vw, 512px"
              />
            )}
            {story.text_overlay && (
              <div className="absolute inset-0 flex items-center justify-center">
                <p className="rounded-lg bg-background/70 px-6 py-3 text-xl font-medium text-foreground backdrop-blur-sm">
                  {story.text_overlay}
                </p>
              </div>
            )}
          </motion.div>
        </AnimatePresence>

        {/* Video story controls (play/pause + duration pill) */}
        {isVideo && (
          <>
            <button
              onClick={() => {
                const v = videoRef.current;
                if (!v) return;
                if (v.paused) v.play(); else v.pause();
              }}
              className="absolute bottom-8 left-4 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-background/70 backdrop-blur-sm hover:bg-background/90"
              aria-label={isPaused ? 'Play' : 'Pause'}
            >
              {isPaused
                ? <Play className="h-4 w-4 text-foreground" />
                : <Pause className="h-4 w-4 text-foreground" />}
            </button>
            {videoDuration != null && (
              <div className="pointer-events-none absolute bottom-8 right-4 z-10 rounded-full bg-background/70 px-3 py-1.5 text-xs text-foreground backdrop-blur-sm">
                {formatDuration(Math.max(0, (videoDuration ?? 0) - (videoDuration ?? 0) * videoProgress))} / {formatDuration(videoDuration)}
              </div>
            )}
          </>
        )}

        {/* Navigation */}
        <button onClick={goPrev} className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full p-2 hover:bg-foreground/10">
          <ChevronLeft className="h-6 w-6 text-foreground" />
        </button>
        <button onClick={goNext} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-2 hover:bg-foreground/10">
          <ChevronRight className="h-6 w-6 text-foreground" />
        </button>

        {/* Owner: view count + delete */}
        {isOwner && (
          <div className="absolute bottom-8 left-1/2 -translate-x-1/2 flex items-center gap-2">
            <button
              onClick={() => setViewersOpen(true)}
              className="flex items-center gap-1.5 rounded-full bg-background/70 px-3 py-1.5 backdrop-blur-sm hover:bg-background/90"
            >
              <Eye className="h-4 w-4 text-muted-foreground" />
              <span className="text-sm text-muted-foreground">{viewCount}</span>
            </button>
            <button
              onClick={handleDelete}
              className="flex items-center gap-1 rounded-full bg-destructive/90 px-3 py-1.5 text-xs text-destructive-foreground hover:bg-destructive"
            >
              <Trash2 className="h-3.5 w-3.5" /> Delete
            </button>
          </div>
        )}

        {/* Viewer: quick reactions */}
        {!isOwner && (
          <div className="absolute bottom-8 left-1/2 -translate-x-1/2 flex items-center gap-1 rounded-full bg-background/70 px-2 py-1.5 backdrop-blur-sm">
            {['❤️','😂','🔥','👍','😮','😢'].map((emoji) => (
              <button
                key={emoji}
                onClick={() => sendReaction(emoji)}
                disabled={reacting}
                className={`text-xl px-1.5 py-0.5 rounded-full hover:bg-foreground/10 active:scale-90 transition-transform disabled:opacity-50 ${myReaction === emoji ? 'bg-primary/20 ring-1 ring-primary/40' : ''}`}
                aria-label={`React ${emoji}`}
              >
                {emoji}
              </button>
            ))}
          </div>
        )}
      </div>

      <StoryViewersSheet
        storyId={isOwner ? story.id : null}
        open={viewersOpen}
        onOpenChange={setViewersOpen}
      />
    </div>
  );
};

export default StoryViewer;

// Helper
function cn(...classes: (string | undefined | false)[]) {
  return classes.filter(Boolean).join(' ');
}
