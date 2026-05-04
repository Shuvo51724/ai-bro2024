import { useState } from 'react';
import { useTelemetry } from '@/contexts/TelemetryContext';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Shield } from 'lucide-react';

const ConsentBanner = () => {
  const { consent, setConsent } = useTelemetry();
  const [learnOpen, setLearnOpen] = useState(false);

  if (consent !== null) return null;

  return (
    <>
      <div className="fixed bottom-0 inset-x-0 z-[60] p-3 sm:p-4 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto max-w-3xl rounded-2xl border border-border/60 bg-card/95 backdrop-blur-md shadow-xl p-4 sm:p-5 flex flex-col sm:flex-row items-start sm:items-center gap-3">
          <div className="flex items-start gap-3 flex-1">
            <div className="rounded-full bg-primary/15 p-2 shrink-0">
              <Shield className="h-4 w-4 text-primary" />
            </div>
            <div className="text-sm text-foreground/90">
              <p className="font-medium">We use cookies and basic analytics</p>
              <p className="text-muted-foreground text-xs mt-0.5">
                Help us improve by allowing anonymous device and approximate location data.{' '}
                <button onClick={() => setLearnOpen(true)} className="underline underline-offset-2 hover:text-foreground">
                  Learn more
                </button>
              </p>
            </div>
          </div>
          <div className="flex gap-2 w-full sm:w-auto">
            <Button variant="ghost" size="sm" className="flex-1 sm:flex-none" onClick={() => setConsent('declined')}>
              Decline
            </Button>
            <Button size="sm" className="flex-1 sm:flex-none" onClick={() => setConsent('accepted')}>
              Accept
            </Button>
          </div>
        </div>
      </div>

      <Dialog open={learnOpen} onOpenChange={setLearnOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>What we collect</DialogTitle>
            <DialogDescription asChild>
              <div className="space-y-2 text-sm pt-2">
                <p><strong className="text-foreground">If you Accept:</strong> your IP address, approximate country/region (resolved from IP), browser, operating system, device type, and the pages you visit while signed in.</p>
                <p><strong className="text-foreground">If you Decline:</strong> only an anonymous local session id is kept on this device. No IP, no location, no page tracking.</p>
                <p>You can change your choice anytime by clearing site data. We never collect contacts, files, or anything outside this app.</p>
              </div>
            </DialogDescription>
          </DialogHeader>
        </DialogContent>
      </Dialog>
    </>
  );
};

export default ConsentBanner;
