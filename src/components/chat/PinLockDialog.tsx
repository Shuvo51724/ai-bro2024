import { useState, useEffect, useRef } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import { Lock, Eye, EyeOff } from 'lucide-react';

interface PinLockDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: 'set' | 'verify' | 'change';
  onSuccess?: () => void;
}

const PinLockDialog = ({ open, onOpenChange, mode, onSuccess }: PinLockDialogProps) => {
  const { profile, refreshProfile } = useAuth();
  const { toast } = useToast();
  const [pin, setPin] = useState(['', '', '', '']);
  const [confirmPin, setConfirmPin] = useState(['', '', '', '']);
  const [step, setStep] = useState<'enter' | 'confirm'>('enter');
  const [showPin, setShowPin] = useState(false);
  const [error, setError] = useState('');
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);
  const confirmRefs = useRef<(HTMLInputElement | null)[]>([]);

  useEffect(() => {
    if (open) {
      setPin(['', '', '', '']);
      setConfirmPin(['', '', '', '']);
      setStep('enter');
      setError('');
      setTimeout(() => inputRefs.current[0]?.focus(), 100);
    }
  }, [open]);

  const handleDigit = (index: number, value: string, isConfirm = false) => {
    if (!/^\d?$/.test(value)) return;
    const arr = isConfirm ? [...confirmPin] : [...pin];
    arr[index] = value;
    isConfirm ? setConfirmPin(arr) : setPin(arr);
    setError('');

    if (value && index < 3) {
      const refs = isConfirm ? confirmRefs : inputRefs;
      refs.current[index + 1]?.focus();
    }
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent, isConfirm = false) => {
    if (e.key === 'Backspace') {
      const arr = isConfirm ? [...confirmPin] : [...pin];
      if (!arr[index] && index > 0) {
        const refs = isConfirm ? confirmRefs : inputRefs;
        refs.current[index - 1]?.focus();
      }
    }
  };

  const handleSubmit = async () => {
    const pinStr = pin.join('');

    if (mode === 'verify') {
      if (pinStr === profile?.chat_pin) {
        onSuccess?.();
        onOpenChange(false);
      } else {
        setError('Incorrect PIN');
        setPin(['', '', '', '']);
        inputRefs.current[0]?.focus();
      }
      return;
    }

    // Set or change mode
    if (step === 'enter') {
      if (pinStr.length < 4) { setError('Enter 4 digits'); return; }
      setStep('confirm');
      setTimeout(() => confirmRefs.current[0]?.focus(), 100);
      return;
    }

    const confirmStr = confirmPin.join('');
    if (pinStr !== confirmStr) {
      setError('PINs do not match');
      setConfirmPin(['', '', '', '']);
      confirmRefs.current[0]?.focus();
      return;
    }

    const { error: dbError } = await supabase
      .from('profiles')
      .update({ chat_pin: pinStr })
      .eq('user_id', profile?.user_id || '');

    if (dbError) {
      setError('Failed to save PIN');
      return;
    }

    await refreshProfile();
    toast({ title: mode === 'set' ? 'PIN set!' : 'PIN changed!' });
    onSuccess?.();
    onOpenChange(false);
  };

  const renderPinInputs = (values: string[], isConfirm: boolean) => (
    <div className="flex gap-3 justify-center">
      {values.map((v, i) => (
        <input
          key={i}
          ref={(el) => {
            const refs = isConfirm ? confirmRefs : inputRefs;
            refs.current[i] = el;
          }}
          type={showPin ? 'text' : 'password'}
          inputMode="numeric"
          maxLength={1}
          value={v}
          onChange={(e) => handleDigit(i, e.target.value, isConfirm)}
          onKeyDown={(e) => handleKeyDown(i, e, isConfirm)}
          className="h-14 w-12 rounded-xl bg-secondary text-center text-2xl font-bold text-foreground border-2 border-transparent focus:border-primary focus:outline-none transition-colors"
        />
      ))}
    </div>
  );

  const title = mode === 'verify' ? 'Enter PIN' : mode === 'set' ? 'Set Chat PIN' : 'Change PIN';
  const desc = mode === 'verify'
    ? 'Enter your 4-digit PIN to access hidden chats'
    : step === 'enter'
      ? 'Choose a 4-digit PIN to lock your chats'
      : 'Confirm your PIN';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xs bg-card">
        <DialogHeader className="items-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 mb-2">
            <Lock className="h-7 w-7 text-primary" />
          </div>
          <DialogTitle className="font-display">{title}</DialogTitle>
          <DialogDescription className="text-center">{desc}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {step === 'enter' && renderPinInputs(pin, false)}
          {step === 'confirm' && renderPinInputs(confirmPin, true)}

          {error && (
            <p className="text-center text-sm text-destructive">{error}</p>
          )}

          <button
            onClick={() => setShowPin(!showPin)}
            className="flex items-center gap-1.5 mx-auto text-xs text-muted-foreground hover:text-foreground transition-colors"
          >
            {showPin ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
            {showPin ? 'Hide' : 'Show'} PIN
          </button>

          <Button onClick={handleSubmit} className="w-full">
            {mode === 'verify' ? 'Unlock' : step === 'enter' ? 'Next' : 'Confirm'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default PinLockDialog;
