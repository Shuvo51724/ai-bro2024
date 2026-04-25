import { useState } from 'react';
import { ExternalLink, Play } from 'lucide-react';
import type { MediaEmbed as MediaEmbedInfo } from '@/lib/media-utils';

interface Props {
  embed: MediaEmbedInfo;
}

/**
 * Renders an inline preview for supported social/video links.
 * - YouTube / Vimeo / Facebook: iframe player (lazy-loaded on click for FB to avoid heavy SDKs)
 * - Instagram / TikTok / X: link card fallback (their embeds require platform JS / login)
 */
const MediaEmbed = ({ embed }: Props) => {
  const [activated, setActivated] = useState(embed.kind === 'youtube' || embed.kind === 'vimeo');

  if (embed.iframeSrc && activated) {
    return (
      <div
        className="relative w-full overflow-hidden rounded-xl bg-black/5 dark:bg-white/5"
        style={{ aspectRatio: embed.aspectRatio || 16 / 9 }}
      >
        <iframe
          src={embed.iframeSrc}
          title={embed.label}
          loading="lazy"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
          className="absolute inset-0 h-full w-full border-0"
        />
      </div>
    );
  }

  // Click-to-load card for heavier embeds (Facebook) and link-only fallbacks
  if (embed.iframeSrc && !activated) {
    return (
      <button
        type="button"
        onClick={() => setActivated(true)}
        className="group relative flex w-full items-center gap-3 overflow-hidden rounded-xl border border-border bg-secondary/30 p-3 text-left transition-colors hover:bg-secondary/50"
      >
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-primary/10">
          <Play className="h-5 w-5 text-primary" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-foreground">{embed.label}</p>
          <p className="truncate text-[11px] text-muted-foreground">{embed.url}</p>
        </div>
      </button>
    );
  }

  // Pure link card (Instagram, TikTok, X)
  return (
    <a
      href={embed.url}
      target="_blank"
      rel="noreferrer"
      className="flex w-full items-center gap-3 rounded-xl border border-border bg-secondary/30 p-3 transition-colors hover:bg-secondary/50"
    >
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10">
        <ExternalLink className="h-4 w-4 text-primary" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-medium text-foreground">{embed.label}</p>
        <p className="truncate text-[11px] text-muted-foreground">{embed.url}</p>
      </div>
    </a>
  );
};

export default MediaEmbed;