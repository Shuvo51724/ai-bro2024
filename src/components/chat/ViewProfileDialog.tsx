import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Copy, Check } from 'lucide-react';
import { useState } from 'react';
import { safeFormat } from '@/lib/date-utils';
import type { Tables } from '@/integrations/supabase/types';
import { isUserOnline, usePresenceTick } from '@/lib/presence';

type Profile = Tables<'profiles'>;

interface ViewProfileDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  profile: Profile | null;
}

const ViewProfileDialog = ({ open, onOpenChange, profile }: ViewProfileDialogProps) => {
  const [copied, setCopied] = useState(false);
  usePresenceTick();
  const online = isUserOnline(profile);

  if (!profile) return null;

  const copyId = () => {
    navigator.clipboard.writeText(profile.unique_id);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm bg-card">
        <DialogHeader>
          <DialogTitle className="font-display">User Profile</DialogTitle>
        </DialogHeader>

        <div className="flex flex-col items-center gap-4 py-4">
          <div className="relative">
            <Avatar className="h-24 w-24">
              <AvatarImage src={profile.avatar_url || ''} />
              <AvatarFallback className="bg-primary/20 text-primary text-2xl">
                {profile.username.charAt(0).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            {online && (
              <span className="absolute bottom-1 right-1 h-4 w-4 rounded-full border-3 border-card bg-online" />
            )}
          </div>

          <div className="text-center space-y-1">
            <h3 className="text-lg font-semibold text-foreground">{profile.username}</h3>
            <button
              onClick={copyId}
              className="inline-flex items-center gap-1.5 rounded-full bg-secondary px-3 py-1 text-xs font-mono text-muted-foreground hover:text-foreground transition-colors"
            >
              {profile.unique_id}
              {copied ? <Check className="h-3 w-3 text-online" /> : <Copy className="h-3 w-3" />}
            </button>
          </div>

          <Badge variant={online ? 'default' : 'secondary'} className="text-xs">
            {online ? 'Online' : profile.last_seen ? `Last seen ${safeFormat(profile.last_seen, 'MMM d, HH:mm')}` : 'Offline'}
          </Badge>

          {profile.status && (
            <div className="w-full rounded-lg bg-secondary/30 p-3 text-center">
              <p className="text-xs text-muted-foreground mb-0.5">Status</p>
              <p className="text-sm text-foreground">{profile.status}</p>
            </div>
          )}

          {profile.bio && (
            <div className="w-full rounded-lg bg-secondary/30 p-3 text-center">
              <p className="text-xs text-muted-foreground mb-0.5">Bio</p>
              <p className="text-sm text-foreground">{profile.bio}</p>
            </div>
          )}

          <p className="text-xs text-muted-foreground">
            Joined {safeFormat(profile.created_at, 'MMM d, yyyy')}
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default ViewProfileDialog;
