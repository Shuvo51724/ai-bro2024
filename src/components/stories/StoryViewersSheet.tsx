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
        supabase.from('story_reactions').select('user_id, emoji, created_at').eq('story_id', storyId),
      ]);
      const viewerIds = (viewsRes.data || []).map((v: any) => v.viewer_id);
      const reactionIds = (reactionsRes.data || []).map((r: any) => r.user_id);
      const userIds = Array.from(new Set([...viewerIds, ...reactionIds]));
      const profilesRes = userIds.length
        ? await supabase.from('profiles').select('user_id, username, avatar_url').in('user_id', userIds)
        : { data: [] as any[] };
      const pmap = new Map((profilesRes.data || []).map((p: any) => [p.user_id, p]));
      const rmap = new Map((reactionsRes.data || []).map((r: any) => [r.user_id, r]));
      const seen = new Set<string>();
      const merged: Viewer[] = [];
      for (const v of viewsRes.data || []) {
        const uid = (v as any).viewer_id;
        if (seen.has(uid)) continue;
        seen.add(uid);
        const p: any = pmap.get(uid);
        const r: any = rmap.get(uid);
        merged.push({
          user_id: uid,
          username: p?.username ?? 'Unknown',
          avatar_url: p?.avatar_url ?? null,
          viewed_at: (v as any).viewed_at,
          emoji: r?.emoji ?? null,
        });
      }
      // Include people who reacted but somehow have no view row recorded
      for (const r of reactionsRes.data || []) {
        const uid = (r as any).user_id;
        if (seen.has(uid)) continue;
        seen.add(uid);
        const p: any = pmap.get(uid);
        merged.push({
          user_id: uid,
          username: p?.username ?? 'Unknown',
          avatar_url: p?.avatar_url ?? null,
          viewed_at: (r as any).created_at,
          emoji: (r as any).emoji ?? null,
        });
      }
      merged.sort((a, b) => (a.viewed_at < b.viewed_at ? 1 : -1));
      if (!cancelled) { setViewers(merged); setLoading(false); }
    })();
    return () => { cancelled = true; };
  }, [open, storyId]);

  // Realtime: keep viewers list in sync with reactions and new views
  useEffect(() => {
    if (!open || !storyId) return;

    const ensureProfile = async (userId: string): Promise<{ username: string; avatar_url: string | null }> => {
      const { data } = await supabase
        .from('profiles')
        .select('username, avatar_url')
        .eq('user_id', userId)
        .maybeSingle();
      return {
        username: (data as any)?.username ?? 'Unknown',
        avatar_url: (data as any)?.avatar_url ?? null,
      };
    };

    const channel = supabase
      .channel(`story-viewers-${storyId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'story_reactions', filter: `story_id=eq.${storyId}` },
        async (payload) => {
          const newRow: any = payload.new;
          const oldRow: any = payload.old;

          if (payload.eventType === 'DELETE') {
            const uid = oldRow?.user_id;
            if (!uid) return;
            setViewers((prev) => prev.map((v) => (v.user_id === uid ? { ...v, emoji: null } : v)));
            return;
          }

          const uid = newRow?.user_id;
          const emoji = newRow?.emoji ?? null;
          if (!uid) return;

          let exists = false;
          setViewers((prev) => {
            exists = prev.some((v) => v.user_id === uid);
            if (!exists) return prev;
            return prev.map((v) => (v.user_id === uid ? { ...v, emoji } : v));
          });

          if (!exists) {
            const profile = await ensureProfile(uid);
            setViewers((prev) => {
              if (prev.some((v) => v.user_id === uid)) {
                return prev.map((v) => (v.user_id === uid ? { ...v, emoji } : v));
              }
              return [
                { user_id: uid, username: profile.username, avatar_url: profile.avatar_url, viewed_at: new Date().toISOString(), emoji },
                ...prev,
              ];
            });
          }
        },
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'story_views', filter: `story_id=eq.${storyId}` },
        async (payload) => {
          const row: any = payload.new;
          const uid = row?.viewer_id;
          if (!uid) return;
          let exists = false;
          setViewers((prev) => {
            exists = prev.some((v) => v.user_id === uid);
            return prev;
          });
          if (exists) return;
          const profile = await ensureProfile(uid);
          setViewers((prev) => {
            if (prev.some((v) => v.user_id === uid)) return prev;
            return [
              { user_id: uid, username: profile.username, avatar_url: profile.avatar_url, viewed_at: row.viewed_at ?? new Date().toISOString(), emoji: null },
              ...prev,
            ];
          });
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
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