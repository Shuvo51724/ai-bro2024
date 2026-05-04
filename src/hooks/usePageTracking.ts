import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useTelemetry } from '@/contexts/TelemetryContext';

/** Records a page_visits row on each route change, when consent is granted. */
export const usePageTracking = () => {
  const location = useLocation();
  const { user } = useAuth();
  const { consent, sessionId } = useTelemetry();

  useEffect(() => {
    if (!user || consent !== 'accepted') return;
    void supabase.from('page_visits').insert({
      session_id: sessionId,
      user_id: user.id,
      path: location.pathname + location.search,
    });
  }, [location.pathname, location.search, user, consent, sessionId]);
};
