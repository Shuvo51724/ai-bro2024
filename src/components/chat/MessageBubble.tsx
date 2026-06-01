import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { cn } from '@/lib/utils';
import { safeFormat } from '@/lib/date-utils';
import { Check, CheckCheck, Reply, Trash2, Ban, Download, RotateCw, Play, Pause, Mic, Smile, Eye, EyeOff, Loader2, Pencil, X } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Sheet, SheetContent } from '@/components/ui/sheet';
import type { Database } from '@/integrations/supabase/types';
import MediaRenderer from './MediaRenderer';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import { extractUrls, sanitizeUrl } from '@/lib/media-utils';
import { downloadFile } from '@/lib/download-utils';
import { lazy, memo, Suspense, useState, useRef, useEffect, useCallback } from 'react';
import ReactionPicker from './ReactionPicker';
import MessageReactions from './MessageReactions';
import type { AggregatedReaction } from '@/hooks/useMessageReactions';
import { Textarea } from '@/components/ui/textarea';

const ImageLightbox = lazy(() => import('./ImageLightbox'));

type MessageStatus = Database['public']['Enums']['message_status'];

/** m:ss formatter shared with story / inline video previews. */
export const formatDuration = (sec: number): string => {
  if (!isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
};

export interface ChatMessage {
  id: string;
  content: string | null;
  sender_id: string;
  created_at: string;
  message_type: string;
  file_url: string | null;
  file_name: string | null;
  status: MessageStatus;
  reply_to: string | null;
  is_deleted: boolean;
  edited_at?: string | null;
  view_once_opened?: boolean | null;
  view_once_opened_at?: string | null;
  view_once_expires_at?: string | null;
}

interface SeenByUser {
  user_id: string;
  username: string;
  avatar_url: string | null;
}

interface MessageBubbleProps {
  msg: ChatMessage;
  isMine: boolean;
  isGroup: boolean;
  senderName: string;
  replyMessage?: ChatMessage | null;
  seenBy?: SeenByUser[];
  onReply: (msg: ChatMessage) => void;
  onUnsend: (msgId: string) => void;
  onDeleteForMe: (msgId: string) => void;
  onScrollToMessage?: (msgId: string) => void;
  userId?: string;
  mentionedUsernames?: string[];
  reactions?: AggregatedReaction[];
  onToggleReaction?: (emoji: string) => void;
  /** When true, plays the entry animation. Older bubbles skip it for perf. */
  animate?: boolean;
  /** True if any non-self recipient is currently online (drives WhatsApp-style ticks). */
  recipientOnline?: boolean;
}

/**
 * Render mentions (@username) in primary color and autolink raw URLs.
 * Plain strings remain plain so wrapping/CSS still works on long lines.
 */
const renderMessageContent = (text: string, mentionedUsernames: string[]) => {
  const urls = new Set(extractUrls(text));
  const mentionRegex = mentionedUsernames.length
    ? new RegExp(`(@(?:${mentionedUsernames.join('|')}))`, 'gi')
    : null;

  // Tokenize on URLs first (so we don't mangle them with the mention regex), then on mentions.
  const tokenize = (input: string): React.ReactNode[] => {
    if (!urls.size) return splitMentions(input);
    const out: React.ReactNode[] = [];
    // Build a regex that matches any of the URLs found in the text (escaped)
    const urlPattern = new RegExp(
      Array.from(urls)
        .map(u => u.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
        .join('|'),
      'g'
    );
    let lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = urlPattern.exec(input)) !== null) {
      if (match.index > lastIndex) out.push(...splitMentions(input.slice(lastIndex, match.index)));
      const safe = sanitizeUrl(match[0]);
      if (safe) {
        out.push(
          <a
            key={`url-${match.index}`}
            href={safe}
            target="_blank"
            rel="noopener noreferrer"
            className="underline break-all [overflow-wrap:anywhere] hover:opacity-80"
          >
            {match[0]}
          </a>
        );
      } else {
        out.push(match[0]);
      }
      lastIndex = match.index + match[0].length;
    }
    if (lastIndex < input.length) out.push(...splitMentions(input.slice(lastIndex)));
    return out;
  };

  const splitMentions = (input: string): React.ReactNode[] => {
    if (!mentionRegex) return [input];
    const parts = input.split(mentionRegex);
    return parts.map((part, i) =>
      mentionRegex.test(part) ? (
        <span key={`m-${i}`} className="font-semibold text-primary">{part}</span>
      ) : (
        part
      )
    );
  };

  return tokenize(text);
};

