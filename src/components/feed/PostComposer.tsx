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
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [mediaType, setMediaType] = useState<'image' | 'video' | null>(null);
  const [caption, setCaption] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  const [duration, setDuration] = useState<number | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const reset = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setFile(null); setPreviewUrl(null); setMediaType(null); setCaption(''); setProgress(null); setDuration(null);
  };

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const isImg = f.type.startsWith('image/');
    const isVid = f.type.startsWith('video/');
    if (!isImg && !isVid) { toast({ title: 'Pick an image or short video', variant: 'destructive' }); return; }
    if (isVid) {
      if (f.size > MAX_BYTES) { toast({ title: 'Video too large', description: 'Max 10MB.', variant: 'destructive' }); return; }
      try {
        const dur = await readVideoDuration(f);
        if (dur > MAX_VIDEO_SECONDS) {
          toast({ title: 'Video too long', description: `Max ${MAX_VIDEO_SECONDS}s.`, variant: 'destructive' });
          return;
        }
        setDuration(Math.round(dur));
      } catch {
        toast({ title: 'Could not read video', variant: 'destructive' }); return;
      }
    }
    setFile(f);
    setMediaType(isImg ? 'image' : 'video');
    setPreviewUrl(URL.createObjectURL(f));
  };

  const submit = async () => {
    if (!user || !file || !mediaType) return;
    if (caption.length > 500) { toast({ title: 'Caption too long (max 500)', variant: 'destructive' }); return; }
    let upload: File | Blob = file;
    if (mediaType === 'image') {
      try { upload = await compressImage(file); } catch { /* fallback to original */ }
      if ((upload as Blob).size > MAX_BYTES) { toast({ title: 'Image too large after compression (max 10MB)', variant: 'destructive' }); return; }
    }
    const ext = mediaType === 'image' ? 'webp' : (file.name.split('.').pop() || 'mp4');
    const path = `${user.id}/${Date.now()}.${ext}`;
    setProgress(0);
    try {
      const { publicUrl } = await uploadWithProgress(
        'post-media', path, upload,
        (p) => setProgress(p.percent),
      );
      const { error } = await supabase.from('posts').insert({
        user_id: user.id,
        caption: caption.trim() || null,
        media_url: publicUrl,
        media_type: mediaType,
        duration_seconds: duration,
      });
      if (error) throw error;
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
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>New post</DialogTitle></DialogHeader>

        {!file ? (
          <div className="grid grid-cols-2 gap-3 py-4">
            <Button variant="outline" className="h-24 flex-col gap-2" onClick={() => { if (inputRef.current) { inputRef.current.accept = 'image/*'; inputRef.current.click(); } }}>
              <ImageIcon className="h-6 w-6" /> Photo
            </Button>
            <Button variant="outline" className="h-24 flex-col gap-2" onClick={() => { if (inputRef.current) { inputRef.current.accept = 'video/*'; inputRef.current.click(); } }}>
              <VideoIcon className="h-6 w-6" /> Reel <span className="text-[10px] opacity-70">≤40s · 10MB</span>
            </Button>
            <input ref={inputRef} type="file" className="hidden" onChange={handleFile} />
          </div>
        ) : (
          <div className="space-y-3">
            <div className="relative rounded-lg overflow-hidden bg-black">
              {mediaType === 'image' ? (
                <img src={previewUrl!} alt="preview" className="w-full max-h-[50vh] object-contain" />
              ) : (
                <video src={previewUrl!} controls className="w-full max-h-[50vh]" />
              )}
              <Button size="icon" variant="secondary" className="absolute top-2 right-2 h-8 w-8 rounded-full" onClick={reset} aria-label="Remove">
                <X className="h-4 w-4" />
              </Button>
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
      </DialogContent>
    </Dialog>
  );
};

export default PostComposer;