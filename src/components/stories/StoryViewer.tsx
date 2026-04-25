import { useState, useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { X, ChevronLeft, ChevronRight, Eye } from 'lucide-react';
import { format } from 'date-fns';
import { motion, AnimatePresence } from 'framer-motion';
import type { Tables } from '@/integrations/supabase/types';
import LazyImage from '@/components/ui/LazyImage';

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
}

const StoryViewer = ({ group, onClose }: StoryViewerProps) => {
  const { user } = useAuth();
  const [currentIndex, setCurrentIndex] = useState(0);
  const [viewCount, setViewCount] = useState(0);
  const story = group.stories[currentIndex];

  useEffect(() => {
    if (!story || !user) return;

    // Record view
    supabase.from('story_views').upsert({
      story_id: story.id,
      viewer_id: user.id,
    }, { onConflict: 'story_id,viewer_id' });

    // Get view count if owner
    if (story.user_id === user.id) {
      supabase
        .from('story_views')
        .select('id', { count: 'exact' })
        .eq('story_id', story.id)
        .then(({ count }) => setViewCount(count || 0));
    }

    // Auto-advance after 5 seconds
    const timer = setTimeout(() => {
      if (currentIndex < group.stories.length - 1) {
        setCurrentIndex(prev => prev + 1);
      } else {
        onClose();
      }
    }, 5000);

    return () => clearTimeout(timer);
  }, [story, currentIndex, user]);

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
              <div
                className={cn(
                  'h-full rounded-full transition-all',
                  i < currentIndex ? 'w-full bg-foreground/80' :
                  i === currentIndex ? 'w-full bg-foreground/80 animate-[grow_5s_linear]' :
                  'w-0'
                )}
                style={i === currentIndex ? { animation: 'grow 5s linear forwards' } : undefined}
              />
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
                {format(new Date(story.created_at), 'HH:mm')}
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
                src={story.media_url}
                className="max-h-full max-w-full object-contain"
                autoPlay
                playsInline
                controls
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

        {/* Navigation */}
        <button onClick={goPrev} className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full p-2 hover:bg-foreground/10">
          <ChevronLeft className="h-6 w-6 text-foreground" />
        </button>
        <button onClick={goNext} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-2 hover:bg-foreground/10">
          <ChevronRight className="h-6 w-6 text-foreground" />
        </button>

        {/* View count for owner */}
        {story.user_id === user?.id && (
          <div className="absolute bottom-8 left-1/2 -translate-x-1/2 flex items-center gap-1.5 rounded-full bg-background/70 px-3 py-1.5 backdrop-blur-sm">
            <Eye className="h-4 w-4 text-muted-foreground" />
            <span className="text-sm text-muted-foreground">{viewCount}</span>
          </div>
        )}
      </div>
    </div>
  );
};

export default StoryViewer;

// Helper
function cn(...classes: (string | undefined | false)[]) {
  return classes.filter(Boolean).join(' ');
}