const MessageBubble = ({
  msg, isMine, isGroup, senderName, replyMessage, seenBy, recipientOnline,
  onReply, onUnsend, onDeleteForMe, onScrollToMessage, userId, mentionedUsernames = [],
  reactions = [], onToggleReaction, animate = false,
}: MessageBubbleProps) => {
  const [imgLightboxOpen, setImgLightboxOpen] = useState(false);
  const [imgLoaded, setImgLoaded] = useState(false);
  const [imgErrored, setImgErrored] = useState(false);
  const [videoDuration, setVideoDuration] = useState<number | null>(null);
  const [videoErrored, setVideoErrored] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [actionSheetOpen, setActionSheetOpen] = useState(false);
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressFired = useRef(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editText, setEditText] = useState(msg.content || '');

  // Swipe-to-reply (touch only)
  const swipeWrapRef = useRef<HTMLDivElement | null>(null);
  const swipeStart = useRef<{ x: number; y: number; active: boolean } | null>(null);
  const swipeRaf = useRef<number | null>(null);
  const lastDragX = useRef(0);
  const [showSwipeHint, setShowSwipeHint] = useState(false);
  const SWIPE_TRIGGER = 64;

  const resetSwipe = useCallback((animated: boolean) => {
    const el = swipeWrapRef.current;
    if (el) {
      el.style.transition = animated ? 'transform 180ms ease-out' : '';
      el.style.transform = '';
    }
    lastDragX.current = 0;
    setShowSwipeHint(false);
    swipeStart.current = null;
  }, []);

  const { toast } = useToast();

  const canEdit = isMine && msg.message_type === 'text' && !msg.is_deleted;

  const saveEdit = async () => {
    const trimmed = editText.trim();
    if (!trimmed) return;
    if (trimmed === (msg.content || '')) { setIsEditing(false); return; }
    const { error } = await supabase.from('messages')
      .update({ content: trimmed, edited_at: new Date().toISOString() })
      .eq('id', msg.id);
    if (error) { toast({ title: 'Could not edit', description: error.message, variant: 'destructive' }); return; }
    setIsEditing(false);
  };
  const [voOpening, setVoOpening] = useState(false);
  const [voUrl, setVoUrl] = useState<string | null>(null);
  const [voLightboxOpen, setVoLightboxOpen] = useState(false);
  const [voOpenedLocal, setVoOpenedLocal] = useState(false);

  const startLongPress = () => {
    longPressFired.current = false;
    if (longPressTimer.current) clearTimeout(longPressTimer.current);
    longPressTimer.current = setTimeout(() => {
      longPressFired.current = true;
      setActionSheetOpen(true);
    }, 500);
  };
  const cancelLongPress = () => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };

  // Audio player state
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [audioPlaying, setAudioPlaying] = useState(false);
  const [audioTime, setAudioTime] = useState(0);
  const [audioDuration, setAudioDuration] = useState<number>(() => {
    // Try to extract duration from filename "voice-<n>s.webm"
    const m = msg.file_name?.match(/voice-(\d+)s/);
    return m ? parseInt(m[1], 10) : 0;
  });

  useEffect(() => {
    const a = audioRef.current;
    if (!a) return;
    const onTime = () => setAudioTime(a.currentTime || 0);
    const onMeta = () => {
      if (isFinite(a.duration) && a.duration > 0) setAudioDuration(a.duration);
    };
    const onEnd = () => { setAudioPlaying(false); setAudioTime(0); };
    a.addEventListener('timeupdate', onTime);
    a.addEventListener('loadedmetadata', onMeta);
    a.addEventListener('durationchange', onMeta);
    a.addEventListener('ended', onEnd);
    return () => {
      a.removeEventListener('timeupdate', onTime);
      a.removeEventListener('loadedmetadata', onMeta);
      a.removeEventListener('durationchange', onMeta);
      a.removeEventListener('ended', onEnd);
    };
  }, [msg.file_url]);

  const toggleAudio = () => {
    const a = audioRef.current;
    if (!a) return;
    if (audioPlaying) { a.pause(); setAudioPlaying(false); }
    else { a.play().then(() => setAudioPlaying(true)).catch(() => {}); }
  };

  const seekAudio = (e: React.MouseEvent<HTMLDivElement>) => {
    const a = audioRef.current;
    if (!a || !audioDuration) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    a.currentTime = pct * audioDuration;
    setAudioTime(a.currentTime);
  };

  const retryMedia = () => {
    setImgErrored(false);
    setVideoErrored(false);
    setImgLoaded(false);
    setRetryKey((k) => k + 1);
  };

  const cacheBust = (url: string) => (retryKey ? `${url}${url.includes('?') ? '&' : '?'}t=${retryKey}` : url);

  const renderStatus = () => {
    if (msg.sender_id !== userId) return null;
    // Seen → handled by Messenger-style avatars below; hide the tick to avoid duplication.
    if (seenBy && seenBy.length > 0) return null;
    // Online recipient → double grey check (delivered).
    if (recipientOnline) {
      return <CheckCheck className="h-3 w-3 text-muted-foreground" />;
    }
    // Offline recipient → single grey check (sent).
    return <Check className="h-3 w-3 text-muted-foreground" />;
  };

  if (msg.is_deleted) {
    return (
      <Wrapper animate={animate} className={cn('flex w-full min-w-0', isMine ? 'justify-end' : 'justify-start')}>
        <div className="max-w-[85%] sm:max-w-[70%] min-w-0 w-fit rounded-2xl px-3.5 sm:px-4 py-2.5 text-[15px] sm:text-sm bg-muted/50 italic text-muted-foreground rounded-br-md">
          <p className="flex items-center gap-1.5 break-words [overflow-wrap:anywhere]">
            <Ban className="h-3.5 w-3.5" />
            This message was removed
          </p>
          <span className="text-[10px] opacity-70 block text-right mt-1">
            {safeFormat(msg.created_at, 'HH:mm')}
          </span>
        </div>
      </Wrapper>
    );
  }

  // View-once image — separate render path (self-contained card).
  if (msg.message_type === 'view_once_image') {
    const opened = !!msg.view_once_opened || voOpenedLocal;
    const expired = !!msg.view_once_expires_at && new Date(msg.view_once_expires_at).getTime() < Date.now() && !opened;
    const canOpen = !isMine && !opened && !expired;

    let label = 'Photo · View once';
    if (opened) label = isMine ? 'Opened' : 'Opened';
    else if (expired) label = 'Expired';
    else if (isMine) label = 'You sent · View once';

    const handleOpen = async () => {
      if (!canOpen || voOpening) return;
      setVoOpening(true);
      const { data, error } = await supabase.rpc('open_view_once_message', { _message_id: msg.id });
      setVoOpening(false);
      if (error) {
        toast({ title: 'Could not open', description: error.message, variant: 'destructive' });
        return;
      }
      const url = (data as any)?.file_url as string | undefined;
      if (!url) {
        toast({ title: 'Image unavailable', variant: 'destructive' });
        setVoOpenedLocal(true);
        return;
      }
      setVoUrl(url);
      setVoLightboxOpen(true);
    };

    return (
      <>
        <Wrapper animate={animate} className={cn('flex w-full min-w-0', isMine ? 'justify-end' : 'justify-start')}>
          <button
            type="button"
            disabled={!canOpen}
            onClick={handleOpen}
            className={cn(
              'max-w-[85%] sm:max-w-[70%] min-w-0 w-fit rounded-2xl px-4 py-3 text-[14px] sm:text-sm flex items-center gap-3 transition-all',
              isMine
                ? 'bg-primary/15 text-foreground rounded-br-md'
                : 'bg-secondary/70 text-foreground rounded-bl-md',
              canOpen ? 'hover:bg-primary/20 cursor-pointer active:scale-[0.98]' : 'cursor-default opacity-80',
            )}
            aria-label={canOpen ? 'Open view-once photo' : label}
          >
            <span className={cn(
              'flex h-9 w-9 shrink-0 items-center justify-center rounded-full',
              opened || expired ? 'bg-muted text-muted-foreground' : 'bg-primary/25 text-primary',
            )}>
              {voOpening ? <Loader2 className="h-4 w-4 animate-spin" />
                : opened || expired ? <EyeOff className="h-4 w-4" />
                : <Eye className="h-4 w-4" />}
            </span>
            <span className="flex flex-col items-start min-w-0">
              <span className="font-medium">{label}</span>
              <span className="text-[10px] opacity-70">
                {canOpen ? 'Tap to view once' : safeFormat(msg.created_at, 'HH:mm')}
              </span>
            </span>
          </button>
        </Wrapper>
        {voUrl && voLightboxOpen && (
          <Suspense fallback={null}>
            <ImageLightbox
              src={voUrl}
              open={voLightboxOpen}
              onOpenChange={(o) => {
                setVoLightboxOpen(o);
                if (!o) {
                  setVoUrl(null);
                  setVoOpenedLocal(true);
                }
              }}
              oneTime
            />
          </Suspense>
        )}
      </>
    );
  }

  // Image-only messages get a "media card" treatment (no colored bubble).
  const isImageOnly =
    msg.message_type === 'image' && !!msg.file_url && !msg.content && !replyMessage;
  const isVideoOnly =
    msg.message_type === 'video' && !!msg.file_url && !msg.content && !replyMessage;
  const isMediaOnly = isImageOnly || isVideoOnly;

  return (
    <Wrapper id={`msg-${msg.id}`} animate={animate} className={cn('flex group/msg w-full min-w-0', isMine ? 'justify-end' : 'justify-start')}>
      {isGroup && !isMine && (
        <Avatar className="h-7 w-7 mr-2 mt-1 shrink-0">
          <AvatarFallback className="bg-secondary text-secondary-foreground text-[10px]">
            {senderName.charAt(0).toUpperCase()}
          </AvatarFallback>
        </Avatar>
      )}

      <div className="relative max-w-[85%] sm:max-w-[70%] min-w-0 w-fit">
        {/* Swipe-to-reply hint (mobile, behind bubble) */}
        <div
          aria-hidden
          className={cn(
            'sm:hidden pointer-events-none absolute top-1/2 -translate-y-1/2 -left-10 h-8 w-8 rounded-full bg-primary/15 text-primary flex items-center justify-center transition-opacity',
            showSwipeHint ? 'opacity-100' : 'opacity-0'
          )}
        >
          <Reply className="h-4 w-4" />
        </div>

        {/* Mobile 3-dot — always visible */}
        <button
          type="button"
          onClick={() => setActionSheetOpen(true)}
          className={cn(
            'sm:hidden absolute z-10 h-6 w-6 rounded-full bg-card/80 backdrop-blur border border-border shadow-sm flex items-center justify-center text-muted-foreground active:scale-90 transition-transform',
            isMine ? '-top-1 -left-1' : '-top-1 -right-1'
          )}
          aria-label="Message actions"
        >
          <span className="text-[11px] leading-none">⋯</span>
        </button>
        {/* Context menu — mobile: inside corner, sm+: outside the bubble */}
        <div className={cn(
          'absolute z-10 hidden sm:flex items-center gap-0.5 opacity-0 group-hover/msg:opacity-100 focus-within:opacity-100 transition-opacity',
          isMine
            ? 'sm:top-0 sm:-left-20'
            : 'sm:top-0 sm:-right-20'
        )}>
          {onToggleReaction && (
            <ReactionPicker
              open={pickerOpen}
              onOpenChange={setPickerOpen}
              onPick={(e) => onToggleReaction(e)}
              side="top"
              align={isMine ? 'end' : 'start'}
            >
              <button
                type="button"
                className="h-7 w-7 rounded-full bg-card/80 backdrop-blur flex items-center justify-center shadow-sm border border-border hover:bg-accent transition-colors"
                aria-label="Add reaction"
              >
                <Smile className="h-3.5 w-3.5" />
              </button>
            </ReactionPicker>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="h-7 w-7 rounded-full bg-card/80 backdrop-blur flex items-center justify-center shadow-sm border border-border hover:bg-accent transition-colors">
                <span className="text-xs">⋯</span>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align={isMine ? 'end' : 'start'} className="w-40">
              <DropdownMenuItem onClick={() => onReply(msg)}>
                <Reply className="h-3.5 w-3.5 mr-2" /> Reply
              </DropdownMenuItem>
              {canEdit && (
                <DropdownMenuItem onClick={() => { setEditText(msg.content || ''); setIsEditing(true); }}>
                  <Pencil className="h-3.5 w-3.5 mr-2" /> Edit
                </DropdownMenuItem>
              )}
              {isMine && (
                <DropdownMenuItem onClick={() => onUnsend(msg.id)} className="text-destructive">
                  <Ban className="h-3.5 w-3.5 mr-2" /> Unsend
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onClick={() => onDeleteForMe(msg.id)} className="text-destructive">
                <Trash2 className="h-3.5 w-3.5 mr-2" /> Delete for me
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <div
          ref={swipeWrapRef}
          style={{ touchAction: 'pan-y' }}
          className={cn(
            'rounded-2xl text-[15px] sm:text-sm leading-relaxed min-w-0 will-change-transform',
            isMediaOnly
              ? 'p-1 bg-card shadow-sm'
              : 'px-3.5 sm:px-4 py-2.5',
            !isMediaOnly && (isMine
              ? 'bg-chat-bubble-sent text-chat-bubble-sent-fg rounded-br-md'
              : 'bg-chat-bubble-received text-chat-bubble-received-fg rounded-bl-md')
          )}
          onPointerDown={(e) => {
            if (e.pointerType !== 'touch') return;
            if (onToggleReaction) startLongPress();
            if (msg.is_deleted || isEditing) return;
            swipeStart.current = { x: e.clientX, y: e.clientY, active: true };
          }}
          onPointerMove={(e) => {
            if (e.pointerType !== 'touch') return;
            if (longPressTimer.current && (Math.abs(e.movementX) > 4 || Math.abs(e.movementY) > 4)) cancelLongPress();
            const s = swipeStart.current;
            if (!s || !s.active) return;
            const dx = e.clientX - s.x;
            const dy = e.clientY - s.y;
            if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
              // user is scrolling — abandon swipe
              s.active = false;
              resetSwipe(true);
              return;
            }
            if (dx <= 0) {
              if (lastDragX.current !== 0) {
                lastDragX.current = 0;
                if (swipeWrapRef.current) swipeWrapRef.current.style.transform = '';
                setShowSwipeHint(false);
              }
              return;
            }
            const clamped = Math.min(dx, 100);
            lastDragX.current = clamped;
            if (swipeRaf.current == null) {
              swipeRaf.current = requestAnimationFrame(() => {
                swipeRaf.current = null;
                if (swipeWrapRef.current) {
                  swipeWrapRef.current.style.transition = '';
                  swipeWrapRef.current.style.transform = `translateX(${lastDragX.current}px)`;
                }
              });
            }
            const shouldShow = clamped > 24;
            if (shouldShow !== showSwipeHint) setShowSwipeHint(shouldShow);
          }}
          onPointerUp={(e) => {
            cancelLongPress();
            if (e.pointerType !== 'touch') return;
            const s = swipeStart.current;
            if (s && s.active && lastDragX.current >= SWIPE_TRIGGER) {
              onReply(msg);
            }
            resetSwipe(true);
          }}
          onPointerCancel={() => { cancelLongPress(); resetSwipe(true); }}
          onPointerLeave={() => { cancelLongPress(); }}
          onContextMenu={(e) => {
            if (longPressFired.current) e.preventDefault();
          }}
        >
          {isGroup && !isMine && !isMediaOnly && (
            <p className="text-[11px] font-semibold text-primary mb-0.5">{senderName}</p>
          )}

          {/* Reply preview */}
          {replyMessage && (
            <button
              onClick={() => onScrollToMessage?.(replyMessage.id)}
              className={cn(
                'w-full min-w-0 text-left rounded-lg px-3 py-1.5 mb-2 border-l-2 border-primary/60 text-[11px] leading-snug',
                isMine ? 'bg-black/10' : 'bg-white/10'
              )}
            >
              <p className="font-semibold text-primary/80 break-words [overflow-wrap:anywhere] line-clamp-1">
                {replyMessage.sender_id === userId ? 'You' : senderName}
              </p>
              <p className="opacity-80 break-words [overflow-wrap:anywhere] line-clamp-2">
                {replyMessage.is_deleted
                  ? 'This message was removed'
                  : replyMessage.message_type === 'view_once_image'
                    ? '👁 View once photo'
                    : (replyMessage.content || `📎 ${replyMessage.message_type}`)}
              </p>
            </button>
          )}

          {/* Uploaded image attachment — WhatsApp/Messenger style media card */}
          {msg.message_type === 'image' && msg.file_url && (
            <div className={cn('relative w-full max-w-[320px] sm:max-w-[420px] md:max-w-[460px]', isImageOnly ? '' : 'mb-1')}>
              <button
                type="button"
                onClick={() => setImgLightboxOpen(true)}
                className={cn(
                  'relative block w-full overflow-hidden bg-muted/40 shadow-md',
                  isImageOnly ? 'rounded-xl' : 'rounded-lg',
                )}
                aria-label="Open image"
              >
                {!imgLoaded && !imgErrored && (
                  <div className="aspect-[4/3] w-full animate-pulse bg-muted/60" aria-hidden="true" />
                )}
                {imgErrored ? (
                  <div className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-2 bg-muted px-3 text-center text-xs text-muted-foreground">
                    <span>Media unavailable</span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); retryMedia(); }}
                        className="inline-flex items-center gap-1 rounded-full bg-background/80 px-2.5 py-1 text-foreground hover:bg-background"
                      >
                        <RotateCw className="h-3 w-3" /> Retry
                      </button>
                      <a
                        href={sanitizeUrl(msg.file_url) || '#'}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="underline"
                        onClick={(e) => e.stopPropagation()}
                      >
                        Open original
                      </a>
                    </div>
                  </div>
                ) : (
                  <img
                    key={retryKey}
                    src={cacheBust(msg.file_url)}
                    alt={msg.file_name || 'Image'}
                    loading="lazy"
                    decoding="async"
                    onLoad={() => setImgLoaded(true)}
                    onError={() => setImgErrored(true)}
                    className={cn(
                      'block w-full h-auto max-h-[60vh] object-cover transition-opacity duration-300',
                      imgLoaded ? 'opacity-100' : 'absolute inset-0 opacity-0',
                      isImageOnly ? 'rounded-xl' : 'rounded-lg',
                    )}
                  />
                )}
              </button>

              {/* Overlay timestamp + status pill (WhatsApp style) */}
              {isImageOnly && (
                <div className="pointer-events-none absolute bottom-2 right-2 flex items-center gap-1 rounded-full bg-black/55 px-2 py-0.5 text-white">
                  <span className="text-[10px] leading-none">
                    {safeFormat(msg.created_at, 'HH:mm')}
                  </span>
                  <span className="[&_svg]:!text-white">{renderStatus()}</span>
                </div>
              )}

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (msg.file_url) downloadFile(msg.file_url, msg.file_name || 'image');
                }}
                className="absolute right-2 top-2 inline-flex h-7 w-7 items-center justify-center rounded-full bg-background/85 text-foreground backdrop-blur transition-opacity hover:bg-background sm:opacity-0 sm:group-hover/msg:opacity-100"
                aria-label="Download image"
              >
                <Download className="h-3.5 w-3.5" />
              </button>
              {imgLightboxOpen && (
                <Suspense fallback={null}>
                  <ImageLightbox
                    src={msg.file_url}
                    alt={msg.file_name || 'Image'}
                    fileName={msg.file_name || undefined}
                    open={imgLightboxOpen}
                    onOpenChange={setImgLightboxOpen}
                  />
                </Suspense>
              )}
            </div>
          )}

          {/* Uploaded video attachment — WhatsApp-style media card */}
          {msg.message_type === 'video' && msg.file_url && (
            <div className={cn('relative w-full max-w-[320px] sm:max-w-[420px] md:max-w-[460px]', isVideoOnly ? '' : 'mb-1')}>
              {videoErrored ? (
                <div className="flex aspect-video w-full flex-col items-center justify-center gap-2 rounded-xl bg-muted px-3 text-center text-xs text-muted-foreground">
                  <span>Video unavailable</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={retryMedia}
                      className="inline-flex items-center gap-1 rounded-full bg-background/80 px-2.5 py-1 text-foreground hover:bg-background"
                    >
                      <RotateCw className="h-3 w-3" /> Retry
                    </button>
                    <a
                      href={sanitizeUrl(msg.file_url) || '#'}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline"
                    >
                      Open original
                    </a>
                  </div>
                </div>
              ) : (
                <video
                  key={retryKey}
                  src={cacheBust(msg.file_url)}
                  controls
                  preload="metadata"
                  playsInline
                  onLoadedMetadata={(e) => setVideoDuration((e.target as HTMLVideoElement).duration)}
                  onError={() => setVideoErrored(true)}
                  className={cn(
                    'block w-full h-auto max-h-[60vh] bg-black shadow-md',
                    isVideoOnly ? 'rounded-xl' : 'rounded-lg',
                  )}
                />
              )}
              {videoDuration != null && !videoErrored && (
                <div className="pointer-events-none absolute bottom-2 left-2 rounded-full bg-black/60 px-2 py-0.5 text-[10px] leading-none text-white">
                  {formatDuration(videoDuration)}
                </div>
              )}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (msg.file_url) downloadFile(msg.file_url, msg.file_name || 'video.mp4');
                }}
                className="absolute right-2 top-2 inline-flex h-7 w-7 items-center justify-center rounded-full bg-background/85 text-foreground backdrop-blur transition-opacity hover:bg-background sm:opacity-0 sm:group-hover/msg:opacity-100"
                aria-label="Download video"
              >
                <Download className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Uploaded file attachment */}
          {msg.message_type === 'file' && msg.file_url && (
            <a
              href={sanitizeUrl(msg.file_url) || '#'}
              target="_blank"
              rel="noopener noreferrer"
              download={msg.file_name || true}
              className="underline text-xs break-all [overflow-wrap:anywhere]"
            >
              📎 {msg.file_name || 'File'}
            </a>
          )}

          {/* Voice message — custom audio player */}
          {msg.message_type === 'audio' && msg.file_url && (
            <div className="flex items-center gap-2.5 min-w-[180px] sm:min-w-[220px] max-w-[280px]">
              <audio ref={audioRef} src={sanitizeUrl(msg.file_url) || undefined} preload="metadata" />
              <button
                type="button"
                onClick={toggleAudio}
                className={cn(
                  'flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors',
                  isMine ? 'bg-white/20 hover:bg-white/30' : 'bg-primary text-primary-foreground hover:bg-primary/90'
                )}
                aria-label={audioPlaying ? 'Pause' : 'Play'}
              >
                {audioPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 ml-0.5" />}
              </button>
              <div className="flex-1 min-w-0 flex flex-col gap-1">
                <div
                  className={cn(
                    'h-1.5 rounded-full cursor-pointer relative overflow-hidden',
                    isMine ? 'bg-white/25' : 'bg-foreground/15'
                  )}
                  onClick={seekAudio}
                >
                  <div
                    className={cn('h-full rounded-full transition-[width]', isMine ? 'bg-white' : 'bg-primary')}
                    style={{ width: audioDuration ? `${(audioTime / audioDuration) * 100}%` : '0%' }}
                  />
                </div>
                <div className="flex items-center justify-between gap-1 text-[10px] opacity-80 tabular-nums">
                  <span className="flex items-center gap-1">
                    <Mic className="h-2.5 w-2.5" />
                    {formatDuration(audioPlaying || audioTime > 0 ? audioTime : audioDuration)}
                  </span>
                  <a
                    href={sanitizeUrl(msg.file_url) || '#'}
                    download={msg.file_name || 'voice.webm'}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="opacity-70 hover:opacity-100"
                    aria-label="Download voice message"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <Download className="h-3 w-3" />
                  </a>
                </div>
              </div>
            </div>
          )}

          {/* Text content with mentions + clickable URLs */}
          {msg.content && msg.message_type === 'text' && !isEditing && (
            <p className="whitespace-normal break-words [overflow-wrap:anywhere] [word-break:break-word]">
              {renderMessageContent(msg.content, mentionedUsernames)}
            </p>
          )}

          {isEditing && msg.message_type === 'text' && (
            <div className="flex flex-col gap-1.5 min-w-[220px]">
              <Textarea
                value={editText}
                onChange={(e) => setEditText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); saveEdit(); }
                  if (e.key === 'Escape') { setIsEditing(false); setEditText(msg.content || ''); }
                }}
                rows={2}
                autoFocus
                className="text-sm bg-background/90 text-foreground min-h-[60px]"
              />
              <div className="flex items-center justify-end gap-1">
                <button
                  type="button"
                  onClick={() => { setIsEditing(false); setEditText(msg.content || ''); }}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] hover:bg-black/10"
                >
                  <X className="h-3 w-3" /> Cancel
                </button>
                <button
                  type="button"
                  onClick={saveEdit}
                  className="inline-flex items-center gap-1 rounded-md bg-primary px-2 py-1 text-[11px] text-primary-foreground hover:opacity-90"
                >
                  <Check className="h-3 w-3" /> Save
                </button>
              </div>
            </div>
          )}

          {/* Smart media preview for any URL inside a text message */}
          {msg.message_type === 'text' && msg.content && (
            <div className="mt-1 w-full max-w-[280px] sm:max-w-[360px] min-w-0">
              <MediaRenderer text={msg.content} />
            </div>
          )}

          {/* Footer time/status — hidden when the image media card already shows it */}
          {!isMediaOnly && (
            <div className={cn('flex items-center gap-1 mt-1', isMine ? 'justify-end' : 'justify-start')}>
              <span className="text-[10px] opacity-70">
                {safeFormat(msg.created_at, 'HH:mm')}
                {msg.edited_at && <span className="ml-1 opacity-80">· edited</span>}
              </span>
              {renderStatus()}
            </div>
          )}
        </div>

        {/* Reaction chips */}
        {onToggleReaction && (
          <MessageReactions
            items={reactions}
            onToggle={(e) => onToggleReaction(e)}
            align={isMine ? 'end' : 'start'}
          />
        )}

        {/* Seen by avatars (Messenger style) */}
        {isMine && seenBy && seenBy.length > 0 && (
          <div className="flex justify-end -space-x-1 mt-1 pr-1">
            {seenBy.slice(0, 5).map(u => (
              <Avatar key={u.user_id} className="h-4 w-4 border border-card">
                <AvatarImage src={u.avatar_url || ''} />
                <AvatarFallback className="text-[6px] bg-secondary">
                  {u.username.charAt(0).toUpperCase()}
                </AvatarFallback>
              </Avatar>
            ))}
            {seenBy.length > 5 && (
              <span className="text-[9px] text-muted-foreground ml-1">+{seenBy.length - 5}</span>
            )}
          </div>
        )}
      </div>

      {/* Mobile action sheet — opens on long-press */}
      <Sheet open={actionSheetOpen} onOpenChange={setActionSheetOpen}>
        <SheetContent
          side="bottom"
          className="sm:hidden rounded-t-2xl p-0 pb-[env(safe-area-inset-bottom)] max-h-[85vh] overflow-y-auto"
        >
          {/* Grab handle */}
          <div className="flex justify-center pt-2.5 pb-1">
            <div className="h-1.5 w-10 rounded-full bg-muted-foreground/30" />
          </div>

          {onToggleReaction && (
            <div className="px-3 pt-2 pb-3 border-b border-border">
              <div className="flex items-center gap-1 overflow-x-auto scrollbar-thin rounded-full bg-secondary/60 px-2 py-1.5">
                {['❤️', '😂', '😮', '😢', '👍', '🙏'].map((e) => (
                  <button
                    key={e}
                    type="button"
                    className="text-2xl h-11 w-11 shrink-0 rounded-full hover:bg-accent active:scale-90 transition-transform flex items-center justify-center"
                    onClick={() => { onToggleReaction(e); setActionSheetOpen(false); }}
                    aria-label={`React with ${e}`}
                  >
                    {e}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-col py-2">
            <button
              type="button"
              className="flex items-center gap-4 px-5 min-h-14 text-base hover:bg-accent active:bg-accent text-left"
              onClick={() => { onReply(msg); setActionSheetOpen(false); }}
            >
              <span className="h-9 w-9 shrink-0 rounded-full bg-secondary flex items-center justify-center">
                <Reply className="h-4 w-4" />
              </span>
              Reply
            </button>
            {canEdit && (
              <button
                type="button"
                className="flex items-center gap-4 px-5 min-h-14 text-base hover:bg-accent active:bg-accent text-left"
                onClick={() => { setEditText(msg.content || ''); setIsEditing(true); setActionSheetOpen(false); }}
              >
                <span className="h-9 w-9 shrink-0 rounded-full bg-secondary flex items-center justify-center">
                  <Pencil className="h-4 w-4" />
                </span>
                Edit
              </button>
            )}

            {(isMine || true) && <div className="my-1 mx-5 border-t border-border" />}

            {isMine && (
              <button
                type="button"
                className="flex items-center gap-4 px-5 min-h-14 text-base hover:bg-destructive/10 active:bg-destructive/10 text-left text-destructive"
                onClick={() => { onUnsend(msg.id); setActionSheetOpen(false); }}
              >
                <span className="h-9 w-9 shrink-0 rounded-full bg-destructive/10 flex items-center justify-center">
                  <Ban className="h-4 w-4" />
                </span>
                Unsend
              </button>
            )}
            <button
              type="button"
              className="flex items-center gap-4 px-5 min-h-14 text-base hover:bg-destructive/10 active:bg-destructive/10 text-left text-destructive"
              onClick={() => { onDeleteForMe(msg.id); setActionSheetOpen(false); }}
            >
              <span className="h-9 w-9 shrink-0 rounded-full bg-destructive/10 flex items-center justify-center">
                <Trash2 className="h-4 w-4" />
              </span>
              Delete for me
            </button>
          </div>
        </SheetContent>
      </Sheet>
    </Wrapper>
  );
};

/** Lightweight wrapper: CSS handles tiny entry motion without loading animation libs. */
const Wrapper = ({
  animate,
  className,
  id,
  children,
}: {
  animate: boolean;
  className?: string;
  id?: string;
  children: React.ReactNode;
}) => {
  return <div id={id} className={cn(className, animate && 'animate-in fade-in-0 slide-in-from-bottom-2 duration-150')}>{children}</div>;
};

export default memo(MessageBubble);
