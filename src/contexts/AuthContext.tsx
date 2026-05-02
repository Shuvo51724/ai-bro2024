import React, { createContext, useContext, useEffect, useState } from 'react';
import { User, Session } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import type { Tables } from '@/integrations/supabase/types';
import { logDebug } from '@/lib/debug-bus';

type Profile = Tables<'profiles'>;

interface AuthContextType {
  user: User | null;
  session: Session | null;
  profile: Profile | null;
  isLoading: boolean;
  isAdmin: boolean;
  signUp: (email: string, password: string, username: string) => Promise<{ error: any }>;
  signIn: (email: string, password: string) => Promise<{ error: any }>;
  signOut: () => Promise<void>;
  updateProfile: (updates: Partial<Profile>) => Promise<{ error: any }>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({} as AuthContextType);

export const useAuth = () => useContext(AuthContext);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);

  const fetchProfile = async (userId: string) => {
    try {
      const [profileResult, roleResult] = await Promise.all([
        supabase.from('profiles').select('*').eq('user_id', userId).single(),
        supabase.rpc('has_role', { _user_id: userId, _role: 'admin' }),
      ]);
      if (profileResult.error) {
        logDebug('rls', 'AuthContext.fetchProfile',
          `profile fetch failed: ${profileResult.error.message}`,
          { code: (profileResult.error as any).code });
      }
      if (roleResult.error) {
        logDebug('rls', 'AuthContext.fetchProfile',
          `has_role failed: ${roleResult.error.message}`);
      }
      setProfile(profileResult.data);
      setIsAdmin(roleResult.data === true);
    } catch (e: any) {
      console.error('[auth] fetchProfile failed', e);
      logDebug('error', 'AuthContext.fetchProfile', e?.message || 'unknown error', e);
    }
  };

  const refreshProfile = async () => {
    if (user) await fetchProfile(user.id);
  };

  useEffect(() => {
    let mounted = true;
    let lastUserId: string | null = null;

    // Set up auth listener FIRST
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (event, session) => {
        if (!mounted) return;
        logDebug('auth', 'AuthContext.onAuthStateChange', event,
          { hasUser: !!session?.user });
        setSession(session);
        const nextUser = session?.user ?? null;
        setUser(nextUser);
        if (nextUser) {
          // Skip if we've already loaded this user — prevents duplicate
          // profile/has_role/online PATCH storms on rapid auth events.
          if (lastUserId === nextUser.id) {
            if (mounted) setIsLoading(false);
            return;
          }
          lastUserId = nextUser.id;
          // setTimeout avoids the Supabase auth callback deadlock.
          setTimeout(async () => {
            if (!mounted) return;
            try {
              await fetchProfile(nextUser.id);
            } finally {
              if (mounted) setIsLoading(false);
            }
          }, 0);
        } else {
          lastUserId = null;
          setProfile(null);
          setIsAdmin(false);
          setIsLoading(false);
        }
      }
    );

    // Then check existing session
    supabase.auth.getSession().then(async ({ data: { session }, error }) => {
      if (!mounted) return;
      if (error) {
        const code = (error as any)?.code || '';
        logDebug('auth', 'AuthContext.getSession',
          `getSession error: ${error.message}`, { code });
        if (code === 'refresh_token_not_found' || /refresh token/i.test(error.message || '')) {
          try { await supabase.auth.signOut(); } catch { /* ignore */ }
          logDebug('auth', 'AuthContext.getSession', 'cleared stale refresh token');
        }
      }
      setSession(session);
      const nextUser = session?.user ?? null;
      setUser(nextUser);
      try {
        if (nextUser && lastUserId !== nextUser.id) {
          lastUserId = nextUser.id;
          await fetchProfile(nextUser.id);
        }
      } finally {
        if (mounted) setIsLoading(false);
      }
    }).catch(() => {
      if (mounted) setIsLoading(false);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  // Update online status — only run once per user id (not on every user object
  // change), and only flip to offline on actual page unload, not on hot reloads
  // or auth re-renders. This avoids the online/offline PATCH storm we saw.
  useEffect(() => {
    if (!user) return;
    const userId = user.id;
    let cancelled = false;

    const setOnline = async () => {
      const { error } = await supabase
        .from('profiles')
        .update({ is_online: true, last_seen: new Date().toISOString() })
        .eq('user_id', userId);
      if (error) {
        logDebug('error', 'AuthContext.presence',
          `setOnline failed: ${error.message}`, { code: (error as any)?.code });
      } else {
        logDebug('auth', 'AuthContext.presence', 'setOnline ok');
      }
    };
    const setOffline = () => {
      // Fire-and-forget on unload (sendBeacon-like best effort).
      void supabase
        .from('profiles')
        .update({ is_online: false, last_seen: new Date().toISOString() })
        .eq('user_id', userId);
    };

    // Heartbeat while the tab is visible so other clients see Online in near real time.
    const HEARTBEAT_MS = 25 * 1000;
    const tick = () => {
      if (cancelled) return;
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        void setOnline();
      }
    };
    tick();
    const interval = setInterval(tick, HEARTBEAT_MS);

    let hideTimer: ReturnType<typeof setTimeout> | null = null;
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
        void setOnline();
      } else {
        // Don't flip offline immediately — brief tab switches shouldn't make
        // peers see "Last seen". Wait 60s; pagehide/beforeunload still flip
        // immediately for real navigations.
        if (hideTimer) clearTimeout(hideTimer);
        hideTimer = setTimeout(() => {
          hideTimer = null;
          if (document.visibilityState !== 'visible') setOffline();
        }, 60 * 1000);
      }
    };
    const handleFocus = () => { void setOnline(); };

    window.addEventListener('beforeunload', setOffline);
    window.addEventListener('pagehide', setOffline);
    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      cancelled = true;
      window.removeEventListener('beforeunload', setOffline);
      window.removeEventListener('pagehide', setOffline);
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibility);
      clearInterval(interval);
      if (hideTimer) clearTimeout(hideTimer);
    };
  }, [user?.id]);

  const signUp = async (email: string, password: string, username: string) => {
    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: { username },
        emailRedirectTo: window.location.origin,
      },
    });
    return { error };
  };

  const signIn = async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return { error };
  };

  const signOut = async () => {
    if (user) {
      await supabase.from('profiles').update({ is_online: false }).eq('user_id', user.id);
    }
    await supabase.auth.signOut();
  };

  const updateProfile = async (updates: Partial<Profile>) => {
    if (!user) return { error: 'Not authenticated' };
    const { error } = await supabase
      .from('profiles')
      .update(updates)
      .eq('user_id', user.id);
    if (!error) await refreshProfile();
    return { error };
  };

  return (
    <AuthContext.Provider value={{
      user, session, profile, isLoading, isAdmin,
      signUp, signIn, signOut, updateProfile, refreshProfile,
    }}>
      {children}
    </AuthContext.Provider>
  );
};
