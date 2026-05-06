import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Send, Paperclip, X, Reply, Mic, Eye, Image as ImageIcon } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { relationshipThemeClass, relationshipEmojis, relationshipSmartReplies, chatBackgroundDecor } from '@/lib/relationship-themes';
import { compressImage } from '@/lib/image-utils';
import { uploadWithProgress } from '@/lib/upload-utils';
import { Progress } from '@/components/ui/progress';
import ChatHeader from './ChatHeader';
import MessageBubble, { type ChatMessage } from './MessageBubble';
import MentionAutocomplete from './MentionAutocomplete';
import ViewProfileDialog from './ViewProfileDialog';
import VoiceRecorder from './VoiceRecorder';
import type { Tables, Database } from '@/integrations/supabase/types';
import { useToast } from '@/hooks/use-toast';
import { useMessageReactions } from '@/hooks/useMessageReactions';
import { logDebug } from '@/lib/debug-bus';
import { safeFormat } from '@/lib/date-utils';
import { useSeenBatcher } from '@/hooks/useSeenBatcher';
import { useOnlineUsers } from '@/lib/online-presence';

type RelationshipType = Database['public']['Enums']['relationship_type'];

const VALID_RELATIONSHIPS: RelationshipType[] = [
  'friend', 'best_friend', 'brother', 'sister', 'girlfriend', 'boyfriend', 'husband', 'wife',
];
const isValidRelationship = (v: string | null): v is RelationshipType =>
  !!v && (VALID_RELATIONSHIPS as string[]).includes(v);

interface ChatViewProps {
  conversationId: string;
  onBack?: () => void;
}

interface ParticipantProfile {
  user_id: string;
  username: string;
  avatar_url: string | null;
  is_online: boolean | null;
  last_seen: string | null;
}

interface SeenRecord {
  message_id: string;
  user_id: string;
}

