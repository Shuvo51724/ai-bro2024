import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import type { Tables } from '@/integrations/supabase/types';

export type CallState = 'idle' | 'calling' | 'ringing' | 'in_call' | 'ended';

interface CallPeer {
  user_id: string;
  username: string;
  avatar_url: string | null;
}

interface SignalPayload {
  from: string;
  to: string;
  conversationId: string;
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
}

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

type Channel = ReturnType<typeof supabase.channel>;

export const useAudioCall = () => {
  const { user } = useAuth();
  const [state, setState] = useState<CallState>('idle');
  const [peer, setPeer] = useState<CallPeer | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const [durationSec, setDurationSec] = useState(0);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  // One channel per conversation, used for BOTH send and receive.
  const channelsRef = useRef<Map<string, { ch: Channel; ready: Promise<void> }>>(new Map());
  const activeConvRef = useRef<string | null>(null);
  const peerIdRef = useRef<string | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const durationTimerRef = useRef<number | null>(null);
  const incomingOfferRef = useRef<RTCSessionDescriptionInit | null>(null);
  const offerRetryRef = useRef<number | null>(null);
  const stateRef = useRef<CallState>('idle');
  const ringtoneRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => { stateRef.current = state; }, [state]);

  // Hidden remote-audio element
  useEffect(() => {
    const el = document.createElement('audio');
    el.autoplay = true;
    (el as any).playsInline = true;
    document.body.appendChild(el);
    remoteAudioRef.current = el;

    const ring = document.createElement('audio');
    ring.src = '/notify.ogg';
    ring.loop = true;
    ring.volume = 0.6;
    ringtoneRef.current = ring;

    return () => {
      el.remove();
      ring.pause();
    };
  }, []);

  // Ring tone during ringing/calling
  useEffect(() => {
    const r = ringtoneRef.current;
    if (!r) return;
    if (state === 'ringing' || state === 'calling') {
      r.currentTime = 0;
      r.play().catch(() => {});
    } else {
      r.pause();
    }
  }, [state]);

  const cleanup = useCallback(() => {
    if (durationTimerRef.current) { clearInterval(durationTimerRef.current); durationTimerRef.current = null; }
    if (offerRetryRef.current) { clearTimeout(offerRetryRef.current); offerRetryRef.current = null; }
    setDurationSec(0);
    setIsMuted(false);
    try { pcRef.current?.getSenders().forEach(s => s.track?.stop()); } catch {}
    try { pcRef.current?.close(); } catch {}
    pcRef.current = null;
    localStreamRef.current?.getTracks().forEach(t => t.stop());
    localStreamRef.current = null;
    if (remoteAudioRef.current) remoteAudioRef.current.srcObject = null;
    pendingIceRef.current = [];
    incomingOfferRef.current = null;
  }, []);

  const endLocalRef = useRef<() => void>(() => {});
  const endLocal = useCallback(() => {
    cleanup();
    setState('ended');
    setTimeout(() => {
      setState('idle');
      setPeer(null);
      peerIdRef.current = null;
      activeConvRef.current = null;
    }, 600);
  }, [cleanup]);
  useEffect(() => { endLocalRef.current = endLocal; }, [endLocal]);

  const sendOnChannel = useCallback(async (
    conversationId: string,
    event: string,
    payload: Partial<SignalPayload>,
  ) => {
    if (!user) return;
    const entry = channelsRef.current.get(conversationId);
    if (!entry) return;
    await entry.ready;
    const fullPayload = {
      from: user.id,
      to: peerIdRef.current || payload.to || '',
      conversationId,
      ...payload,
    };
    await entry.ch.send({ type: 'broadcast', event, payload: fullPayload });
  }, [user]);

  const buildPeerConnection = useCallback((conversationId: string) => {
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    pc.onicecandidate = (e) => {
      if (e.candidate) {
        sendOnChannel(conversationId, 'ice-candidate', { candidate: e.candidate.toJSON() });
      }
    };
    pc.ontrack = (e) => {
      if (remoteAudioRef.current) remoteAudioRef.current.srcObject = e.streams[0];
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        if (offerRetryRef.current) { clearTimeout(offerRetryRef.current); offerRetryRef.current = null; }
        setState('in_call');
        if (!durationTimerRef.current) {
          const start = Date.now();
          durationTimerRef.current = window.setInterval(() => {
            setDurationSec(Math.floor((Date.now() - start) / 1000));
          }, 500);
        }
      } else if (['failed', 'closed', 'disconnected'].includes(pc.connectionState)) {
        endLocalRef.current();
      }
    };
    pcRef.current = pc;
    return pc;
  }, [sendOnChannel]);

  // Subscribe to call channels for all the user's conversations.
  useEffect(() => {
    if (!user) return;
    let mounted = true;
    let subscribed: string[] = [];

    const subscribeTo = (conversationId: string) => {
      if (channelsRef.current.has(conversationId)) return;
      const ch = supabase.channel(`call:${conversationId}`, {
        config: { broadcast: { self: false, ack: true } },
      });

      ch.on('broadcast', { event: 'call-offer' }, async ({ payload }) => {
        const p = payload as SignalPayload;
        if (!user || p.to !== user.id) return;
        // Already busy → decline
        if (pcRef.current || stateRef.current !== 'idle') {
          ch.send({
            type: 'broadcast',
            event: 'call-decline',
            payload: { from: user.id, to: p.from, conversationId },
          });
          return;
        }
        activeConvRef.current = conversationId;
        peerIdRef.current = p.from;
        incomingOfferRef.current = p.sdp || null;
        const { data: profile } = await supabase
          .from('profiles')
          .select('user_id, username, avatar_url')
          .eq('user_id', p.from)
          .maybeSingle();
        setPeer(profile as CallPeer | null);
        setState('ringing');
      });

      ch.on('broadcast', { event: 'call-answer' }, async ({ payload }) => {
        const p = payload as SignalPayload;
        if (!user || p.to !== user.id || !pcRef.current || !p.sdp) return;
        if (activeConvRef.current !== conversationId) return;
        if (offerRetryRef.current) { clearTimeout(offerRetryRef.current); offerRetryRef.current = null; }
        try {
          await pcRef.current.setRemoteDescription(new RTCSessionDescription(p.sdp));
          for (const c of pendingIceRef.current) {
            try { await pcRef.current.addIceCandidate(new RTCIceCandidate(c)); } catch {}
          }
          pendingIceRef.current = [];
        } catch (err) {
          console.error('Failed to apply answer', err);
        }
      });

      ch.on('broadcast', { event: 'ice-candidate' }, async ({ payload }) => {
        const p = payload as SignalPayload;
        if (!user || p.to !== user.id || !p.candidate) return;
        if (activeConvRef.current !== conversationId) return;
        if (!pcRef.current?.remoteDescription) {
          pendingIceRef.current.push(p.candidate);
          return;
        }
        try { await pcRef.current.addIceCandidate(new RTCIceCandidate(p.candidate)); } catch {}
      });

      ch.on('broadcast', { event: 'call-decline' }, ({ payload }) => {
        const p = payload as SignalPayload;
        if (!user || p.to !== user.id) return;
        if (activeConvRef.current !== conversationId) return;
        endLocalRef.current();
      });

      ch.on('broadcast', { event: 'call-hangup' }, ({ payload }) => {
        const p = payload as SignalPayload;
        if (!user || p.to !== user.id) return;
        if (activeConvRef.current !== conversationId) return;
        endLocalRef.current();
      });

      const ready = new Promise<void>((resolve) => {
        ch.subscribe((status) => {
          if (status === 'SUBSCRIBED') resolve();
        });
      });

      channelsRef.current.set(conversationId, { ch, ready });
      subscribed.push(conversationId);
    };

    (async () => {
      const { data } = await supabase
        .from('conversation_participants')
        .select('conversation_id')
        .eq('user_id', user.id);
      if (!mounted || !data) return;
      const ids = Array.from(new Set(data.map(d => d.conversation_id)));
      ids.forEach(subscribeTo);
    })();

    return () => {
      mounted = false;
      for (const id of subscribed) {
        const entry = channelsRef.current.get(id);
        if (entry) supabase.removeChannel(entry.ch);
        channelsRef.current.delete(id);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const ensureChannel = useCallback((conversationId: string): Promise<void> => {
    let entry = channelsRef.current.get(conversationId);
    if (entry) return entry.ready;
    // Create on the fly (e.g. brand new conversation not yet in participants snapshot)
    const ch = supabase.channel(`call:${conversationId}`, {
      config: { broadcast: { self: false, ack: true } },
    });
    const ready = new Promise<void>((resolve) => {
      ch.subscribe((status) => { if (status === 'SUBSCRIBED') resolve(); });
    });
    channelsRef.current.set(conversationId, { ch, ready });
    return ready;
  }, []);

  const startCall = useCallback(async (
    conversationId: string,
    peerProfile: Pick<Tables<'profiles'>, 'user_id' | 'username' | 'avatar_url'>,
  ) => {
    if (!user || stateRef.current !== 'idle') return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      localStreamRef.current = stream;

      activeConvRef.current = conversationId;
      peerIdRef.current = peerProfile.user_id;
      setPeer({
        user_id: peerProfile.user_id,
        username: peerProfile.username,
        avatar_url: peerProfile.avatar_url,
      });
      setState('calling');

      const pc = buildPeerConnection(conversationId);
      stream.getTracks().forEach(t => pc.addTrack(t, stream));

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      await ensureChannel(conversationId);
      await sendOnChannel(conversationId, 'call-offer', { sdp: offer, to: peerProfile.user_id });

      // Retry once after 2.5s in case the peer's channel wasn't joined when we sent
      offerRetryRef.current = window.setTimeout(() => {
        if (stateRef.current === 'calling') {
          sendOnChannel(conversationId, 'call-offer', { sdp: offer, to: peerProfile.user_id }).catch(() => {});
        }
      }, 2500);
    } catch (err) {
      console.error('startCall failed', err);
      cleanup();
      setState('idle');
      setPeer(null);
    }
  }, [user, buildPeerConnection, ensureChannel, sendOnChannel, cleanup]);

  const acceptCall = useCallback(async () => {
    const conversationId = activeConvRef.current;
    if (stateRef.current !== 'ringing' || !incomingOfferRef.current || !conversationId) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      localStreamRef.current = stream;
      const pc = buildPeerConnection(conversationId);
      stream.getTracks().forEach(t => pc.addTrack(t, stream));
      await pc.setRemoteDescription(new RTCSessionDescription(incomingOfferRef.current));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await sendOnChannel(conversationId, 'call-answer', { sdp: answer });
      for (const c of pendingIceRef.current) {
        try { await pc.addIceCandidate(new RTCIceCandidate(c)); } catch {}
      }
      pendingIceRef.current = [];
    } catch (err) {
      console.error('acceptCall failed', err);
      endLocalRef.current();
    }
  }, [buildPeerConnection, sendOnChannel]);

  const declineCall = useCallback(() => {
    const conv = activeConvRef.current;
    if (conv) sendOnChannel(conv, 'call-decline', {}).catch(() => {});
    endLocalRef.current();
  }, [sendOnChannel]);

  const hangup = useCallback(() => {
    const conv = activeConvRef.current;
    if (conv) sendOnChannel(conv, 'call-hangup', {}).catch(() => {});
    endLocalRef.current();
  }, [sendOnChannel]);

  const toggleMute = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const next = !isMuted;
    stream.getAudioTracks().forEach(t => { t.enabled = !next; });
    setIsMuted(next);
  }, [isMuted]);

  return { state, peer, isMuted, durationSec, startCall, acceptCall, declineCall, hangup, toggleMute };
};
