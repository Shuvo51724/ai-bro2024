import { createContext, useContext, ReactNode } from 'react';
import { useAudioCall } from '@/hooks/useAudioCall';

type AudioCallApi = ReturnType<typeof useAudioCall>;

const AudioCallContext = createContext<AudioCallApi | null>(null);

export const AudioCallProvider = ({ children }: { children: ReactNode }) => {
  const api = useAudioCall();
  return <AudioCallContext.Provider value={api}>{children}</AudioCallContext.Provider>;
};

export const useAudioCallContext = () => {
  const ctx = useContext(AudioCallContext);
  if (!ctx) throw new Error('useAudioCallContext must be used within AudioCallProvider');
  return ctx;
};
