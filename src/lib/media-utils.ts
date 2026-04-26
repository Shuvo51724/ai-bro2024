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
  /** optional thumbnail image url (e.g. YouTube hqdefault) */
  thumbnailUrl?: string;
}

const URL_REGEX = /(https?:\/\/[^\s<>"')]+)/gi;

const VIDEO_EXT_REGEX = /\.(mp4|webm|mov|m4v|ogv)(\?|#|$)/i;
const IMAGE_EXT_REGEX = /\.(jpe?g|png|gif|webp|avif|bmp)(\?|#|$)/i;

/** Extract all http/https URLs found in a text message. */
export const extractUrls = (text: string): string[] => {
  const matches = text.match(URL_REGEX);
  return matches ? Array.from(new Set(matches)) : [];
};

/** True if the URL points directly to a playable video file. */
export const isDirectVideoUrl = (rawUrl: string): boolean => {
  try {
    const u = new URL(rawUrl);
    return VIDEO_EXT_REGEX.test(u.pathname);
  } catch {
    return false;
  }
};

/** True if the URL points directly to an image file. */
export const isDirectImageUrl = (rawUrl: string): boolean => {
  try {
    const u = new URL(rawUrl);
    return IMAGE_EXT_REGEX.test(u.pathname);
  } catch {
    return false;
  }
};

/**
 * Allow only safe URL schemes for href attributes.
 * Returns the cleaned URL or null when the scheme isn't allowed.
 */
export const sanitizeUrl = (raw: string | null | undefined): string | null => {
  if (!raw) return null;
  const trimmed = raw.trim();
  try {
    const u = new URL(trimmed, window.location.origin);
    if (['http:', 'https:', 'mailto:'].includes(u.protocol)) return u.toString();
    return null;
  } catch {
    return null;
  }
};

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
      thumbnailUrl: `https://i.ytimg.com/vi/${yt}/hqdefault.jpg`,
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

  // Facebook (video, watch, posts, reels) – do NOT iframe; FB blocks third-party embeds.
  // Render as a clickable card so the link opens reliably in the user's browser/app.
  if (host === 'facebook.com' || host === 'm.facebook.com' || host === 'fb.watch') {
    const isReel = /\/reels?\//i.test(url.pathname) || /\/share\/r\//i.test(url.pathname);
    return {
      kind: 'facebook',
      url: rawUrl,
      label: isReel ? 'Facebook Reel' : 'Facebook video',
    };
  }

  // Instagram (reels / posts) – no public iframe API; show link card
  if (host === 'instagram.com') {
    const isReel = /\/reels?\//i.test(url.pathname);
    return { kind: 'instagram', url: rawUrl, label: isReel ? 'Instagram Reel' : 'Instagram post' };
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