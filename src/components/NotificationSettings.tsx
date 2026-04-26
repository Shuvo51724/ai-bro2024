import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { Bell, BellOff } from 'lucide-react';
import { useNotificationPreferences } from '@/hooks/useNotificationPreferences';
import { useNotifications } from '@/hooks/useNotifications';
import { useToast } from '@/hooks/use-toast';

const Row = ({
  label,
  description,
  checked,
  onCheckedChange,
  disabled,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onCheckedChange: (v: boolean) => void;
  disabled?: boolean;
}) => (
  <div className="flex items-start justify-between gap-3 py-2">
    <div className="min-w-0">
      <Label className="text-sm font-medium">{label}</Label>
      {description && <p className="text-xs text-muted-foreground mt-0.5">{description}</p>}
    </div>
    <Switch checked={checked} onCheckedChange={onCheckedChange} disabled={disabled} />
  </div>
);

const NotificationSettings = () => {
  const { prefs, update, loading } = useNotificationPreferences();
  const { permission, requestPermission } = useNotifications();
  const { toast } = useToast();

  const handleEnable = async (next: boolean) => {
    if (next && permission !== 'granted') {
      const result = await requestPermission();
      if (result !== 'granted') {
        toast({
          title: 'Permission needed',
          description: 'Allow notifications in your browser to receive alerts.',
          variant: 'destructive',
        });
        return;
      }
    }
    update({ enabled: next });
  };

  return (
    <div className="rounded-xl border border-border bg-secondary/30 p-3">
      <div className="flex items-center gap-2 mb-2">
        {prefs.enabled ? <Bell className="h-4 w-4 text-primary" /> : <BellOff className="h-4 w-4 text-muted-foreground" />}
        <h3 className="text-sm font-display font-semibold">Notifications</h3>
      </div>
      <div className="divide-y divide-border/60">
        <Row
          label="Enable notifications"
          description="Master switch for new message alerts"
          checked={prefs.enabled}
          onCheckedChange={handleEnable}
          disabled={loading}
        />
        <Row
          label="Desktop notifications"
          description="Show OS-level pop-ups"
          checked={prefs.desktop}
          onCheckedChange={(v) => update({ desktop: v })}
          disabled={loading || !prefs.enabled}
        />
        <Row
          label="Sound"
          description="Play a soft chime on new messages"
          checked={prefs.sound}
          onCheckedChange={(v) => update({ sound: v })}
          disabled={loading || !prefs.enabled}
        />
        <Row
          label="Mentions only"
          description="Notify only when someone @mentions you"
          checked={prefs.mentions_only}
          onCheckedChange={(v) => update({ mentions_only: v })}
          disabled={loading || !prefs.enabled}
        />
      </div>
      {permission === 'denied' && (
        <p className="mt-2 text-[11px] text-destructive">
          Notifications are blocked in your browser settings.
        </p>
      )}
    </div>
  );
};

export default NotificationSettings;