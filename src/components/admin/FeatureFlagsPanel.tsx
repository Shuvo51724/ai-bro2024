import { useEffect, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import { Newspaper } from 'lucide-react';

const FeatureFlagsPanel = () => {
  const { toast } = useToast();
  const [feedEnabled, setFeedEnabled] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    (async () => {
      const { data } = await supabase
        .from('app_settings' as any)
        .select('value')
        .eq('key', 'feed_enabled')
        .maybeSingle();
      setFeedEnabled((data as any)?.value ?? true);
    })();
  }, []);

  const toggleFeed = async (next: boolean) => {
    setSaving(true);
    const { error } = await supabase
      .from('app_settings' as any)
      .update({ value: next, updated_at: new Date().toISOString() })
      .eq('key', 'feed_enabled');
    setSaving(false);
    if (error) {
      toast({ title: 'Could not update', description: error.message, variant: 'destructive' });
      return;
    }
    setFeedEnabled(next);
    toast({ title: next ? 'Feed enabled' : 'Feed disabled' });
  };

  return (
    <Card className="bg-card border-border">
      <CardHeader>
        <CardTitle className="font-display text-base">Feature Toggles</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-start justify-between gap-4 rounded-lg bg-secondary/30 p-4">
          <div className="flex gap-3">
            <div className="h-10 w-10 rounded-lg bg-primary/15 text-primary flex items-center justify-center shrink-0">
              <Newspaper className="h-5 w-5" />
            </div>
            <div>
              <p className="font-medium text-sm text-foreground">Feed (Posts & Stories Wall)</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                When disabled, the Feed tab is hidden everywhere and its code is not loaded — keeps the app lighter.
              </p>
            </div>
          </div>
          <Switch
            checked={!!feedEnabled}
            disabled={feedEnabled === null || saving}
            onCheckedChange={toggleFeed}
          />
        </div>
      </CardContent>
    </Card>
  );
};

export default FeatureFlagsPanel;