const ChatView = ({ conversationId, onBack }: ChatViewProps) => {
  const { user } = useAuth();
  const { toast } = useToast();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [bootstrapping, setBootstrapping] = useState(true);
  const [bootstrapError, setBootstrapError] = useState<string | null>(null);
  const [deletedForMe, setDeletedForMe] = useState<Set<string>>(new Set());
  const [seenRecords, setSeenRecords] = useState<SeenRecord[]>([]);
  // Keep a ref of all known message IDs in this conversation so listeners can
  // re-mark them as seen on focus / visibilitychange without stale closures.
  const knownMessageIdsRef = useRef<Set<string>>(new Set());
  const seenAuthWarnedRef = useRef(false);
  const [newMessage, setNewMessage] = useState('');
  const [cursorPos, setCursorPos] = useState(0);
  const [showMentions, setShowMentions] = useState(false);
  const [otherUser, setOtherUser] = useState<Tables<'profiles'> | null>(null);
  const [relationship, setRelationship] = useState<RelationshipType | null>(null);
  const [isTyping, setIsTyping] = useState(false);
  const [showRelSettings, setShowRelSettings] = useState(false);
  const [isGroup, setIsGroup] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [participants, setParticipants] = useState<ParticipantProfile[]>([]);
  const [showProfile, setShowProfile] = useState(false);
  const [viewingProfile, setViewingProfile] = useState<Tables<'profiles'> | null>(null);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const typingTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const viewOnceInputRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const participantsRef = useRef<ParticipantProfile[]>([]);
  const lastTypingSentRef = useRef(0);
  const typingChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const messagesRef = useRef<ChatMessage[]>([]);
  useEffect(() => { messagesRef.current = messages; }, [messages]);
  const [uploadProgress, setUploadProgress] = useState<{ name: string; percent: number; index?: number; total?: number } | null>(null);
  const [recording, setRecording] = useState(false);
  // Files staged for sending — shown as thumbnails above the input.
  const [pendingFiles, setPendingFiles] = useState<{ id: string; file: File; previewUrl?: string }[]>([]);

  // Revoke object URLs on cleanup to avoid leaks.
  useEffect(() => {
    return () => {
      pendingFiles.forEach((p) => p.previewUrl && URL.revokeObjectURL(p.previewUrl));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const { reactionsByMessage, toggle: toggleReaction, trackMessageIds } =
    useMessageReactions(conversationId);

  // Keep reactions hook aware of the current message ids for realtime filtering.
  // Only re-track when the visible window actually changes (first/last/length),
  // not on every reaction or edit — this prevents resubscribing per message.
  const firstMsgId = messages[0]?.id;
  const lastMsgId = messages[messages.length - 1]?.id;
  useEffect(() => {
    trackMessageIds(messages.map((m) => m.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firstMsgId, lastMsgId, messages.length, trackMessageIds]);

  // Batched read-receipt writer — collapses many upserts into one network call.
  const markSeenBatched = useSeenBatcher();

  useEffect(() => { participantsRef.current = participants; }, [participants]);

  const scrollToBottom = useCallback((smooth = true) => {
    requestAnimationFrame(() => {
      scrollRef.current?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto' });
    });
  }, []);

  const scrollToMessage = useCallback((msgId: string) => {
    const el = document.getElementById(`msg-${msgId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.classList.add('ring-2', 'ring-primary/50', 'rounded-2xl');
      setTimeout(() => el.classList.remove('ring-2', 'ring-primary/50', 'rounded-2xl'), 2000);
    }
  }, []);

  const loadOlderMessages = useCallback(async () => {
    if (loadingOlder || !messages.length || !conversationId) return;
    setLoadingOlder(true);
    const oldest = messages[0];
    const { data, error } = await supabase
      .from('messages')
      .select('id, content, sender_id, created_at, message_type, file_url, file_name, status, reply_to, is_deleted, view_once_opened, view_once_opened_at, view_once_expires_at, edited_at')
      .eq('conversation_id', conversationId)
      .lt('created_at', oldest.created_at)
      .order('created_at', { ascending: false })
      .limit(50);
    setLoadingOlder(false);
    if (error) {
      toast({ title: 'Could not load older messages', description: error.message, variant: 'destructive' });
      return;
    }
    const older = ((data || []) as ChatMessage[]).slice().reverse();
    setMessages((prev) => [...older, ...prev]);
    setHasMore((data?.length || 0) === 50);
  }, [loadingOlder, messages, conversationId, toast]);

  // Thin wrapper kept for call-site compatibility — delegates to the batcher.
  const markSeen = useCallback((ids: string[]) => markSeenBatched(ids), [markSeenBatched]);

  useEffect(() => {
    if (!user || !conversationId) return;
    let cancelled = false;
    setBootstrapping(true);
    setBootstrapError(null);

    const fetchData = async () => {
      // Optimistic local-storage relationship hint (no flash to "Friend").
      try {
        // Only meaningful for direct chats; harmless otherwise.
        const hintKeyPrefix = `rel:${user.id}:`;
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (!k || !k.startsWith(hintKeyPrefix)) continue;
          // We can't yet know the partner id, so skip — set after bootstrap.
        }
      } catch {}

      const { data, error } = await supabase.rpc('get_chat_bootstrap' as any, {
        _conversation_id: conversationId,
      });
      if (cancelled) return;
      if (error || !data) {
        setBootstrapError(error?.message || 'Could not load this chat');
        setBootstrapping(false);
        return;
      }
      const payload = data as any;
      const convo = payload.conversation || {};
      const convIsGroup = convo.type === 'group';
      setIsGroup(convIsGroup);
      setGroupName(convo.name || 'Group Chat');

      const parts = (payload.participants || []) as ParticipantProfile[];
      setParticipants(parts);
      if (!convIsGroup && parts.length === 1) {
        setOtherUser(parts[0] as unknown as Tables<'profiles'>);
        const partnerId = parts[0].user_id;
        try {
          const hint = localStorage.getItem(`rel:${user.id}:${partnerId}`);
          if (isValidRelationship(hint)) setRelationship(hint);
        } catch {}
        const rel = payload.relationship as string | null;
        if (rel && isValidRelationship(rel)) {
          setRelationship(rel);
          try { localStorage.setItem(`rel:${user.id}:${partnerId}`, rel); } catch {}
        }
      }

      const msgs = ((payload.messages || []) as ChatMessage[]);
      setMessages(msgs);
      setHasMore(!!payload.has_more);
      knownMessageIdsRef.current = new Set(msgs.map((m) => m.id));

      const deleted = (payload.deleted_for_me || []) as string[];
      setDeletedForMe(new Set(deleted));

      const seen = (payload.seen_records || []) as SeenRecord[];
      setSeenRecords(seen);

      setBootstrapping(false);
      // Flush UI before scrolling so layout is final.
      requestAnimationFrame(() => scrollToBottom(false));

      // Mark unseen incoming messages as seen (awaited so we surface auth errors).
      const unseenIds = msgs
        .filter((m) => m.sender_id !== user.id)
        .map((m) => m.id);
      if (unseenIds.length) void markSeen(unseenIds);
    };

    fetchData();

    // Real-time messages
    const channel = supabase
      .channel(`chat-${conversationId}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'messages',
        filter: `conversation_id=eq.${conversationId}`,
      }, (payload) => {
        const msg = payload.new as ChatMessage;
        setMessages(prev => {
          // Dedup: if our optimistic insert (or prior realtime) already added it, skip.
          if (prev.some(m => m.id === msg.id)) return prev;
          return [...prev, msg];
        });
        knownMessageIdsRef.current.add(msg.id);
        logDebug('delivered', 'ChatView.realtime',
          `${msg.id.slice(0, 8)} from ${msg.sender_id.slice(0, 8)} (${msg.message_type})`);
        scrollToBottom();
        if (msg.sender_id !== user.id) {
          // Only mark seen if the tab is visible; otherwise re-mark on focus.
          if (typeof document === 'undefined' || document.visibilityState === 'visible') {
            void markSeen([msg.id]);
          } else {
            logDebug('seen', 'ChatView.realtime',
              `deferred mark-seen (tab hidden) ${msg.id.slice(0, 8)}`);
          }
        }
      })
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'messages',
        filter: `conversation_id=eq.${conversationId}`,
      }, (payload) => {
        const updated = payload.new as ChatMessage;
        setMessages(prev => prev.map(m => m.id === updated.id ? updated : m));
      })
      .subscribe();

    // Seen_by realtime
    const seenChannel = supabase
      .channel(`seen-${conversationId}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'message_seen_by',
      }, (payload) => {
        const rec = payload.new as SeenRecord;
        // Ignore inserts for messages outside this conversation (RLS already
        // restricts but we still get other conversations the user is in).
        if (!knownMessageIdsRef.current.has(rec.message_id)) return;
        logDebug('seen', 'ChatView.realtime',
          `seen ${rec.message_id.slice(0, 8)} by ${rec.user_id.slice(0, 8)}`);
        setSeenRecords(prev =>
          prev.some(r => r.message_id === rec.message_id && r.user_id === rec.user_id)
            ? prev
            : [...prev, rec]
        );
      })
      .subscribe();

    // Typing indicator
    const typingChannel = supabase.channel(`typing-${conversationId}`)
      .on('broadcast', { event: 'typing' }, ({ payload }) => {
        if (payload.user_id !== user.id) {
          setIsTyping(true);
          if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
          // Slightly longer TTL than the throttle window so the indicator
          // doesn't flicker while the sender keeps typing.
          typingTimeoutRef.current = setTimeout(() => setIsTyping(false), 3000);
        }
      })
      .subscribe();
    typingChannelRef.current = typingChannel;

    // Re-mark visible incoming messages as seen when the user returns to the tab.
    const remarkOnFocus = () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      const ids: string[] = [];
      for (const m of messagesRef.current) {
        if (m.sender_id !== user.id) ids.push(m.id);
      }
      if (ids.length) void markSeen(ids);
    };
    window.addEventListener('focus', remarkOnFocus);
    document.addEventListener('visibilitychange', remarkOnFocus);

    return () => {
      cancelled = true;
      supabase.removeChannel(channel);
      supabase.removeChannel(seenChannel);
      supabase.removeChannel(typingChannel);
      typingChannelRef.current = null;
      window.removeEventListener('focus', remarkOnFocus);
      document.removeEventListener('visibilitychange', remarkOnFocus);
    };
  }, [conversationId, user, scrollToBottom, markSeen]);

  // Recipient presence is now driven by a shared Supabase Presence channel
  // ("online-users") instead of broadcasting profile UPDATE rows over realtime.
  // See `useOnlineUsersOverlay` below.

    // Realtime: keep relationship in sync with reciprocal updates from sync_relationship trigger.
  useEffect(() => {
    if (!user || !otherUser || isGroup) return;
    const otherId = otherUser.user_id;
    const channel = supabase
      .channel(`contacts-${user.id}-${otherId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'contacts', filter: `user_id=eq.${user.id}` },
        (payload) => {
          const row: any = payload.new || payload.old;
          if (!row || row.contact_id !== otherId) return;
          if (payload.eventType === 'DELETE') return;
          const rel = row.relationship as RelationshipType | undefined;
          if (rel && isValidRelationship(rel)) {
            setRelationship(rel);
            try { localStorage.setItem(`rel:${user.id}:${otherId}`, rel); } catch {}
          }
        },
      )
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [user, otherUser, isGroup]);

  const sendMessage = async (
    content: string,
    type: 'text' | 'image' | 'video' | 'file' | 'audio' | 'view_once_image' = 'text',
    fileUrl?: string,
    fileName?: string,
    extra?: { view_once_expires_at?: string },
  ) => {
    if (!user || (!content.trim() && type === 'text')) return;

    const trimmed = type === 'text' ? content.trim() : content;
    const replyId = replyTo?.id || null;

    // Clear UI immediately for responsiveness.
    setNewMessage('');
    setReplyTo(null);

    // Optimistic append so the bubble appears instantly.
    const tempId = `tmp-${crypto.randomUUID?.() ?? Math.random().toString(36).slice(2)}`;
    const optimistic: ChatMessage = {
      id: tempId,
      content: trimmed,
      sender_id: user.id,
      created_at: new Date().toISOString(),
      message_type: type as any,
      file_url: fileUrl ?? null,
      file_name: fileName ?? null,
      status: 'sent' as any,
      reply_to: replyId,
      is_deleted: false,
    } as ChatMessage;
    setMessages((prev) => [...prev, optimistic]);
    scrollToBottom(false);

    const { data, error } = await supabase
      .from('messages')
      .insert({
        conversation_id: conversationId,
        sender_id: user.id,
        content: trimmed,
        message_type: type as any,
        file_url: fileUrl,
        file_name: fileName,
        reply_to: replyId,
        ...(extra?.view_once_expires_at ? { view_once_expires_at: extra.view_once_expires_at } : {}),
      })
      .select('id, content, sender_id, created_at, message_type, file_url, file_name, status, reply_to, is_deleted, view_once_opened, view_once_opened_at, view_once_expires_at, edited_at')
      .single();

    if (error) {
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
      toast({ title: 'Could not send message', description: error.message, variant: 'destructive' });
      return;
    }

    // Replace temp with the real row (realtime INSERT also dedupes via id).
    if (data) {
      // Track the real id so the seen-channel filter accepts inbound seen events
      // even if they arrive before our own messages-INSERT realtime callback runs.
      knownMessageIdsRef.current.add(data.id);
      setMessages((prev) => {
        const withoutTemp = prev.filter((m) => m.id !== tempId);
        if (withoutTemp.some((m) => m.id === data.id)) return withoutTemp;
        return [...withoutTemp, data as ChatMessage];
      });
    }
  };

  const handleSendVoice = async (blob: Blob, durationMs: number) => {
    setRecording(false);
    if (!user) return;
    const seconds = Math.max(1, Math.round(durationMs / 1000));
    const fileName = `voice-${seconds}s.webm`;
    const path = `${user.id}/voice-${Date.now()}.webm`;
    setUploadProgress({ name: 'Voice message', percent: 0 });
    try {
      const { publicUrl } = await uploadWithProgress(
        'message-attachments',
        path,
        blob,
        (p) => setUploadProgress({ name: 'Voice message', percent: p.percent }),
      );
      await sendMessage(fileName, 'audio', publicUrl, fileName);
    } catch (err: any) {
      toast({ title: 'Voice send failed', description: err?.message || 'Unknown error', variant: 'destructive' });
    } finally {
      setUploadProgress(null);
    }
  };

  const handleTyping = () => {
    // Throttle outbound typing broadcasts to at most one every 1.5s
    // to keep realtime traffic low (especially on mobile networks).
    const now = Date.now();
    if (now - lastTypingSentRef.current < 1500) return;
    lastTypingSentRef.current = now;
    typingChannelRef.current?.send({
      type: 'broadcast',
      event: 'typing',
      payload: { user_id: user?.id },
    });
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0 || !user) return;

    const MAX_VIDEO_BYTES = 200 * 1024 * 1024; // 200 MB — keep in sync with bucket file_size_limit
    const all = Array.from(fileList);
    const oversize = all.filter((f) => f.type.startsWith('video/') && f.size > MAX_VIDEO_BYTES);
    if (oversize.length > 0) {
      toast({
        title: `Video too large`,
        description: `${oversize.length === 1 ? oversize[0].name : `${oversize.length} videos`} exceed${oversize.length === 1 ? 's' : ''} the 200 MB limit.`,
        variant: 'destructive',
      });
    }
    const incoming = all.filter((f) => !(f.type.startsWith('video/') && f.size > MAX_VIDEO_BYTES));
    if (incoming.length === 0) {
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    setPendingFiles((prev) => {
      const remaining = Math.max(0, 10 - prev.length);
      const toAdd = incoming.slice(0, remaining).map((file) => ({
        id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        file,
        previewUrl: file.type.startsWith('image/') ? URL.createObjectURL(file) : undefined,
      }));
      if (incoming.length > remaining) {
        toast({ title: `Only 10 files at a time`, description: `${incoming.length - remaining} file(s) skipped.` });
      }
      return [...prev, ...toAdd];
    });
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const removePendingFile = (id: string) => {
    setPendingFiles((prev) => {
      const target = prev.find((p) => p.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((p) => p.id !== id);
    });
  };

  const uploadPendingFiles = async () => {
    if (!user || pendingFiles.length === 0) return;
    const items = pendingFiles;
    const total = items.length;
    try {
      for (let i = 0; i < items.length; i++) {
        const { file } = items[i];
        let uploadFile = file;
        if (file.type.startsWith('image/')) {
          try {
            uploadFile = await compressImage(file);
          } catch {
            uploadFile = file;
          }
        }
        const path = `${user.id}/${Date.now()}-${i}-${uploadFile.name}`;
        setUploadProgress({ name: file.name, percent: 0, index: i + 1, total });
        try {
          const { publicUrl } = await uploadWithProgress(
            'message-attachments',
            path,
            uploadFile,
            (p) => setUploadProgress({ name: file.name, percent: p.percent, index: i + 1, total })
          );
          const isImage = file.type.startsWith('image/');
          const type = file.type.startsWith('image/')
            ? 'image'
            : file.type.startsWith('video/')
              ? 'video'
              : file.type.startsWith('audio/')
                ? 'audio'
                : 'file';
          await sendMessage(file.name, type, publicUrl, file.name);
        } catch (err: any) {
          toast({ title: `Upload failed: ${file.name}`, description: err?.message || 'Unknown error', variant: 'destructive' });
        }
      }
    } finally {
      setUploadProgress(null);
      // Clear staged files and revoke previews.
      items.forEach((it) => it.previewUrl && URL.revokeObjectURL(it.previewUrl));
      setPendingFiles([]);
    }
  };

  const handleViewOnceUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user) return;
    if (!file.type.startsWith('image/')) {
      toast({ title: 'Only images are supported for view-once', variant: 'destructive' });
      if (viewOnceInputRef.current) viewOnceInputRef.current.value = '';
      return;
    }
    const uploadFile = await compressImage(file);
    const path = `${user.id}/vo-${Date.now()}-${uploadFile.name}`;
    setUploadProgress({ name: file.name, percent: 0 });
    try {
      const { publicUrl } = await uploadWithProgress(
        'message-attachments',
        path,
        uploadFile,
        (p) => setUploadProgress({ name: file.name, percent: p.percent })
      );
      const expires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
      await sendMessage(file.name, 'view_once_image', publicUrl, file.name, { view_once_expires_at: expires });
    } catch (err: any) {
      toast({ title: 'Upload failed', description: err?.message || 'Unknown error', variant: 'destructive' });
    } finally {
      setUploadProgress(null);
      if (viewOnceInputRef.current) viewOnceInputRef.current.value = '';
    }
  };

  const handleUnsend = useCallback(async (msgId: string) => {
    await supabase.from('messages').update({ is_deleted: true, content: null, file_url: null, file_name: null }).eq('id', msgId);
  }, []);

  const handleDeleteForMe = useCallback(async (msgId: string) => {
    if (!user) return;
    await supabase.from('message_deletions').insert({ message_id: msgId, user_id: user.id });
    setDeletedForMe(prev => new Set(prev).add(msgId));
  }, [user]);

  const handleReply = useCallback((m: ChatMessage) => setReplyTo(m), []);

  const updateRelationship = async (newRel: RelationshipType) => {
    if (!user || !otherUser) return;
    const { error: upsertErr } = await supabase.from('contacts').upsert({
      user_id: user.id,
      contact_id: otherUser.user_id,
      relationship: newRel,
    }, { onConflict: 'user_id,contact_id' });
    if (upsertErr) {
      toast({ title: 'Could not update relationship', description: upsertErr.message, variant: 'destructive' });
      return;
    }
    // Confirm via re-select before mutating local state / cache.
    const { data: confirmed } = await supabase
      .from('contacts')
      .select('relationship')
      .eq('user_id', user.id)
      .eq('contact_id', otherUser.user_id)
      .maybeSingle();
    const rel = (confirmed?.relationship ?? newRel) as RelationshipType;
    setRelationship(rel);
    try { localStorage.setItem(`rel:${user.id}:${otherUser.user_id}`, rel); } catch {}
    setShowRelSettings(false);
  };

  const handleMentionSelect = (username: string) => {
    const before = newMessage.slice(0, cursorPos);
    const after = newMessage.slice(cursorPos);
    const mentionStart = before.lastIndexOf('@');
    const newText = before.slice(0, mentionStart) + `@${username} ` + after;
    setNewMessage(newText);
    setShowMentions(false);
    inputRef.current?.focus();
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    const pos = e.target.selectionStart || 0;
    setNewMessage(val);
    setCursorPos(pos);
    handleTyping();

    // Check for @ mention
    const textBefore = val.slice(0, pos);
    setShowMentions(/@\w*$/.test(textBefore) && isGroup);
  };

  const getSenderName = (senderId: string) => {
    if (senderId === user?.id) return 'You';
    return participants.find(p => p.user_id === senderId)?.username || 'Unknown';
  };

  const getSeenByForMessage = (msgId: string) => {
    const seenUserIds = seenRecords
      .filter(r => r.message_id === msgId && r.user_id !== user?.id)
      .map(r => r.user_id);
    return participants.filter(p => seenUserIds.includes(p.user_id));
  };

  // Find the last message seen by each user (Messenger style: only show on the latest seen msg)
  const getLastSeenMessageIds = () => {
    const lastSeenMap = new Map<string, string>();
    // Go through messages in order, track last seen per user
    for (const msg of messages) {
      if (msg.sender_id !== user?.id) continue;
      const seenUsers = seenRecords.filter(r => r.message_id === msg.id && r.user_id !== user?.id);
      for (const s of seenUsers) {
        lastSeenMap.set(s.user_id, msg.id);
      }
    }
    // Invert: msgId -> users
    const result = new Map<string, string[]>();
    for (const [userId, msgId] of lastSeenMap) {
      const arr = result.get(msgId) || [];
      arr.push(userId);
      result.set(msgId, arr);
    }
    return result;
  };

  const lastSeenMap = useMemo(getLastSeenMessageIds, [messages, seenRecords, user?.id]);

  // Tick re-render every 30s so "recent last_seen" online detection stays fresh
  // even when no participant row update arrives.
  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowTick(Date.now()), 30 * 1000);
    return () => clearInterval(id);
  }, []);

  // Live online overlay from the shared Presence channel.
  const onlineSnap = useOnlineUsers(user?.id ?? null);
  useEffect(() => {
    if (!onlineSnap.size && participantsRef.current.length === 0) return;
    setParticipants((prev) =>
      prev.map((p) =>
        p.user_id === user?.id ? p : { ...p, is_online: onlineSnap.has(p.user_id) || p.is_online },
      ),
    );
    setOtherUser((prev) =>
      prev ? ({ ...prev, is_online: onlineSnap.has(prev.user_id) || prev.is_online } as typeof prev) : prev,
    );
  }, [onlineSnap, user?.id]);

  // Any other participant currently online → drives WhatsApp-style double-check.
  // Treat a recent (< 90s) last_seen as online too — accounts for the heartbeat
  // gap so ticks update while the recipient is actively chatting.
  const recipientOnline = useMemo(
    () => {
      const RECENT_MS = 90 * 1000;
      return participants.some((p) => {
        if (p.user_id === user?.id) return false;
        if (p.is_online === true) return true;
        if (!p.last_seen) return false;
        const t = Date.parse(p.last_seen);
        return Number.isFinite(t) && nowTick - t < RECENT_MS;
      });
    },
    [participants, user?.id, nowTick],
  );

  // Build an "other user has a profile snapshot with active is_online" mirror
  // for the header so it agrees with the tick logic.
  const otherUserDisplay = useMemo(() => {
    if (!otherUser) return otherUser;
    const RECENT_MS = 90 * 1000;
    const recent = otherUser.last_seen
      ? nowTick - Date.parse(otherUser.last_seen) < RECENT_MS
      : false;
    if (otherUser.is_online || !recent) return otherUser;
    return { ...otherUser, is_online: true } as typeof otherUser;
  }, [otherUser, nowTick]);

  // Pre-compute the header subtitle from the same unified rule so dot + text
  // always agree with the message ✓✓ logic.
  const headerStatusText = useMemo(() => {
    if (!otherUser) return 'Offline';
    const RECENT_MS = 90 * 1000;
    const ts = otherUser.last_seen ? Date.parse(otherUser.last_seen) : NaN;
    const recent = Number.isFinite(ts) && nowTick - ts < RECENT_MS;
    if (otherUser.is_online || recent) return 'Online';
    if (Number.isFinite(ts)) {
      const formatted = safeFormat(otherUser.last_seen, 'HH:mm');
      return formatted ? `Last seen ${formatted}` : 'Offline';
    }
    return 'Offline';
  }, [otherUser, nowTick]);

  // Inferred-seen fallback: if another participant has sent a message after one
  // of mine, they have necessarily read it. Use this to back-fill the "seen-by"
  // list when no message_seen_by row was written (e.g. recipient session never
  // upserted). Only the latest of my messages strictly older than each other
  // user's most recent message is treated as seen by them.
  const inferredLastSeenMap = useMemo(() => {
    if (!user) return new Map<string, string[]>();
    // Latest message timestamp per other user.
    const latestByUser = new Map<string, number>();
    for (const m of messages) {
      if (m.sender_id === user.id) continue;
      const t = Date.parse(m.created_at);
      if (!Number.isFinite(t)) continue;
      const prev = latestByUser.get(m.sender_id);
      if (prev === undefined || t > prev) latestByUser.set(m.sender_id, t);
    }
    // For each other user, find my latest message strictly before their latest.
    const lastInferred = new Map<string, string>(); // otherUserId -> myMsgId
    for (const [otherId, otherTs] of latestByUser) {
      let bestId: string | null = null;
      let bestTs = -Infinity;
      for (const m of messages) {
        if (m.sender_id !== user.id) continue;
        const t = Date.parse(m.created_at);
        if (!Number.isFinite(t)) continue;
        if (t < otherTs && t > bestTs) {
          bestTs = t;
          bestId = m.id;
        }
      }
      if (bestId) lastInferred.set(otherId, bestId);
    }
    // Invert to msgId -> [userId,...]
    const inverted = new Map<string, string[]>();
    for (const [uid, msgId] of lastInferred) {
      const arr = inverted.get(msgId) || [];
      arr.push(uid);
      inverted.set(msgId, arr);
    }
    return inverted;
  }, [messages, user?.id]);

  // Merge real seen + inferred seen, keeping only the *latest* per user across both sources.
  const mergedLastSeenMap = useMemo(() => {
    const latestPerUser = new Map<string, { msgId: string; ts: number }>();
    const consider = (msgId: string, userId: string) => {
      const m = messages.find((mm) => mm.id === msgId);
      if (!m) return;
      const ts = Date.parse(m.created_at);
      if (!Number.isFinite(ts)) return;
      const prev = latestPerUser.get(userId);
      if (!prev || ts > prev.ts) latestPerUser.set(userId, { msgId, ts });
    };
    for (const [msgId, users] of lastSeenMap) for (const u of users) consider(msgId, u);
    for (const [msgId, users] of inferredLastSeenMap) for (const u of users) consider(msgId, u);
    const result = new Map<string, string[]>();
    for (const [u, { msgId }] of latestPerUser) {
      const arr = result.get(msgId) || [];
      arr.push(u);
      result.set(msgId, arr);
    }
    return result;
  }, [lastSeenMap, inferredLastSeenMap, messages]);

  // O(1) reply lookup map.
  const messageById = useMemo(() => {
    const m = new Map<string, ChatMessage>();
    for (const msg of messages) m.set(msg.id, msg);
    return m;
  }, [messages]);

  // Neutral fallbacks while relationship is still resolving (no flash to Friend).
  const themeClass = isGroup || !relationship ? '' : relationshipThemeClass[relationship];
  const quickEmojis = isGroup || !relationship
    ? ['👍', '😂', '🔥', '💪', '🎉', '❤️']
    : relationshipEmojis[relationship];
  const smartReplies = isGroup || !relationship
    ? ['Hey!', 'What\'s up?', 'Sounds good!', '😂😂']
    : relationshipSmartReplies[relationship];
  const mentionedUsernames = participants.map(p => p.username);

  const visibleMessages = messages.filter(m => !deletedForMe.has(m.id));

  const chatDecor = !isGroup && relationship ? chatBackgroundDecor[relationship] : undefined;
  const decorPositions = [
    { top: '8%',  left: '6%',  size: 44, dur: '7s', delay: '0s' },
    { top: '22%', left: '78%', size: 32, dur: '8s', delay: '1.2s' },
    { top: '44%', left: '18%', size: 28, dur: '9s', delay: '2s' },
    { top: '58%', left: '68%', size: 40, dur: '7.5s', delay: '0.6s' },
    { top: '76%', left: '12%', size: 30, dur: '8.5s', delay: '1.8s' },
    { top: '88%', left: '82%', size: 36, dur: '9s', delay: '2.6s' },
  ];

  return (
    <div
      className={cn('relative flex h-full flex-col min-w-0 overflow-x-hidden', themeClass)}
      style={!isGroup ? {
        backgroundColor: 'hsl(var(--chat-bg))',
        backgroundImage: chatDecor ? `var(${chatDecor.bgVar})` : undefined,
      } : undefined}
    >
      {chatDecor && (
        <div aria-hidden className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
          {decorPositions.map((p, i) => {
            const Icon = chatDecor.microIcons[i % chatDecor.microIcons.length];
            const isHeart = Icon.displayName === 'Heart' || (Icon as unknown as { name?: string }).name === 'Heart';
            return (
              <Icon
                key={i}
                className="absolute animate-pulse"
                style={{
                  top: p.top,
                  left: p.left,
                  width: p.size,
                  height: p.size,
                  opacity: 0.08,
                  color: `hsl(var(${chatDecor.accentVar}))`,
                  animationDuration: p.dur,
                  animationDelay: p.delay,
                }}
                fill={isHeart ? 'currentColor' : 'none'}
                strokeWidth={1.5}
              />
            );
          })}
        </div>
      )}
      <ChatHeader
        isGroup={isGroup}
        groupName={groupName}
        otherUser={otherUserDisplay}
        participants={participants.map(p => {
          if (p.user_id === user?.id || p.is_online) return p;
          if (!p.last_seen) return p;
          const recent = nowTick - Date.parse(p.last_seen) < 90 * 1000;
          return recent ? { ...p, is_online: true } : p;
        })}
        isTyping={isTyping}
        relationship={relationship ?? 'friend'}
        onBack={onBack}
        onViewProfile={(p) => { setViewingProfile(p); setShowProfile(true); }}
        onUpdateRelationship={updateRelationship}
        showRelSettings={showRelSettings}
        onShowRelSettings={setShowRelSettings}
        conversationId={conversationId}
        recipientOnline={recipientOnline}
        recipientStatusText={headerStatusText}
      />

      {/* Messages */}
      <ScrollArea className="flex-1 px-2 sm:px-4 py-3 sm:py-4 scrollbar-thin">
        <div className="space-y-3 min-w-0 w-full">
          {bootstrapping && (
            <div className="flex justify-center py-6">
              <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
            </div>
          )}
          {bootstrapError && !bootstrapping && (
            <div className="flex flex-col items-center gap-2 py-6 text-sm text-muted-foreground">
              <p>{bootstrapError}</p>
              <button
                onClick={() => { setBootstrapping(true); setBootstrapError(null); /* re-trigger by toggling cid */ }}
                className="rounded-full px-3 py-1 bg-secondary/50 hover:bg-secondary text-xs"
              >
                Retry
              </button>
            </div>
          )}
          {hasMore && (
            <div className="flex justify-center pb-2">
              <button
                onClick={loadOlderMessages}
                disabled={loadingOlder}
                className="text-xs text-muted-foreground hover:text-foreground rounded-full px-3 py-1 bg-secondary/50 hover:bg-secondary transition-colors disabled:opacity-50"
              >
                {loadingOlder ? 'Loading…' : 'Load older messages'}
              </button>
            </div>
          )}
          {visibleMessages.map((msg, idx) => {
              const isMine = msg.sender_id === user?.id;
              const replyMsg = msg.reply_to ? (messageById.get(msg.reply_to) || null) : null;
              const seenByUserIds = mergedLastSeenMap.get(msg.id);
              const seenBy = seenByUserIds
                ? participants.filter(p => seenByUserIds.includes(p.user_id))
                : undefined;

              return (
                <MessageBubble
                  key={msg.id}
                  msg={msg}
                  isMine={isMine}
                  isGroup={isGroup}
                  senderName={getSenderName(msg.sender_id)}
                  replyMessage={replyMsg}
                  seenBy={seenBy}
                  onReply={handleReply}
                  onUnsend={handleUnsend}
                  onDeleteForMe={handleDeleteForMe}
                  onScrollToMessage={scrollToMessage}
                  userId={user?.id}
                  mentionedUsernames={mentionedUsernames}
                  reactions={reactionsByMessage[msg.id] || []}
                  onToggleReaction={(emoji) => toggleReaction(msg.id, emoji)}
                  animate={idx === visibleMessages.length - 1}
                  recipientOnline={recipientOnline}
                />
              );
            })}
          <div ref={scrollRef} />
        </div>
      </ScrollArea>

      {/* Smart replies */}
      <div className="flex gap-2 px-2 sm:px-4 py-2 overflow-x-auto scrollbar-thin min-w-0">
        {smartReplies.map((reply) => (
          <button
            key={reply}
            onClick={() => sendMessage(reply)}
            className="shrink-0 rounded-full bg-secondary px-3 py-1 text-xs text-secondary-foreground hover:bg-secondary/80 transition-colors active:scale-95"
          >
            {reply}
          </button>
        ))}
      </div>

      {/* Reply preview */}
      {replyTo && (
        <div className="flex items-center gap-2 px-3 sm:px-4 py-2 bg-secondary/30 border-t border-border min-w-0">
          <Reply className="h-4 w-4 text-primary shrink-0" />
          <div className="flex-1 min-w-0 text-xs">
            <p className="font-medium text-primary break-words [overflow-wrap:anywhere] line-clamp-1">
              Replying to {replyTo.sender_id === user?.id ? 'yourself' : getSenderName(replyTo.sender_id)}
            </p>
            <p className="text-muted-foreground break-words [overflow-wrap:anywhere] line-clamp-2">
              {replyTo.content || `📎 ${replyTo.message_type}`}
            </p>
          </div>
          <Button variant="ghost" size="icon" className="h-6 w-6 shrink-0" onClick={() => setReplyTo(null)}>
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      )}

      {/* Upload progress */}
      {uploadProgress && (
        <div className="border-t border-border bg-secondary/20 px-3 sm:px-4 py-2 min-w-0">
          <div className="mb-1 flex items-center justify-between gap-2 text-[11px] text-muted-foreground min-w-0">
            <span className="truncate min-w-0 flex-1">
              {uploadProgress.total && uploadProgress.total > 1
                ? `Uploading ${uploadProgress.index}/${uploadProgress.total} — ${uploadProgress.name}`
                : `Uploading ${uploadProgress.name}`}
            </span>
            <span className="shrink-0">{uploadProgress.percent}%</span>
          </div>
          <Progress value={uploadProgress.percent} className="h-1.5" />
        </div>
      )}

      {/* Input area */}
      <div className="border-t border-border bg-card p-2.5 sm:p-3 relative min-w-0">
        <MentionAutocomplete
          inputValue={newMessage}
          cursorPosition={cursorPos}
          participants={participants}
          onSelect={handleMentionSelect}
          visible={showMentions}
        />

        {pendingFiles.length > 0 && (
          <div className="mb-2 flex gap-2 overflow-x-auto scrollbar-thin pb-1">
            {pendingFiles.map((p) => (
              <div
                key={p.id}
                className="relative shrink-0 h-16 w-16 rounded-md overflow-hidden border border-border bg-secondary group"
              >
                {p.previewUrl ? (
                  <img src={p.previewUrl} alt={p.file.name} className="h-full w-full object-cover" />
                ) : (
                  <div className="h-full w-full flex flex-col items-center justify-center px-1 text-[9px] text-muted-foreground text-center break-all">
                    <Paperclip className="h-4 w-4 mb-0.5" />
                    <span className="line-clamp-2">{p.file.name}</span>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => removePendingFile(p.id)}
                  className="absolute top-0.5 right-0.5 h-5 w-5 rounded-full bg-background/80 hover:bg-background flex items-center justify-center shadow"
                  aria-label={`Remove ${p.file.name}`}
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="flex gap-1 mb-2 overflow-x-auto scrollbar-thin">
          {quickEmojis.map((emoji) => (
            <button
              key={emoji}
              onClick={() => setNewMessage(prev => prev + emoji)}
              className="shrink-0 rounded-md p-1.5 hover:bg-secondary transition-colors text-lg active:scale-90"
            >
              {emoji}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 min-w-0">
          {recording ? (
            <VoiceRecorder
              onSend={handleSendVoice}
              onCancel={() => setRecording(false)}
            />
          ) : (
            <>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0" aria-label="Attach">
                    <Paperclip className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" side="top" className="w-52">
                  <DropdownMenuItem onClick={() => fileInputRef.current?.click()}>
                    <ImageIcon className="h-4 w-4 mr-2" />
                    Photo or file
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => viewOnceInputRef.current?.click()}>
                    <Eye className="h-4 w-4 mr-2" />
                    View once photo
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <input ref={fileInputRef} type="file" multiple onChange={handleFileUpload} className="hidden" />
              <input ref={viewOnceInputRef} type="file" accept="image/*" onChange={handleViewOnceUpload} className="hidden" />
              <Input
                ref={inputRef}
                placeholder={isGroup ? 'Type a message... Use @ to mention' : 'Type a message...'}
                value={newMessage}
                onChange={handleInputChange}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    if (newMessage.trim()) sendMessage(newMessage);
                    if (pendingFiles.length > 0) uploadPendingFiles();
                  }
                }}
                className="bg-secondary/50 border-0 min-w-0 flex-1 text-base sm:text-sm"
              />
              {newMessage.trim() || pendingFiles.length > 0 ? (
                <Button
                  size="icon"
                  className="h-9 w-9 shrink-0 rounded-full"
                  onClick={async () => {
                    if (newMessage.trim()) await sendMessage(newMessage);
                    if (pendingFiles.length > 0) await uploadPendingFiles();
                  }}
                >
                  <Send className="h-4 w-4" />
                </Button>
              ) : (
                <Button
                  size="icon"
                  variant="secondary"
                  className="h-9 w-9 shrink-0 rounded-full"
                  onClick={() => setRecording(true)}
                  aria-label="Record voice message"
                  title="Record voice message"
                >
                  <Mic className="h-4 w-4" />
                </Button>
              )}
            </>
          )}
        </div>
      </div>

      <ViewProfileDialog open={showProfile} onOpenChange={setShowProfile} profile={viewingProfile} />
    </div>
  );
};

export default ChatView;
