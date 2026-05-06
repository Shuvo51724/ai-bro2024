import { useEffect, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useNotifications } from './useNotifications';
import { playNotifySound } from '@/lib/notification-sound';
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
    let partsChannel: ReturnType<typeof supabase.channel> | null = null;

    const handleInsert = async (msg: IncomingMessage) => {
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

      const isViewingActive =
        activeRef.current === msg.conversation_id && !document.hidden;
      if (isViewingActive && !isMention) return;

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
          force: isMention,
          onClick: () => onOpenRef.current(msg.conversation_id),
        });
      }
      if (p.sound) playNotifySound();
    };

    const setup = async () => {
      const { data: parts } = await supabase
        .from('conversation_participants')
        .select('conversation_id')
        .eq('user_id', user.id);
      if (cancelled) return;
      const convIds = new Set((parts || []).map((p) => p.conversation_id));
      if (convIds.size === 0) return;

      // One channel for the user, with a `.on` per conversation id (filtered server-side).
      // This stops the client from receiving every message in the DB.
      let ch = supabase.channel(`global-messages-${user.id}`);
      const addListener = (cid: string) => {
        ch = ch.on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'messages', filter: `conversation_id=eq.${cid}` },
          (payload) => { void handleInsert(payload.new as IncomingMessage); },
        );
      };
      for (const cid of convIds) addListener(cid);
      ch.subscribe();
      channel = ch;

      // Re-subscribe when the user joins a new conversation
      partsChannel = supabase
        .channel(`global-parts-${user.id}`)
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'conversation_participants', filter: `user_id=eq.${user.id}` },
          async (payload) => {
            const row = payload.new as { conversation_id: string };
            if (!row?.conversation_id || convIds.has(row.conversation_id)) return;
            convIds.add(row.conversation_id);
            // Tear down + rebuild the messages channel so the new conversation
            // is included in the server-side filters. Cheap: it's just one WS msg.
            if (channel) supabase.removeChannel(channel);
            let ch2 = supabase.channel(`global-messages-${user.id}`);
            for (const cid of convIds) {
              ch2 = ch2.on(
                'postgres_changes',
                { event: 'INSERT', schema: 'public', table: 'messages', filter: `conversation_id=eq.${cid}` },
                (p2) => { void handleInsert(p2.new as IncomingMessage); },
              );
            }
            ch2.subscribe();
            channel = ch2;
          },
        )
        .subscribe();
    };

    setup();

    return () => {
      cancelled = true;
      if (channel) supabase.removeChannel(channel);
      if (partsChannel) supabase.removeChannel(partsChannel);
    };
  }, [user, showNotification]);
};