import { lazy, Suspense, useMemo, useState } from 'react';
import { ExternalLink, Play } from 'lucide-react';
import {
  detectEmbed,
  extractUrls,
  isDirectImageUrl,
  isDirectVideoUrl,
  sanitizeUrl,
  type MediaEmbed as MediaEmbedInfo,
} from '@/lib/media-utils';
import LazyImage from '@/components/ui/LazyImage';
import MediaEmbed from './MediaEmbed';
import { formatDuration } from './MessageBubble';

const ImageLightbox = lazy(() => import('./ImageLightbox'));

interface MediaRendererProps {
  /** Free-form text from a chat message; URLs are auto-detected. */
  text: string;
}

const hostOf = (raw: string) => {
  try { return new URL(raw).hostname.replace(/^www\./, ''); } catch { return raw; }
};

/**
 * Inline media preview for the first relevant URL inside a chat message:
 *  - direct video / image URL → native player or lightbox-enabled image
 *  - YouTube / Vimeo → iframe via MediaEmbed
 *  - Facebook / Instagram / TikTok / X / generic → tappable link card
 * Always uses target="_blank" rel="noopener noreferrer" for safety.
 */
const MediaRenderer = ({ text }: MediaRendererProps) => {
  const [videoErrored, setVideoErrored] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [videoDuration, setVideoDuration] = useState<number | null>(null);

  const candidate = useMemo(() => {
    const urls = extractUrls(text);
    for (const raw of urls) {
      const safe = sanitizeUrl(raw);
      if (!safe) continue;
      if (isDirectVideoUrl(safe)) return { kind: 'video' as const, url: safe };
      if (isDirectImageUrl(safe)) return { kind: 'image' as const, url: safe };
      const embed = detectEmbed(safe);
      if (embed) return { kind: 'embed' as const, embed };
      // First generic URL becomes a link card if nothing richer is found later
    }
    // Fallback: first plain URL → generic link card
    for (const raw of urls) {
      const safe = sanitizeUrl(raw);
      if (safe) return { kind: 'link' as const, url: safe };
    }
    return null;
  }, [text]);

  if (!candidate) return null;

  if (candidate.kind === 'video' && !videoErrored) {
    return (
      <div className="relative mt-1 w-full">
        <video
          src={candidate.url}
          controls
          playsInline
          preload="metadata"
          onLoadedMetadata={(e) => setVideoDuration((e.target as HTMLVideoElement).duration)}
          onError={() => setVideoErrored(true)}
          className="w-full max-w-full rounded-lg bg-black max-h-[420px]"
        />
        {videoDuration != null && (
          <div className="pointer-events-none absolute bottom-2 left-2 rounded-full bg-black/60 px-2 py-0.5 text-[10px] leading-none text-white">
            {formatDuration(videoDuration)}
          </div>
        )}
      </div>
    );
  }

  if (candidate.kind === 'image') {
    return (
      <>
        <button
          type="button"
          onClick={() => setLightboxOpen(true)}
          className="mt-1 block w-full overflow-hidden rounded-lg bg-black/5"
          aria-label="Open image"
        >
          <LazyImage
            src={candidate.url}
            alt="shared image"
            wrapperClassName="rounded-lg max-w-full max-h-[420px]"
            className="object-contain max-h-[420px]"
            sizes="(max-width: 640px) 80vw, 360px"
          />
        </button>
        {lightboxOpen && (
          <Suspense fallback={null}>
            <ImageLightbox
              src={candidate.url}
              open={lightboxOpen}
              onOpenChange={setLightboxOpen}
            />
          </Suspense>
        )}
      </>
    );
  }

  if (candidate.kind === 'embed') {
    // YouTube / Vimeo render inline; FB/IG/TikTok/X embeds without iframeSrc fall through to a link card
    if (candidate.embed.iframeSrc) {
      return (
        <div className="mt-1 w-full">
          <MediaEmbed embed={candidate.embed} />
        </div>
      );
    }
    return <div className="w-full"><LinkCard embed={candidate.embed} /></div>;
  }

  // Fallback: any sanitized URL → minimal link card
  return <div className="w-full"><LinkCard genericUrl={candidate.url} /></div>;
};

export default MediaRenderer;

/* ---------- Internal: rich link/preview card ---------- */

interface LinkCardProps {
  embed?: MediaEmbedInfo;
  genericUrl?: string;
}

const LinkCard = ({ embed, genericUrl }: LinkCardProps) => {
  const url = embed?.url || genericUrl || '';
  const safe = sanitizeUrl(url);
  if (!safe) return null;
  const host = hostOf(safe);
  const favicon = `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=64`;
  const label = embed?.label || host;
  const thumb = embed?.thumbnailUrl;
  const isVideoLike = embed?.kind === 'facebook' || embed?.kind === 'tiktok' || embed?.kind === 'instagram';
  const ctaLabel = (() => {
    switch (embed?.kind) {
      case 'facebook': return 'Open in Facebook';
      case 'instagram': return 'Open in Instagram';
      case 'tiktok': return 'Open in TikTok';
      case 'twitter': return 'Open in X';
      default: return 'Open link';
    }
  })();

  return (
    <a
      href={safe}
      target="_blank"
      rel="noopener noreferrer"
      className="mt-1 flex w-full max-w-full flex-col gap-2 overflow-hidden rounded-xl border border-border bg-secondary/30 p-2.5 text-left transition-colors hover:bg-secondary/50"
    >
      {thumb && (
        <div className="relative w-full overflow-hidden rounded-lg bg-black/10" style={{ aspectRatio: '16 / 9' }}>
          <img
            src={thumb}
            alt=""
            loading="lazy"
            decoding="async"
            className="absolute inset-0 h-full w-full object-cover"
          />
          {isVideoLike && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/20">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-background/80">
                <Play className="h-4 w-4 text-foreground" />
              </div>
            </div>
          )}
        </div>
      )}
      <div className="flex items-center gap-2 min-w-0">
        <img
          src={favicon}
          alt=""
          loading="lazy"
          decoding="async"
          className="h-5 w-5 shrink-0 rounded-sm"
          onError={(e) => { (e.currentTarget as HTMLImageElement).style.visibility = 'hidden'; }}
        />
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-medium text-foreground">{label}</p>
          <p className="truncate text-[11px] text-muted-foreground">{host}</p>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground">
          <ExternalLink className="h-3 w-3" />
          <span className="hidden sm:inline">{ctaLabel}</span>
          <span className="sm:hidden">Open</span>
        </span>
      </div>
    </a>
  );
};