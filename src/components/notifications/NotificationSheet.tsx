import { useNavigate } from 'react-router-dom';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Heart, MessageCircle, Eye, Smile, AtSign, CheckCheck } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import type { AppNotification } from '@/hooks/useInAppNotifications';
import { cn } from '@/lib/utils';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  notifications: AppNotification[];
  loading: boolean;
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
}

const typeIcon = (type: AppNotification['type']) => {
  switch (type) {
    case 'post_like': return Heart;
    case 'post_comment': return MessageCircle;
    case 'story_view': return Eye;
    case 'story_reaction': return Smile;
    case 'message_mention': return AtSign;
    case 'comment_reaction': return Smile;
  }
};

const typeText = (n: AppNotification) => {
  const who = n.actor?.username ?? 'Someone';
  switch (n.type) {
    case 'post_like': return `${who} reacted ${n.emoji ?? '❤️'} to your post`;
    case 'post_comment': return `${who} commented: "${n.preview ?? ''}"`;
    case 'story_view': return `${who} viewed your story`;
    case 'story_reaction': return `${who} reacted ${n.emoji ?? '❤️'} to your story`;
    case 'message_mention': return `${who} mentioned you`;
    case 'comment_reaction': return `${who} reacted ${n.emoji ?? '❤️'} to your comment`;
  }
};

const safeAgo = (iso: string) => {
  try { return formatDistanceToNow(new Date(iso), { addSuffix: true }); } catch { return ''; }
};

const NotificationSheet = ({ open, onOpenChange, notifications, loading, onMarkRead, onMarkAllRead }: Props) => {
  const navigate = useNavigate();

  const handleClick = (n: AppNotification) => {
    if (!n.read) onMarkRead(n.id);
    onOpenChange(false);
    if (n.type === 'post_like' || n.type === 'post_comment' || n.type === 'comment_reaction') {
      navigate(`/feed?post=${n.post_id}`);
    } else if (n.type === 'story_view' || n.type === 'story_reaction') {
      navigate('/');
    } else if (n.type === 'message_mention' && n.conversation_id) {
      navigate(`/?c=${n.conversation_id}`);
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full sm:max-w-md p-0 flex flex-col">
        <SheetHeader className="px-4 py-3 border-b border-border flex-row items-center justify-between space-y-0">
          <SheetTitle>Notifications</SheetTitle>
          {notifications.some((n) => !n.read) && (
            <Button variant="ghost" size="sm" onClick={onMarkAllRead} className="gap-1.5 text-xs">
              <CheckCheck className="h-3.5 w-3.5" /> Mark all read
            </Button>
          )}
        </SheetHeader>
        <ScrollArea className="flex-1">
          {loading ? (
            <div className="p-6 text-center text-sm text-muted-foreground">Loading…</div>
          ) : notifications.length === 0 ? (
            <div className="p-10 text-center text-sm text-muted-foreground">
              You're all caught up.
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {notifications.map((n) => {
                const Icon = typeIcon(n.type);
                return (
                  <li key={n.id}>
                    <button
                      type="button"
                      onClick={() => handleClick(n)}
                      className={cn(
                        'flex w-full items-start gap-3 p-3 text-left hover:bg-muted/50 transition-colors',
                        !n.read && 'bg-primary/5',
                      )}
                    >
                      <div className="relative shrink-0">
                        <Avatar className="h-10 w-10">
                          <AvatarImage src={n.actor?.avatar_url ?? ''} />
                          <AvatarFallback>{(n.actor?.username ?? '?').slice(0,1).toUpperCase()}</AvatarFallback>
                        </Avatar>
                        <span className="absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-primary text-primary-foreground">
                          <Icon className="h-3 w-3" />
                        </span>
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm leading-snug break-words">{typeText(n)}</p>
                        <p className="text-[11px] text-muted-foreground mt-0.5">{safeAgo(n.created_at)}</p>
                      </div>
                      {!n.read && <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-primary" />}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </ScrollArea>
      </SheetContent>
    </Sheet>
  );
};

export default NotificationSheet;