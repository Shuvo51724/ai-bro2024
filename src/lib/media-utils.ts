/**
 * Detect supported social/video links in chat text and return embed info.
 * Supports: YouTube, Vimeo, Facebook (video/posts), Instagram, TikTok, Twitter/X.
 */

export type EmbedKind =
  | 'youtube'
  | 'vimeo'
  | 'facebook'
  | 'instagram'
  | 'tiktok'
  | 'twitter';

export interface MediaEmbed {
  kind: EmbedKind;
  /** iframe src if the platform supports inline embedding without auth */
  iframeSrc?: string;
  /** original url, always present so we can render a fallback link card */
  url: string;
  /** suggested aspect ratio width/height */
  aspectRatio?: number;
  /** human-readable label for fallback cards */
  label: string;
}

const URL_REGEX = /(https?:\/\/[^\s<>"']+)/gi;

const youtubeId = (url: URL): string | null => {
  const host = url.hostname.replace(/^www\./, '');
  if (host === 'youtu.be') return url.pathname.slice(1).split('/')[0] || null;
  if (host.endsWith('youtube.com') || host === 'm.youtube.com') {
    if (url.pathname === '/watch') return url.searchParams.get('v');
    const m = url.pathname.match(/^\/(shorts|embed|live)\/([\w-]+)/);
    if (m) return m[2];
  }
  return null;
};

const vimeoId = (url: URL): string | null => {
  if (!url.hostname.replace(/^www\./, '').endsWith('vimeo.com')) return null;
  const m = url.pathname.match(/\/(\d+)/);
  return m ? m[1] : null;
};

export const detectEmbed = (rawUrl: string): MediaEmbed | null => {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^www\./, '');

  // YouTube
  const yt = youtubeId(url);
  if (yt) {
    return {
      kind: 'youtube',
      iframeSrc: `https://www.youtube.com/embed/${yt}`,
      url: rawUrl,
      aspectRatio: 16 / 9,
      label: 'YouTube video',
    };
  }

  // Vimeo
  const vm = vimeoId(url);
  if (vm) {
    return {
      kind: 'vimeo',
      iframeSrc: `https://player.vimeo.com/video/${vm}`,
      url: rawUrl,
      aspectRatio: 16 / 9,
      label: 'Vimeo video',
    };
  }

  // Facebook (video, watch, posts, reels)
  if (host === 'facebook.com' || host === 'm.facebook.com' || host === 'fb.watch') {
    return {
      kind: 'facebook',
      iframeSrc: `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(
        rawUrl
      )}&show_text=false`,
      url: rawUrl,
      aspectRatio: 16 / 9,
      label: 'Facebook video',
    };
  }

  // Instagram (reels / posts) – no public iframe API; show link card
  if (host === 'instagram.com') {
    return { kind: 'instagram', url: rawUrl, label: 'Instagram post' };
  }

  // TikTok – no inline iframe without their JS embed; show link card
  if (host === 'tiktok.com' || host === 'vm.tiktok.com') {
    return { kind: 'tiktok', url: rawUrl, label: 'TikTok video' };
  }

  // Twitter / X – show link card
  if (host === 'twitter.com' || host === 'x.com') {
    return { kind: 'twitter', url: rawUrl, label: 'X / Twitter post' };
  }

  return null;
};

/** Find the first embeddable URL inside a text message. */
export const findFirstEmbed = (text: string): MediaEmbed | null => {
  const urls = text.match(URL_REGEX);
  if (!urls) return null;
  for (const u of urls) {
    const e = detectEmbed(u);
    if (e) return e;
  }
  return null;
};