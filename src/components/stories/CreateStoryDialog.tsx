import { useState, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ImagePlus } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { uploadWithProgress } from '@/lib/upload-utils';
import { compressImage } from '@/lib/image-utils';
import { Progress } from '@/components/ui/progress';

const MAX_VIDEO_BYTES = 25 * 1024 * 1024; // 25 MB
const MAX_VIDEO_SECONDS = 40;
const MAX_IMAGE_BYTES = 25 * 1024 * 1024; // 25 MB before compression

const probeVideoDuration = (file: File) =>
  new Promise<number>((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    v.preload = 'metadata';
    v.onloadedmetadata = () => {
      URL.revokeObjectURL(url);
      resolve(v.duration);
    };
    v.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not read video'));
    };
    v.src = url;
  });

interface CreateStoryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: () => void;
}

const CreateStoryDialog = ({ open, onOpenChange, onCreated }: CreateStoryDialogProps) => {
  const { user } = useAuth();
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string>('');
  const [textOverlay, setTextOverlay] = useState('');
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    e.target.value = '';

    if (f.type.startsWith('video/')) {
      if (f.size > MAX_VIDEO_BYTES) {
        toast({
          title: 'Video too large',
          description: 'Videos must be under 25 MB.',
          variant: 'destructive',
        });
        return;
      }
      try {
        const dur = await probeVideoDuration(f);
        if (dur > MAX_VIDEO_SECONDS) {
          toast({
            title: 'Video too long',
            description: `Videos must be under ${MAX_VIDEO_SECONDS} seconds (yours is ${Math.round(dur)}s).`,
            variant: 'destructive',
          });
          return;
        }
      } catch {
        toast({ title: 'Unsupported video', variant: 'destructive' });
        return;
      }
    } else if (f.type.startsWith('image/')) {
      if (f.size > MAX_IMAGE_BYTES) {
        toast({
          title: 'Image too large',
          description: 'Images must be under 25 MB.',
          variant: 'destructive',
        });
        return;
      }
    } else {
      toast({ title: 'Unsupported file type', variant: 'destructive' });
      return;
    }

    setFile(f);
    setPreview(URL.createObjectURL(f));
  };

  const handleSubmit = async () => {
    if (!file || !user) return;

    setUploading(true);
    setProgress(0);
    try {
      // Compress images before upload to keep stories snappy
      const uploadFile = file.type.startsWith('image/') ? await compressImage(file, 1080, 1920, 0.85) : file;
      const path = `${user.id}/${Date.now()}-${uploadFile.name}`;
      const { publicUrl } = await uploadWithProgress('stories', path, uploadFile, (p) =>
        setProgress(p.percent)
      );
      await supabase.from('stories').insert({
        user_id: user.id,
        media_url: publicUrl,
        media_type: file.type.startsWith('video/') ? 'video' : 'image',
        text_overlay: textOverlay || null,
      });
    } catch (err: any) {
      toast({ title: 'Upload failed', description: err?.message || 'Unknown error', variant: 'destructive' });
      setUploading(false);
      setProgress(0);
      return;
    }

    setUploading(false);
    setProgress(0);
    setFile(null);
    setPreview('');
    setTextOverlay('');
    onOpenChange(false);
    onCreated();
    toast({ title: 'Story posted!' });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md bg-card">
        <DialogHeader>
          <DialogTitle className="font-display">Create Story</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          {!preview ? (
            <button
              onClick={() => fileInputRef.current?.click()}
              className="flex h-64 w-full items-center justify-center rounded-xl border-2 border-dashed border-border bg-secondary/30 hover:bg-secondary/50 transition-colors"
            >
              <div className="text-center">
                <ImagePlus className="mx-auto h-10 w-10 text-muted-foreground" />
                <p className="mt-2 text-sm text-muted-foreground">Click to upload image or video</p>
              </div>
            </button>
          ) : (
            <div className="relative h-64 w-full overflow-hidden rounded-xl">
              <img src={preview} alt="" className="h-full w-full object-cover" />
              {textOverlay && (
                <div className="absolute inset-0 flex items-center justify-center">
                  <p className="rounded-lg bg-background/80 px-4 py-2 text-lg font-medium text-foreground backdrop-blur-sm">
                    {textOverlay}
                  </p>
                </div>
              )}
            </div>
          )}

          <input ref={fileInputRef} type="file" accept="image/*,video/*" onChange={handleFileSelect} className="hidden" />

          <div className="space-y-2">
            <Label>Text overlay (optional)</Label>
            <Input
              value={textOverlay}
              onChange={(e) => setTextOverlay(e.target.value)}
              placeholder="Add text to your story..."
              className="bg-secondary/50"
            />
          </div>

          <Button onClick={handleSubmit} className="w-full" disabled={!file || uploading}>
            {uploading ? `Posting ${progress}%...` : 'Post Story'}
          </Button>
          {uploading && <Progress value={progress} className="h-1.5" />}
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default CreateStoryDialog;
