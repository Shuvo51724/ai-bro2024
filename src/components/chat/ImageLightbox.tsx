import { useState, useCallback, useEffect } from 'react';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Download, ExternalLink, Eye, Loader2, X } from 'lucide-react';
import { motion } from 'framer-motion';
import { sanitizeUrl } from '@/lib/media-utils';
import { useToast } from '@/hooks/use-toast';

interface ImageLightboxProps {
  src: string;
  alt?: string;
  fileName?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** When true: hide download/open-in-tab, disable right-click, show "View once" badge. */
  oneTime?: boolean;
}

const guessFileName = (src: string, fallback?: string) => {
  if (fallback) return fallback;
  try {
    const path = new URL(src).pathname;
    const tail = path.split('/').pop();
    return tail || 'image';
  } catch {
    return fallback || 'image';
  }
};

/**
 * Full-screen image preview with download + open-in-new-tab actions.
 * Uses fetch->blob to coerce the browser into actually downloading
 * cross-origin images instead of just navigating to them.
 */
const ImageLightbox = ({ src, alt = 'image', fileName, open, onOpenChange, oneTime = false }: ImageLightboxProps) => {
  const { toast } = useToast();
  const [loaded, setLoaded] = useState(false);
  const [errored, setErrored] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const safeSrc = sanitizeUrl(src);

  // Reset load + zoom state whenever a new image opens
  useEffect(() => {
    if (open) {
      setLoaded(false);
      setErrored(false);
      setZoomed(false);
    }
  }, [open, src]);

  const handleDownload = useCallback(async () => {
    if (!safeSrc) return;
    setDownloading(true);
    try {
      const res = await fetch(safeSrc, { mode: 'cors' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = guessFileName(safeSrc, fileName);
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
    } catch {
      // Fallback: open in a new tab so the user can save it manually
      window.open(safeSrc, '_blank', 'noopener,noreferrer');
      toast({
        title: 'Download blocked by host',
        description: 'Opened the image in a new tab — long-press / right-click to save.',
      });
    } finally {
      setDownloading(false);
    }
  }, [safeSrc, fileName, toast]);

  if (!safeSrc) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-w-[100vw] sm:max-w-[95vw] w-screen h-screen sm:h-[95vh] p-0 bg-black/95 border-0 rounded-none sm:rounded-xl"
        onInteractOutside={() => onOpenChange(false)}
      >
        {/* Action bar */}
        <div className="absolute top-3 right-3 z-10 flex items-center gap-1.5">
          {!oneTime && (
            <>
              <Button
                size="icon"
                variant="secondary"
                className="h-9 w-9 rounded-full bg-background/80 backdrop-blur"
                onClick={handleDownload}
                disabled={downloading}
                aria-label="Download image"
              >
                {downloading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
              </Button>
              <a
                href={safeSrc}
                target="_blank"
                rel="noopener noreferrer"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-background/80 backdrop-blur text-foreground hover:bg-background"
                aria-label="Open in new tab"
              >
                <ExternalLink className="h-4 w-4" />
              </a>
            </>
          )}
          <Button
            size="icon"
            variant="secondary"
            className="h-9 w-9 rounded-full bg-background/80 backdrop-blur"
            onClick={() => onOpenChange(false)}
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        {oneTime && (
          <div className="absolute top-3 left-3 z-10 flex items-center gap-1.5 rounded-full bg-background/80 backdrop-blur px-3 py-1.5 text-xs font-medium">
            <Eye className="h-3.5 w-3.5" />
            View once
          </div>
        )}

        {/* Image */}
        <div className="flex h-full w-full items-center justify-center overflow-auto p-4">
          {!loaded && !errored && (
            <Loader2 className="h-8 w-8 animate-spin text-white/80" />
          )}
          {errored ? (
            <div className="text-center text-sm text-white/70">
              Image failed to load.
              <a
                href={safeSrc}
                target="_blank"
                rel="noopener noreferrer"
                className="ml-2 underline"
              >
                Open original
              </a>
            </div>
          ) : (
            <motion.img
              src={safeSrc}
              alt={alt}
              onLoad={() => setLoaded(true)}
              onError={() => setErrored(true)}
              onClick={() => setZoomed((z) => !z)}
              onContextMenu={(e) => { if (oneTime) e.preventDefault(); }}
              initial={{ opacity: 0 }}
              animate={{ opacity: loaded ? 1 : 0, scale: zoomed ? 2.5 : 1 }}
              transition={{ duration: 0.25, ease: 'easeOut' }}
              className={`max-h-[90vh] max-w-[95vw] select-none rounded-md object-contain ${zoomed ? 'cursor-zoom-out' : 'cursor-zoom-in'}`}
              draggable={false}
            />
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default ImageLightbox;