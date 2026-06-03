import { useState, useEffect, lazy, Suspense } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Plus } from 'lucide-react';
import { cn } from '@/lib/utils';
const CreateStoryDialog = lazy(() => import('./CreateStoryDialog'));
const StoryViewer = lazy(() => import('./StoryViewer'));
import type { Tables } from '@/integrations/supabase/types';

type Story = Tables<'stories'>;

interface GroupedStory {
  userId: string;
  username: string;
  avatarUrl: string | null;
  stories: Story[];
}

const StoriesBar = () => {
  const { user } = useAuth();
  const [groupedStories, setGroupedStories] = useState<GroupedStory[]>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [viewingStory, setViewingStory] = useState<GroupedStory | null>(null);

  const fetchStories = async () => {
    const { data: stories } = await supabase
      .from('stories')
      .select('*')
      .gt('expires_at', new Date().toISOString())
      .order('created_at', { ascending: true });

    if (!stories) return;

    // Single-pass grouping: bucket stories by user, then enrich with profiles.
    const storiesByUser = new Map<string, Story[]>();
    for (const s of stories) {
      const arr = storiesByUser.get(s.user_id) || [];
      arr.push(s);
      storiesByUser.set(s.user_id, arr);
    }
    const userIds = Array.from(storiesByUser.keys());
    if (!userIds.length) {
      setGroupedStories([]);
      return;
    }
    const { data: profiles } = await supabase
      .from('profiles')
      .select('user_id, username, avatar_url')
      .in('user_id', userIds);
    const profileMap = new Map((profiles || []).map(p => [p.user_id, p]));

    const grouped: GroupedStory[] = userIds.map(uid => {
      const profile = profileMap.get(uid);
      return {
        userId: uid,
        username: profile?.username || 'Unknown',
        avatarUrl: profile?.avatar_url || null,
        stories: storiesByUser.get(uid) || [],
      };
    });

    // Put current user first
    const myIndex = grouped.findIndex(g => g.userId === user?.id);
    if (myIndex > 0) {
      const [mine] = grouped.splice(myIndex, 1);
      grouped.unshift(mine);
    }

    setGroupedStories(grouped);
  };

  useEffect(() => {
    // Defer the initial fetch off the critical render path.
    const ric: ((cb: () => void) => number) | undefined =
      (typeof window !== 'undefined' && (window as any).requestIdleCallback) || undefined;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let idleHandle: number | null = null;
    if (ric) {
      idleHandle = ric(() => { void fetchStories(); });
    } else {
      timer = setTimeout(() => { void fetchStories(); }, 800);
    }
    return () => {
      if (timer) clearTimeout(timer);
      if (idleHandle != null && (window as any).cancelIdleCallback) {
        (window as any).cancelIdleCallback(idleHandle);
      }
    };
  }, [user]);

  const myStory = groupedStories.find(g => g.userId === user?.id);

  return (
    <>
      <div className="flex items-center gap-3 overflow-x-auto px-3 py-2.5 border-b border-border scrollbar-thin">
        {/* Your story button — opens viewer if you have stories, otherwise creates */}
        <div className="flex flex-col items-center gap-1 shrink-0">
          <div className="relative">
            <button
              onClick={() => {
                if (myStory) setViewingStory(myStory);
                else setShowCreate(true);
              }}
              aria-label={myStory ? 'View your story' : 'Add story'}
            >
            <Avatar className="h-14 w-14">
              {myStory ? (
                <>
                  <AvatarImage src={myStory.avatarUrl || ''} />
                  <AvatarFallback className="bg-primary/20 text-primary">
                    {myStory.username.charAt(0).toUpperCase()}
                  </AvatarFallback>
                </>
              ) : (
                <AvatarFallback className="bg-secondary">
                  <Plus className="h-5 w-5 text-muted-foreground" />
                </AvatarFallback>
              )}
            </Avatar>
            </button>
            <button
              onClick={(e) => { e.stopPropagation(); setShowCreate(true); }}
              className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-primary text-[10px] text-primary-foreground hover:bg-primary/90"
              aria-label="Add new story"
            >
              +
            </button>
          </div>
          <span className="text-[10px] text-muted-foreground">Your Story</span>
        </div>

        {/* Other stories */}
        {groupedStories.filter(g => g.userId !== user?.id).map((group) => (
          <button
            key={group.userId}
            onClick={() => setViewingStory(group)}
            className="flex flex-col items-center gap-1 shrink-0"
          >
            <div className="cv-story-ring rounded-full p-[2px]">
              <Avatar className="h-14 w-14 border-2 border-card">
                <AvatarImage src={group.avatarUrl || ''} />
                <AvatarFallback className="bg-secondary text-secondary-foreground text-sm">
                  {group.username.charAt(0).toUpperCase()}
                </AvatarFallback>
              </Avatar>
            </div>
            <span className="text-[10px] text-muted-foreground max-w-[60px] truncate">
              {group.username}
            </span>
          </button>
        ))}
      </div>

      <Suspense fallback={null}>
        {showCreate && (
          <CreateStoryDialog open={showCreate} onOpenChange={setShowCreate} onCreated={fetchStories} />
        )}
        {viewingStory && (
          <StoryViewer
            group={viewingStory}
            onClose={() => setViewingStory(null)}
            onDeleted={() => { setViewingStory(null); fetchStories(); }}
          />
        )}
      </Suspense>
    </>
  );
};

export default StoriesBar;
