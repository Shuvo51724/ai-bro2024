import { Button } from '@/components/ui/button';
import { Phone } from 'lucide-react';
import { useAudioCallContext } from '@/contexts/AudioCallContext';
import type { Tables } from '@/integrations/supabase/types';
import { useToast } from '@/hooks/use-toast';

interface CallButtonProps {
  conversationId: string;
  otherUser: Pick<Tables<'profiles'>, 'user_id' | 'username' | 'avatar_url'> | null;
}

const CallButton = ({ conversationId, otherUser }: CallButtonProps) => {
  const { startCall, state } = useAudioCallContext();
  const { toast } = useToast();
  if (!otherUser) return null;
  const handleCall = async () => {
    if (state !== 'idle') {
      toast({ title: 'Already in a call', description: 'End the current call first.' });
      return;
    }
    await startCall(conversationId, otherUser);
  };
  return (
    <Button
      variant="ghost"
      size="icon"
      className="h-8 w-8 shrink-0"
      onClick={handleCall}
      title="Voice call"
      aria-label="Voice call"
    >
      <Phone className="h-4 w-4" />
    </Button>
  );
};

export default CallButton;
