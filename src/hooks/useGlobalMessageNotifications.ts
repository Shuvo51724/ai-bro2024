import { useEffect, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useNotifications } from './useNotifications';
import { useNotificationPreferences } from './useNotificationPreferences';

interface SenderInfo {
  username: string;
  avatar_url: string | null;
}

interface IncomingMessage {
  id: string;
  conversation_id: string;
  sender_id: string;
  content: string | null;
  message_type: string;
}

/**
 * App-wide listener that fires desktop notifications + sound for any new
 * message in any of the user's conversations, respecting their preferences
 * and the currently active conversation.
 */
export const useGlobalMessageNotifications = (
  activeConversationId: string | null,
  onOpenConversation: (id: string) => void,
) => {
  const { user, profile } = useAuth();
  const { showNotification } = useNotifications();
  const { prefs } = useNotificationPreferences();

  const activeRef = useRef(activeConversationId);
  const prefsRef = useRef(prefs);
  const usernameRef = useRef<string | null>(profile?.username ?? null);
  const senderCacheRef = useRef<Map<string, SenderInfo>>(new Map());
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const onOpenRef = useRef(onOpenConversation);

  useEffect(() => { activeRef.current = activeConversationId; }, [activeConversationId]);
  useEffect(() => { prefsRef.current = prefs; }, [prefs]);
  useEffect(() => { usernameRef.current = profile?.username ?? null; }, [profile?.username]);
  useEffect(() => { onOpenRef.current = onOpenConversation; }, [onOpenConversation]);

  // Lazy audio element
  useEffect(() => {
    if (typeof Audio === 'undefined') return;
    const a = new Audio('/sounds/notify.ogg');
    a.volume = 0.4;
    a.preload = 'auto';
    audioRef.current = a;
  }, []);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    let channel: ReturnType<typeof supabase.channel> | null = null;

    const setup = async () => {
      // Conversations the user belongs to
      const { data: parts } = await supabase
        .from('conversation_participants')
        .select('conversation_id')
        .eq('user_id', user.id);
      if (cancelled) return;
      const convIds = new Set((parts || []).map((p) => p.conversation_id));
      if (convIds.size === 0) return;

      channel = supabase
        .channel(`global-messages-${user.id}`)
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'messages' },
          async (payload) => {
            const msg = payload.new as IncomingMessage;
            if (!convIds.has(msg.conversation_id)) return;
            if (msg.sender_id === user.id) return;

            const p = prefsRef.current;
            if (!p.enabled) return;
            if (p.muted_conversations.includes(msg.conversation_id)) return;

            const myUsername = usernameRef.current;
            const isMention =
              !!myUsername &&
              !!msg.content &&
              new RegExp(`@${myUsername}\\b`, 'i').test(msg.content);

            if (p.mentions_only && !isMention) return;

            // If the user is already looking at this conversation in a focused tab, skip.
            const isViewingActive =
              activeRef.current === msg.conversation_id && !document.hidden;
            if (isViewingActive && !isMention) return;

            // Resolve sender info (cached)
            let sender = senderCacheRef.current.get(msg.sender_id);
            if (!sender) {
              const { data } = await supabase
                .from('profiles')
                .select('username, avatar_url')
                .eq('user_id', msg.sender_id)
                .maybeSingle();
              sender = {
                username: data?.username || 'Someone',
                avatar_url: data?.avatar_url || null,
              };
              senderCacheRef.current.set(msg.sender_id, sender);
            }

            const body =
              msg.message_type === 'image'
                ? '📷 Photo'
                : msg.message_type === 'file'
                ? '📎 File'
                : msg.content || '';

            const title = isMention ? `${sender.username} mentioned you` : sender.username;

            if (p.desktop) {
              showNotification(title, {
                body,
                tag: `conv-${msg.conversation_id}`,
                icon: sender.avatar_url || '/placeholder.svg',
                force: isMention, // mentions break through even when tab is visible
                onClick: () => onOpenRef.current(msg.conversation_id),
              });
            }

            if (p.sound && audioRef.current) {
              try {
                audioRef.current.currentTime = 0;
                void audioRef.current.play();
              } catch {
                /* autoplay blocked until user interacts */
              }
            }
          },
        )
        .subscribe();

      // Re-subscribe when the user joins a new conversation
      const partsChannel = supabase
        .channel(`global-parts-${user.id}`)
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'conversation_participants', filter: `user_id=eq.${user.id}` },
          (payload) => {
            const row = payload.new as { conversation_id: string };
            if (row?.conversation_id) convIds.add(row.conversation_id);
          },
        )
        .subscribe();

      // Stash both channels so we can clean up
      (channel as unknown as { __partsChannel?: typeof partsChannel }).__partsChannel = partsChannel;
    };

    setup();

    return () => {
      cancelled = true;
      if (channel) {
        const parts = (channel as unknown as { __partsChannel?: ReturnType<typeof supabase.channel> }).__partsChannel;
        if (parts) supabase.removeChannel(parts);
        supabase.removeChannel(channel);
      }
    };
  }, [user, showNotification]);
};