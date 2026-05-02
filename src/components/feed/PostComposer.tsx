import { useRef, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Plus, Image as ImageIcon, Video as VideoIcon, X } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/hooks/use-toast';
import { compressImage } from '@/lib/image-utils';
import { uploadWithProgress } from '@/lib/upload-utils';
import { Progress } from '@/components/ui/progress';

const MAX_BYTES = 10 * 1024 * 1024;
const MAX_VIDEO_SECONDS = 40;
const MAX_ITEMS = 10;

interface MediaItem {
  file: File;
  previewUrl: string;
  mediaType: 'image' | 'video';
  duration: number | null;
}

const readVideoDuration = (file: File): Promise<number> =>
  new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    v.preload = 'metadata';
    v.onloadedmetadata = () => { URL.revokeObjectURL(url); resolve(v.duration); };
    v.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read video')); };
    v.src = url;
  });

const PostComposer = ({ onPosted }: { onPosted?: () => void }) => {
  const { user } = useAuth();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<MediaItem[]>([]);
  const [caption, setCaption] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);

  const reset = () => {
    items.forEach((i) => URL.revokeObjectURL(i.previewUrl));
    setItems([]); setCaption(''); setProgress(null);
  };

  const addFiles = async (files: FileList | null, kind: 'image' | 'video') => {
    if (!files) return;
    const next: MediaItem[] = [...items];
    for (const f of Array.from(files)) {
      if (next.length >= MAX_ITEMS) {
        toast({ title: `Max ${MAX_ITEMS} items per post`, variant: 'destructive' });
        break;
      }
      const isImg = f.type.startsWith('image/');
      const isVid = f.type.startsWith('video/');
      if (kind === 'image' && !isImg) { toast({ title: 'Pick an image', variant: 'destructive' }); continue; }
      if (kind === 'video' && !isVid) { toast({ title: 'Pick a video', variant: 'destructive' }); continue; }
      let duration: number | null = null;
      if (isVid) {
        if (f.size > MAX_BYTES) { toast({ title: 'Video too large', description: 'Max 10MB.', variant: 'destructive' }); continue; }
        try {
          const dur = await readVideoDuration(f);
          if (dur > MAX_VIDEO_SECONDS) {
            toast({ title: 'Video too long', description: `Max ${MAX_VIDEO_SECONDS}s.`, variant: 'destructive' });
            continue;
          }
          duration = Math.round(dur);
        } catch {
          toast({ title: 'Could not read video', variant: 'destructive' });
          continue;
        }
      }
      next.push({
        file: f,
        previewUrl: URL.createObjectURL(f),
        mediaType: isImg ? 'image' : 'video',
        duration,
      });
    }
    setItems(next);
  };

  const removeAt = (idx: number) => {
    URL.revokeObjectURL(items[idx].previewUrl);
    setItems(items.filter((_, i) => i !== idx));
  };

  const submit = async () => {
    if (!user || items.length === 0) return;
    if (caption.length > 500) { toast({ title: 'Caption too long (max 500)', variant: 'destructive' }); return; }

    setProgress(0);
    try {
      // Upload all files first
      const uploaded: { url: string; type: 'image' | 'video'; duration: number | null }[] = [];
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        let upload: File | Blob = item.file;
        if (item.mediaType === 'image') {
          try { upload = await compressImage(item.file); } catch { /* fallback */ }
          if ((upload as Blob).size > MAX_BYTES) throw new Error('Image too large after compression (max 10MB)');
        }
        const ext = item.mediaType === 'image' ? 'webp' : (item.file.name.split('.').pop() || 'mp4');
        const path = `${user.id}/${Date.now()}-${i}.${ext}`;
        const { publicUrl } = await uploadWithProgress(
          'post-media', path, upload,
          (p) => setProgress(Math.round(((i + p.percent / 100) / items.length) * 100)),
        );
        uploaded.push({ url: publicUrl, type: item.mediaType, duration: item.duration });
      }

      // Create post (set first item as legacy fields too)
      const first = uploaded[0];
      const { data: postRow, error: postErr } = await supabase.from('posts').insert({
        user_id: user.id,
        caption: caption.trim() || null,
        media_url: first.url,
        media_type: first.type,
        duration_seconds: first.duration,
      }).select('id').single();
      if (postErr) throw postErr;

      // Insert all media rows
      const mediaRows = uploaded.map((u, idx) => ({
        post_id: postRow.id,
        media_url: u.url,
        media_type: u.type,
        duration_seconds: u.duration,
        position: idx,
      }));
      const { error: mediaErr } = await supabase.from('post_media').insert(mediaRows);
      if (mediaErr) throw mediaErr;

      toast({ title: 'Posted!' });
      setOpen(false);
      reset();
      onPosted?.();
    } catch (err: any) {
      toast({ title: 'Could not post', description: err?.message || 'Unknown error', variant: 'destructive' });
    } finally {
      setProgress(null);
    }
  };

  const canAddMore = items.length < MAX_ITEMS;
  const hasVideo = items.some((i) => i.mediaType === 'video');

  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) reset(); }}>
      <DialogTrigger asChild>
        <Button
          size="icon"
          className="fixed bottom-20 right-4 md:bottom-6 md:right-6 z-40 h-14 w-14 rounded-full shadow-lg"
          aria-label="Create post"
        >
          <Plus className="h-6 w-6" />
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>New post</DialogTitle></DialogHeader>

        {items.length === 0 ? (
          <div className="grid grid-cols-2 gap-3 py-4">
            <Button variant="outline" className="h-24 flex-col gap-2" onClick={() => photoInputRef.current?.click()}>
              <ImageIcon className="h-6 w-6" /> Photos
              <span className="text-[10px] opacity-70">up to {MAX_ITEMS}</span>
            </Button>
            <Button variant="outline" className="h-24 flex-col gap-2" onClick={() => videoInputRef.current?.click()}>
              <VideoIcon className="h-6 w-6" /> Reel <span className="text-[10px] opacity-70">≤40s · 10MB</span>
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex gap-2 overflow-x-auto pb-2">
              {items.map((it, idx) => (
                <div key={idx} className="relative h-24 w-24 shrink-0 rounded-lg overflow-hidden bg-black">
                  {it.mediaType === 'image' ? (
                    <img src={it.previewUrl} alt={`item ${idx + 1}`} className="h-full w-full object-cover" />
                  ) : (
                    <video src={it.previewUrl} className="h-full w-full object-cover" muted />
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
              {canAddMore && !hasVideo && (
                <button
                  type="button"
                  onClick={() => photoInputRef.current?.click()}
                  className="h-24 w-24 shrink-0 rounded-lg border border-dashed border-border grid place-items-center text-muted-foreground hover:text-foreground"
                  aria-label="Add more"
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
              <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
              <Button onClick={submit} disabled={progress !== null}>Post</Button>
            </div>
          </div>
        )}

        <input ref={photoInputRef} type="file" accept="image/*" multiple className="hidden"
          onChange={(e) => { addFiles(e.target.files, 'image'); e.target.value = ''; }} />
        <input ref={videoInputRef} type="file" accept="video/*" className="hidden"
          onChange={(e) => { addFiles(e.target.files, 'video'); e.target.value = ''; }} />
      </DialogContent>
    </Dialog>
  );
};

export default PostComposer;
