import { useEffect, useState } from 'react';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { supabase } from '@/integrations/supabase/client';
import { Eye } from 'lucide-react';

interface Viewer {
  user_id: string;
  username: string;
  avatar_url: string | null;
  viewed_at: string;
  emoji: string | null;
}

const StoryViewersSheet = ({
  storyId,
  open,
  onOpenChange,
}: { storyId: string | null; open: boolean; onOpenChange: (v: boolean) => void }) => {
  const [viewers, setViewers] = useState<Viewer[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open || !storyId) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      const [viewsRes, reactionsRes] = await Promise.all([
        supabase.from('story_views').select('viewer_id, viewed_at').eq('story_id', storyId).order('viewed_at', { ascending: false }),
        supabase.from('story_reactions').select('user_id, emoji').eq('story_id', storyId),
      ]);
      const userIds = Array.from(new Set((viewsRes.data || []).map((v: any) => v.viewer_id)));
      const profilesRes = userIds.length
        ? await supabase.from('profiles').select('user_id, username, avatar_url').in('user_id', userIds)
        : { data: [] as any[] };
      const pmap = new Map((profilesRes.data || []).map((p: any) => [p.user_id, p]));
      const rmap = new Map((reactionsRes.data || []).map((r: any) => [r.user_id, r.emoji]));
      const merged: Viewer[] = (viewsRes.data || []).map((v: any) => {
        const p: any = pmap.get(v.viewer_id);
        return {
          user_id: v.viewer_id,
          username: p?.username ?? 'Unknown',
          avatar_url: p?.avatar_url ?? null,
          viewed_at: v.viewed_at,
          emoji: rmap.get(v.viewer_id) ?? null,
        };
      });
      if (!cancelled) { setViewers(merged); setLoading(false); }
    })();
    return () => { cancelled = true; };
  }, [open, storyId]);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="max-h-[70vh] overflow-y-auto">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            <Eye className="h-4 w-4" /> Viewers ({viewers.length})
          </SheetTitle>
        </SheetHeader>
        <div className="mt-4 flex flex-col">
          {loading ? (
            <div className="py-10 text-center text-sm text-muted-foreground">Loading...</div>
          ) : viewers.length === 0 ? (
            <div className="py-10 text-center text-sm text-muted-foreground">No views yet</div>
          ) : viewers.map((v) => (
            <div key={v.user_id} className="flex items-center gap-3 py-2">
              <Avatar className="h-9 w-9">
                <AvatarImage src={v.avatar_url ?? ''} />
                <AvatarFallback>{v.username.slice(0, 1).toUpperCase()}</AvatarFallback>
              </Avatar>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium truncate">{v.username}</p>
              </div>
              {v.emoji && <span className="text-xl">{v.emoji}</span>}
            </div>
          ))}
        </div>
      </SheetContent>
    </Sheet>
  );
};

export default StoryViewersSheet;