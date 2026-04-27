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

export const useAudioCall = () => {
  const { user } = useAuth();
  const [state, setState] = useState<CallState>('idle');
  const [peer, setPeer] = useState<CallPeer | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const [durationSec, setDurationSec] = useState(0);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const conversationRef = useRef<string | null>(null);
  const peerIdRef = useRef<string | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const durationTimerRef = useRef<number | null>(null);
  const incomingOfferRef = useRef<RTCSessionDescriptionInit | null>(null);

  // Hidden audio element for remote stream
  useEffect(() => {
    const el = document.createElement('audio');
    el.autoplay = true;
    (el as any).playsInline = true;
    document.body.appendChild(el);
    remoteAudioRef.current = el;
    return () => { el.remove(); };
  }, []);

  const cleanup = useCallback(() => {
    if (durationTimerRef.current) { clearInterval(durationTimerRef.current); durationTimerRef.current = null; }
    setDurationSec(0);
    setIsMuted(false);
    pcRef.current?.getSenders().forEach(s => s.track?.stop());
    try { pcRef.current?.close(); } catch {}
    pcRef.current = null;
    localStreamRef.current?.getTracks().forEach(t => t.stop());
    localStreamRef.current = null;
    if (remoteAudioRef.current) remoteAudioRef.current.srcObject = null;
    pendingIceRef.current = [];
    incomingOfferRef.current = null;
  }, []);

  const sendSignal = useCallback((event: string, payload: Partial<SignalPayload>) => {
    const ch = channelRef.current;
    if (!ch || !conversationRef.current || !user) return;
    ch.send({
      type: 'broadcast',
      event,
      payload: {
        from: user.id,
        to: peerIdRef.current,
        conversationId: conversationRef.current,
        ...payload,
      },
    });
  }, [user]);

  const buildPeerConnection = useCallback(() => {
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    pc.onicecandidate = (e) => {
      if (e.candidate) sendSignal('ice-candidate', { candidate: e.candidate.toJSON() });
    };
    pc.ontrack = (e) => {
      if (remoteAudioRef.current) {
        remoteAudioRef.current.srcObject = e.streams[0];
      }
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        setState('in_call');
        if (!durationTimerRef.current) {
          const start = Date.now();
          durationTimerRef.current = window.setInterval(() => {
            setDurationSec(Math.floor((Date.now() - start) / 1000));
          }, 500);
        }
      } else if (['failed', 'closed', 'disconnected'].includes(pc.connectionState)) {
        endLocal();
      }
    };
    pcRef.current = pc;
    return pc;
  }, [sendSignal]);

  const ensureChannel = useCallback((conversationId: string) => {
    if (channelRef.current && conversationRef.current === conversationId) return channelRef.current;
    if (channelRef.current) supabase.removeChannel(channelRef.current);
    conversationRef.current = conversationId;
    const ch = supabase.channel(`call:${conversationId}`, { config: { broadcast: { self: false } } });

    ch.on('broadcast', { event: 'call-offer' }, async ({ payload }) => {
      const p = payload as SignalPayload;
      if (!user || p.to !== user.id) return;
      // If already in a call, auto-decline
      if (pcRef.current) {
        ch.send({ type: 'broadcast', event: 'call-decline', payload: { from: user.id, to: p.from, conversationId } });
        return;
      }
      peerIdRef.current = p.from;
      incomingOfferRef.current = p.sdp || null;
      // Look up peer profile
      const { data } = await supabase.from('profiles').select('user_id, username, avatar_url').eq('user_id', p.from).maybeSingle();
      setPeer(data as CallPeer | null);
      setState('ringing');
    });

    ch.on('broadcast', { event: 'call-answer' }, async ({ payload }) => {
      const p = payload as SignalPayload;
      if (!user || p.to !== user.id || !pcRef.current || !p.sdp) return;
      await pcRef.current.setRemoteDescription(new RTCSessionDescription(p.sdp));
      // Drain any pending ICE
      for (const c of pendingIceRef.current) {
        try { await pcRef.current.addIceCandidate(new RTCIceCandidate(c)); } catch {}
      }
      pendingIceRef.current = [];
    });

    ch.on('broadcast', { event: 'ice-candidate' }, async ({ payload }) => {
      const p = payload as SignalPayload;
      if (!user || p.to !== user.id || !p.candidate) return;
      if (!pcRef.current?.remoteDescription) {
        pendingIceRef.current.push(p.candidate);
        return;
      }
      try { await pcRef.current.addIceCandidate(new RTCIceCandidate(p.candidate)); } catch {}
    });

    ch.on('broadcast', { event: 'call-decline' }, ({ payload }) => {
      const p = payload as SignalPayload;
      if (!user || p.to !== user.id) return;
      endLocal();
    });

    ch.on('broadcast', { event: 'call-hangup' }, ({ payload }) => {
      const p = payload as SignalPayload;
      if (!user || p.to !== user.id) return;
      endLocal();
    });

    ch.subscribe();
    channelRef.current = ch;
    return ch;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const endLocal = useCallback(() => {
    cleanup();
    setState('ended');
    setTimeout(() => {
      setState('idle');
      setPeer(null);
      peerIdRef.current = null;
    }, 600);
  }, [cleanup]);

  // Subscribe to all of the user's conversations so any peer can ring
  useEffect(() => {
    if (!user) return;
    let mounted = true;
    let channels: ReturnType<typeof supabase.channel>[] = [];
    (async () => {
      const { data } = await supabase
        .from('conversation_participants')
        .select('conversation_id')
        .eq('user_id', user.id);
      if (!mounted || !data) return;
      const ids = Array.from(new Set(data.map(d => d.conversation_id)));
      // For incoming-only: subscribe to each conversation's call channel.
      // We use ensureChannel only when we initiate. For incoming we set up lightweight listeners here.
      ids.forEach((cid) => {
        const ch = supabase.channel(`call:${cid}`, { config: { broadcast: { self: false } } });
        ch.on('broadcast', { event: 'call-offer' }, async ({ payload }) => {
          const p = payload as SignalPayload;
          if (!user || p.to !== user.id) return;
          if (pcRef.current || state !== 'idle') {
            ch.send({ type: 'broadcast', event: 'call-decline', payload: { from: user.id, to: p.from, conversationId: cid } });
            return;
          }
          // Promote this channel to be the active one
          channelRef.current = ch;
          conversationRef.current = cid;
          peerIdRef.current = p.from;
          incomingOfferRef.current = p.sdp || null;
          const { data: profile } = await supabase.from('profiles').select('user_id, username, avatar_url').eq('user_id', p.from).maybeSingle();
          setPeer(profile as CallPeer | null);
          setState('ringing');
        });
        ch.on('broadcast', { event: 'call-answer' }, async ({ payload }) => {
          const p = payload as SignalPayload;
          if (!user || p.to !== user.id || !pcRef.current || !p.sdp) return;
          if (conversationRef.current !== cid) return;
          await pcRef.current.setRemoteDescription(new RTCSessionDescription(p.sdp));
          for (const c of pendingIceRef.current) {
            try { await pcRef.current.addIceCandidate(new RTCIceCandidate(c)); } catch {}
          }
          pendingIceRef.current = [];
        });
        ch.on('broadcast', { event: 'ice-candidate' }, async ({ payload }) => {
          const p = payload as SignalPayload;
          if (!user || p.to !== user.id || !p.candidate) return;
          if (conversationRef.current !== cid) return;
          if (!pcRef.current?.remoteDescription) {
            pendingIceRef.current.push(p.candidate);
            return;
          }
          try { await pcRef.current.addIceCandidate(new RTCIceCandidate(p.candidate)); } catch {}
        });
        ch.on('broadcast', { event: 'call-decline' }, ({ payload }) => {
          const p = payload as SignalPayload;
          if (!user || p.to !== user.id) return;
          if (conversationRef.current !== cid) return;
          endLocal();
        });
        ch.on('broadcast', { event: 'call-hangup' }, ({ payload }) => {
          const p = payload as SignalPayload;
          if (!user || p.to !== user.id) return;
          if (conversationRef.current !== cid) return;
          endLocal();
        });
        ch.subscribe();
        channels.push(ch);
      });
    })();
    return () => {
      mounted = false;
      channels.forEach(c => supabase.removeChannel(c));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const startCall = useCallback(async (
    conversationId: string,
    peerProfile: Pick<Tables<'profiles'>, 'user_id' | 'username' | 'avatar_url'>
  ) => {
    if (!user || state !== 'idle') return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      localStreamRef.current = stream;
      // Set up channel for this conversation (find existing or create)
      conversationRef.current = conversationId;
      // Try to reuse one of the already-subscribed channels
      // Create a fresh one for sending — Supabase allows multiple subscriptions
      const ch = supabase.channel(`call:${conversationId}-out-${user.id}`);
      ch.subscribe();
      channelRef.current = ch;
      peerIdRef.current = peerProfile.user_id;
      setPeer({ user_id: peerProfile.user_id, username: peerProfile.username, avatar_url: peerProfile.avatar_url });
      setState('calling');
      const pc = buildPeerConnection();
      stream.getTracks().forEach(t => pc.addTrack(t, stream));
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      // Broadcast on the conversation's call channel
      const broadcastCh = supabase.channel(`call:${conversationId}`);
      broadcastCh.subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          broadcastCh.send({
            type: 'broadcast',
            event: 'call-offer',
            payload: {
              from: user.id,
              to: peerProfile.user_id,
              conversationId,
              sdp: offer,
            },
          }).then(() => {
            // Keep this channel as the active one for ICE/answer
            channelRef.current = broadcastCh;
          });
        }
      });
    } catch (err) {
      console.error('startCall failed', err);
      cleanup();
      setState('idle');
    }
  }, [user, state, buildPeerConnection, cleanup]);

  const acceptCall = useCallback(async () => {
    if (state !== 'ringing' || !incomingOfferRef.current) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      localStreamRef.current = stream;
      const pc = buildPeerConnection();
      stream.getTracks().forEach(t => pc.addTrack(t, stream));
      await pc.setRemoteDescription(new RTCSessionDescription(incomingOfferRef.current));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      sendSignal('call-answer', { sdp: answer });
      // Drain pending ICE
      for (const c of pendingIceRef.current) {
        try { await pc.addIceCandidate(new RTCIceCandidate(c)); } catch {}
      }
      pendingIceRef.current = [];
    } catch (err) {
      console.error('acceptCall failed', err);
      declineCall();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, buildPeerConnection, sendSignal]);

  const declineCall = useCallback(() => {
    sendSignal('call-decline', {});
    endLocal();
  }, [sendSignal, endLocal]);

  const hangup = useCallback(() => {
    sendSignal('call-hangup', {});
    endLocal();
  }, [sendSignal, endLocal]);

  const toggleMute = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const next = !isMuted;
    stream.getAudioTracks().forEach(t => { t.enabled = !next; });
    setIsMuted(next);
  }, [isMuted]);

  return { state, peer, isMuted, durationSec, startCall, acceptCall, declineCall, hangup, toggleMute };
};
