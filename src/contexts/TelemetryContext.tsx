import { createContext, useContext, useEffect, useRef, useState, ReactNode, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { getDeviceInfo } from '@/lib/device-info';
import { getOrCreateSessionId } from '@/lib/session-id';

type Consent = 'accepted' | 'declined' | null;
const CONSENT_KEY = 'telemetry_consent';

interface TelemetryApi {
  consent: Consent;
  setConsent: (value: 'accepted' | 'declined') => void;
  sessionId: string;
}

const Ctx = createContext<TelemetryApi | null>(null);

export const useTelemetry = () => {
  const v = useContext(Ctx);
  if (!v) throw new Error('useTelemetry must be used within TelemetryProvider');
  return v;
};

export const TelemetryProvider = ({ children }: { children: ReactNode }) => {
  const { user } = useAuth();
  const [consent, setConsentState] = useState<Consent>(() => {
    try { return (localStorage.getItem(CONSENT_KEY) as Consent) || null; } catch { return null; }
  });
  const sessionId = useRef(getOrCreateSessionId()).current;
  const loggedRef = useRef<string | null>(null);

  const setConsent = useCallback((value: 'accepted' | 'declined') => {
    try { localStorage.setItem(CONSENT_KEY, value); } catch {/*ignore*/}
    setConsentState(value);
    if (user) {
      void supabase.from('profiles').update({
        telemetry_consent: value === 'accepted',
        telemetry_consent_at: new Date().toISOString(),
      }).eq('user_id', user.id);
    }
  }, [user]);

  // Log session on user login (or consent change)
  useEffect(() => {
    if (!user || consent === null) return;
    const key = `${user.id}:${consent}`;
    if (loggedRef.current === key) return;
    loggedRef.current = key;
    const info = getDeviceInfo();
    void supabase.functions.invoke('log-session', {
      body: {
        session_id: sessionId,
        consent: consent === 'accepted',
        ...info,
      },
    }).catch(() => {/* swallow */});
  }, [user, consent, sessionId]);

  // Heartbeat — last_active update every 2 minutes when visible (was 30s).
  useEffect(() => {
    if (!user || consent !== 'accepted') return;
    let cancelled = false;
    let lastWriteAt = 0;
    const MIN_GAP_MS = 120_000;
    const tick = async () => {
      if (cancelled) return;
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - lastWriteAt < MIN_GAP_MS) return;
      lastWriteAt = now;
      await supabase.from('user_sessions')
        .update({ last_active: new Date().toISOString() })
        .eq('session_id', sessionId)
        .eq('user_id', user.id);
    };
    void tick();
    const interval = setInterval(tick, MIN_GAP_MS);
    return () => { cancelled = true; clearInterval(interval); };
  }, [user, consent, sessionId]);

  return (
    <Ctx.Provider value={{ consent, setConsent, sessionId }}>{children}</Ctx.Provider>
  );
};
