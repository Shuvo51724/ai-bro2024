import { useEffect, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Plus, X } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/hooks/use-toast';
import { compressImage } from '@/lib/image-utils';
import { uploadWithProgress } from '@/lib/upload-utils';
import { Progress } from '@/components/ui/progress';
import type { FeedPost, FeedMedia } from '@/hooks/useFeed';

const MAX_BYTES = 10 * 1024 * 1024;
const MAX_ITEMS = 10;

type ExistingItem = { kind: 'existing'; url: string; type: 'image' | 'video'; duration: number | null };
type NewItem = { kind: 'new'; file: File; previewUrl: string; type: 'image'; duration: null };
type Item = ExistingItem | NewItem;

const EditPostDialog = ({
  post,
  open,
  onOpenChange,
}: {
  post: FeedPost;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) => {
  const { user } = useAuth();
  const { toast } = useToast();
  const [caption, setCaption] = useState(post.caption ?? '');
  const [items, setItems] = useState<Item[]>([]);
  const [progress, setProgress] = useState<number | null>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setCaption(post.caption ?? '');
      const initial: Item[] = (post.media.length ? post.media : []).map((m: FeedMedia) => ({
        kind: 'existing', url: m.url, type: m.type, duration: m.duration_seconds,
      }));
      setItems(initial);
      setProgress(null);
    }
  }, [open, post]);

  const hasVideo = items.some((i) => i.type === 'video');

  const addPhotos = (files: FileList | null) => {
    if (!files) return;
    const next: Item[] = [...items];
    for (const f of Array.from(files)) {
      if (next.length >= MAX_ITEMS) {
        toast({ title: `Max ${MAX_ITEMS} items`, variant: 'destructive' });
        break;
      }
      if (!f.type.startsWith('image/')) { toast({ title: 'Pick an image', variant: 'destructive' }); continue; }
      next.push({ kind: 'new', file: f, previewUrl: URL.createObjectURL(f), type: 'image', duration: null });
    }
    setItems(next);
  };

  const removeAt = (idx: number) => {
    const it = items[idx];
    if (it.kind === 'new') URL.revokeObjectURL(it.previewUrl);
    setItems(items.filter((_, i) => i !== idx));
  };

  const save = async () => {
    if (!user) return;
    if (items.length === 0) { toast({ title: 'Post must have at least one item', variant: 'destructive' }); return; }
    if (caption.length > 500) { toast({ title: 'Caption too long', variant: 'destructive' }); return; }

    setProgress(0);
    try {
      // Upload any new items
      const finalMedia: { url: string; type: 'image' | 'video'; duration: number | null }[] = [];
      let uploadIdx = 0;
      const newCount = items.filter((i) => i.kind === 'new').length;
      for (const it of items) {
        if (it.kind === 'existing') {
          finalMedia.push({ url: it.url, type: it.type, duration: it.duration });
        } else {
          let upload: File | Blob = it.file;
          try { upload = await compressImage(it.file); } catch { /* fallback */ }
          if ((upload as Blob).size > MAX_BYTES) throw new Error('Image too large after compression (max 10MB)');
          const path = `${user.id}/${Date.now()}-edit-${uploadIdx}.webp`;
          const localIdx = uploadIdx;
          const { publicUrl } = await uploadWithProgress(
            'post-media', path, upload,
            (p) => setProgress(Math.round(((localIdx + p.percent / 100) / Math.max(newCount, 1)) * 100)),
          );
          finalMedia.push({ url: publicUrl, type: 'image', duration: null });
          uploadIdx++;
        }
      }

      // Replace post_media: delete all existing, then insert in new order.
      const { error: delErr } = await supabase.from('post_media').delete().eq('post_id', post.id);
      if (delErr) throw delErr;
      const rows = finalMedia.map((m, idx) => ({
        post_id: post.id,
        media_url: m.url,
        media_type: m.type,
        duration_seconds: m.duration,
        position: idx,
      }));
      const { error: insErr } = await supabase.from('post_media').insert(rows);
      if (insErr) throw insErr;

      // Update post (caption + edited_at + legacy first-media fields)
      const first = finalMedia[0];
      const { error: updErr } = await supabase.from('posts').update({
        caption: caption.trim() || null,
        media_url: first.url,
        media_type: first.type,
        duration_seconds: first.duration,
        edited_at: new Date().toISOString(),
      }).eq('id', post.id);
      if (updErr) throw updErr;

      toast({ title: 'Post updated' });
      onOpenChange(false);
    } catch (err: any) {
      toast({ title: 'Could not save', description: err?.message || 'Unknown error', variant: 'destructive' });
    } finally {
      setProgress(null);
    }
  };

  const canAddMore = items.length < MAX_ITEMS && !hasVideo;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>Edit post</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div className="flex gap-2 overflow-x-auto pb-2">
            {items.map((it, idx) => (
              <div key={idx} className="relative h-24 w-24 shrink-0 rounded-lg overflow-hidden bg-black">
                {it.type === 'image' ? (
                  <img src={it.kind === 'existing' ? it.url : it.previewUrl} alt={`item ${idx + 1}`} className="h-full w-full object-cover" />
                ) : (
                  <video src={(it as ExistingItem).url} className="h-full w-full object-cover" muted />
                )}
                <button
                  type="button"
                  onClick={() => removeAt(idx)}
                  className="absolute top-1 right-1 h-5 w-5 rounded-full bg-black/70 text-white grid place-items-center"
                  aria-label="Remove"
                >
                  <X className="h-3 w-3" />
                </button>
                <span className="absolute bottom-1 left-1 text-[10px] px-1 rounded bg-black/60 text-white">{idx + 1}</span>
              </div>
            ))}
            {canAddMore && (
              <button
                type="button"
                onClick={() => photoInputRef.current?.click()}
                className="h-24 w-24 shrink-0 rounded-lg border border-dashed border-border grid place-items-center text-muted-foreground hover:text-foreground"
                aria-label="Add photo"
              >
                <Plus className="h-5 w-5" />
              </button>
            )}
          </div>
          <Textarea
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            placeholder="Write a caption…"
            maxLength={500}
            rows={3}
          />
          <p className="text-[10px] text-right text-muted-foreground">{caption.length}/500</p>
          {progress !== null && <Progress value={progress} />}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button onClick={save} disabled={progress !== null}>Save</Button>
          </div>
        </div>
        <input ref={photoInputRef} type="file" accept="image/*" multiple className="hidden"
          onChange={(e) => { addPhotos(e.target.files); e.target.value = ''; }} />
      </DialogContent>
    </Dialog>
  );
};

export default EditPostDialog;
