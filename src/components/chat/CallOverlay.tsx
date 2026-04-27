import { useEffect } from 'react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Phone, PhoneOff, Mic, MicOff } from 'lucide-react';
import { useAudioCallContext } from '@/contexts/AudioCallContext';
import { cn } from '@/lib/utils';

const fmt = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toString().padStart(2, '0')}`;

const CallOverlay = () => {
  const { state, peer, isMuted, durationSec, acceptCall, declineCall, hangup, toggleMute } = useAudioCallContext();

  useEffect(() => {
    if (state === 'idle' || state === 'ended') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (state === 'ringing') declineCall();
        else hangup();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [state, declineCall, hangup]);

  if (state === 'idle' || state === 'ended' || !peer) return null;

  const status =
    state === 'calling' ? 'Calling…'
    : state === 'ringing' ? 'Incoming voice call'
    : fmt(durationSec);

  return (
    <div className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-background/95 backdrop-blur-md animate-in fade-in">
      <div className="flex flex-col items-center gap-6 px-6 text-center">
        <div className="relative">
          <Avatar className={cn('h-32 w-32 border-4 border-primary/30', state !== 'in_call' && 'animate-pulse')}>
            <AvatarImage src={peer.avatar_url || ''} />
            <AvatarFallback className="text-4xl bg-secondary">
              {peer.username.charAt(0).toUpperCase()}
            </AvatarFallback>
          </Avatar>
        </div>
        <div>
          <h2 className="text-2xl font-display font-semibold text-foreground">{peer.username}</h2>
          <p className="mt-1 text-sm text-muted-foreground tabular-nums">{status}</p>
        </div>

        <div className="mt-8 flex items-center gap-6">
          {state === 'ringing' ? (
            <>
              <Button
                size="icon"
                variant="destructive"
                className="h-16 w-16 rounded-full"
                onClick={declineCall}
                aria-label="Decline call"
              >
                <PhoneOff className="h-6 w-6" />
              </Button>
              <Button
                size="icon"
                className="h-16 w-16 rounded-full bg-online hover:bg-online/90 text-white"
                onClick={acceptCall}
                aria-label="Accept call"
              >
                <Phone className="h-6 w-6" />
              </Button>
            </>
          ) : (
            <>
              {state === 'in_call' && (
                <Button
                  size="icon"
                  variant={isMuted ? 'default' : 'secondary'}
                  className="h-14 w-14 rounded-full"
                  onClick={toggleMute}
                  aria-label={isMuted ? 'Unmute' : 'Mute'}
                >
                  {isMuted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
                </Button>
              )}
              <Button
                size="icon"
                variant="destructive"
                className="h-16 w-16 rounded-full"
                onClick={hangup}
                aria-label="Hang up"
              >
                <PhoneOff className="h-6 w-6" />
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default CallOverlay;
