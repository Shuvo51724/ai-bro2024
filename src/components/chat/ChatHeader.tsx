import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ArrowLeft, Users, User, Settings2, Bell, BellOff } from 'lucide-react';
import { cn } from '@/lib/utils';
import { relationshipLabels, relationshipEmojis } from '@/lib/relationship-themes';
import type { Tables, Database } from '@/integrations/supabase/types';
import { useNotificationPreferences } from '@/hooks/useNotificationPreferences';
import { useToast } from '@/hooks/use-toast';
import CallButton from './CallButton';
import { isUserOnline, usePresenceTick } from '@/lib/presence';

type RelationshipType = Database['public']['Enums']['relationship_type'];

interface ChatHeaderProps {
  isGroup: boolean;
  groupName: string;
  otherUser: Tables<'profiles'> | null;
  participants: { user_id: string; username: string; avatar_url: string | null; is_online: boolean | null; last_seen?: string | null }[];
  isTyping: boolean;
  relationship: RelationshipType;
  onBack?: () => void;
  onViewProfile: (profile: Tables<'profiles'> | null) => void;
  onUpdateRelationship: (rel: RelationshipType) => void;
  showRelSettings: boolean;
  onShowRelSettings: (show: boolean) => void;
  conversationId: string;
  /** Unified online state (matches ✓✓ logic) for direct chats. */
  recipientOnline?: boolean;
  /** Pre-computed subtitle for direct chats: "Online" or "Last seen HH:mm" / "Offline". */
  recipientStatusText?: string;
}

const ChatHeader = ({
  isGroup, groupName, otherUser, participants, isTyping, relationship,
  onBack, onViewProfile, onUpdateRelationship, showRelSettings, onShowRelSettings,
  conversationId, recipientOnline, recipientStatusText,
}: ChatHeaderProps) => {
  usePresenceTick();
  const onlineCount = participants.filter(p => isUserOnline(p as any)).length;
  const { isMuted, toggleMute } = useNotificationPreferences();
  const { toast } = useToast();
  const muted = isMuted(conversationId);

  const handleToggleMute = async () => {
    const nowMuted = await toggleMute(conversationId);
    toast({ title: nowMuted ? 'Muted' : 'Unmuted', description: nowMuted ? 'No alerts for this chat.' : 'You will be notified again.' });
  };

  const typingIndicator = (
    <span className="text-typing flex items-center gap-1">
      typing
      <span className="flex gap-0.5">
        <span className="h-1 w-1 rounded-full bg-typing animate-pulse-dot" />
        <span className="h-1 w-1 rounded-full bg-typing animate-pulse-dot [animation-delay:0.2s]" />
        <span className="h-1 w-1 rounded-full bg-typing animate-pulse-dot [animation-delay:0.4s]" />
      </span>
    </span>
  );

  return (
    <div className="flex items-center gap-2 sm:gap-3 border-b border-border bg-card p-2.5 sm:p-3">
      {onBack && (
        <Button variant="ghost" size="icon" onClick={onBack} className="h-8 w-8 md:hidden">
          <ArrowLeft className="h-4 w-4" />
        </Button>
      )}

      <Button
        variant="ghost"
        size="icon"
        className="h-8 w-8 shrink-0"
        onClick={handleToggleMute}
        title={muted ? 'Unmute notifications' : 'Mute notifications'}
      >
        {muted ? <BellOff className="h-4 w-4 text-muted-foreground" /> : <Bell className="h-4 w-4" />}
      </Button>

      {isGroup ? (
        <>
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/20">
            <Users className="h-5 w-5 text-primary" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="font-medium text-sm text-foreground">{groupName}</p>
            <p className="text-xs text-muted-foreground">
              {isTyping ? typingIndicator : `${participants.length + 1} members${onlineCount > 0 ? `, ${onlineCount} online` : ''}`}
            </p>
          </div>
        </>
      ) : (
        <>
          <div className="relative shrink-0 cursor-pointer" onClick={() => onViewProfile(otherUser)}>
            <Avatar className="h-9 w-9 sm:h-10 sm:w-10">
              <AvatarImage src={otherUser?.avatar_url || ''} />
              <AvatarFallback className="bg-secondary text-secondary-foreground text-sm">
                {otherUser?.username?.charAt(0)?.toUpperCase() || '?'}
              </AvatarFallback>
            </Avatar>
            {recipientOnline && (
              <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-card bg-online" />
            )}
          </div>
          <div className="flex-1 min-w-0 cursor-pointer" onClick={() => onViewProfile(otherUser)}>
            <p className="font-medium text-sm text-foreground truncate">{otherUser?.username}</p>
            <div className="flex items-center gap-1.5 min-w-0">
              <p className="text-xs text-muted-foreground truncate">
                {isTyping ? typingIndicator : (recipientStatusText ?? 'Offline')}
              </p>
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); onShowRelSettings(true); }}
                className="inline-flex shrink-0 items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-medium text-primary hover:bg-primary/25 transition-colors"
                title="Change relationship"
              >
                <span aria-hidden>{relationshipEmojis[relationship][0]}</span>
                <span className="truncate max-w-[90px]">{relationshipLabels[relationship]}</span>
              </button>
            </div>
          </div>

          <Button variant="ghost" size="icon" className="h-8 w-8 hidden sm:inline-flex shrink-0" onClick={() => onViewProfile(otherUser)}>
            <User className="h-4 w-4" />
          </Button>

          <CallButton conversationId={conversationId} otherUser={otherUser} />

          <Popover open={showRelSettings} onOpenChange={onShowRelSettings}>
            <PopoverTrigger asChild>
              <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0">
                <Settings2 className="h-4 w-4" />
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-48 p-2" align="end">
              <p className="text-xs text-muted-foreground mb-2 px-2">Relationship</p>
              {(Object.entries(relationshipLabels) as [RelationshipType, string][]).map(([value, label]) => (
                <button
                  key={value}
                  onClick={() => onUpdateRelationship(value)}
                  className={cn(
                    'w-full text-left px-2 py-1.5 rounded text-sm transition-colors hover:bg-accent',
                    relationship === value && 'bg-accent text-accent-foreground font-medium'
                  )}
                >
                  {label}
                </button>
              ))}
            </PopoverContent>
          </Popover>
        </>
      )}
    </div>
  );
};

export default ChatHeader;
