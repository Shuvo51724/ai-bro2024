import { useState } from 'react';
import { Bell } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useInAppNotifications } from '@/hooks/useInAppNotifications';
import NotificationSheet from './NotificationSheet';

const NotificationBell = () => {
  const [open, setOpen] = useState(false);
  const { notifications, unreadCount, markRead, markAllRead, loading } = useInAppNotifications({ enabled: open });

  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        className="relative h-10 w-10 rounded-full bg-background/70 backdrop-blur shadow-sm border border-border"
        onClick={() => setOpen(true)}
        aria-label="Notifications"
      >
        <Bell className="h-5 w-5" />
        {unreadCount > 0 && (
          <Badge
            className="absolute -top-1 -right-1 h-5 min-w-5 rounded-full px-1.5 text-[10px] flex items-center justify-center bg-destructive text-destructive-foreground border-0"
          >
            {unreadCount > 9 ? '9+' : unreadCount}
          </Badge>
        )}
      </Button>
      <NotificationSheet
        open={open}
        onOpenChange={setOpen}
        notifications={notifications}
        loading={loading}
        onMarkRead={markRead}
        onMarkAllRead={markAllRead}
      />
    </>
  );
};

export default NotificationBell;