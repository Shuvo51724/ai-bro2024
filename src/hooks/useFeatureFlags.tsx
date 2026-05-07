import { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { supabase } from '@/integrations/supabase/client';

interface FeatureFlags {
  feedEnabled: boolean;
  isLoading: boolean;
}

const FeatureFlagsContext = createContext<FeatureFlags>({ feedEnabled: true, isLoading: true });

export const FeatureFlagsProvider = ({ children }: { children: ReactNode }) => {
  const [feedEnabled, setFeedEnabled] = useState(true);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    (async () => {
      const { data } = await supabase
        .from('app_settings' as any)
        .select('key,value')
        .eq('key', 'feed_enabled')
        .maybeSingle();
      if (!mounted) return;
      if (data && typeof (data as any).value === 'boolean') setFeedEnabled((data as any).value);
      setIsLoading(false);
    })();

    const channel = supabase
      .channel('app_settings_changes')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'app_settings' },
        (payload) => {
          const row = (payload.new ?? payload.old) as any;
          if (row?.key === 'feed_enabled' && typeof row?.value === 'boolean') {
            setFeedEnabled(row.value);
          }
        },
      )
      .subscribe();

    return () => {
      mounted = false;
      supabase.removeChannel(channel);
    };
  }, []);

  return (
    <FeatureFlagsContext.Provider value={{ feedEnabled, isLoading }}>
      {children}
    </FeatureFlagsContext.Provider>
  );
};

export const useFeatureFlags = () => useContext(FeatureFlagsContext);