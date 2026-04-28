import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Mic, X, Send } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';

interface VoiceRecorderProps {
  onSend: (blob: Blob, durationMs: number) => Promise<void> | void;
  onCancel: () => void;
}

const MAX_MS = 5 * 60 * 1000;

const fmt = (ms: number) => {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r.toString().padStart(2, '0')}`;
};

const VoiceRecorder = ({ onSend, onCancel }: VoiceRecorderProps) => {
  const { toast } = useToast();
  const [elapsed, setElapsed] = useState(0);
  const [ready, setReady] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const startRef = useRef<number>(0);
  const streamRef = useRef<MediaStream | null>(null);
  const tickRef = useRef<number | null>(null);
  const cancelledRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (cancelled) {
          stream.getTracks().forEach(t => t.stop());
          return;
        }
        streamRef.current = stream;
        const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : '';
        const rec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
        recorderRef.current = rec;
        rec.ondataavailable = (e) => { if (e.data.size) chunksRef.current.push(e.data); };
        rec.onstop = () => {
          streamRef.current?.getTracks().forEach(t => t.stop());
          if (cancelledRef.current) return;
          // Strip codec suffix so Storage's MIME allowlist accepts the upload.
          const cleanType = (rec.mimeType || 'audio/webm').split(';')[0].trim() || 'audio/webm';
          const blob = new Blob(chunksRef.current, { type: cleanType });
          const dur = Date.now() - startRef.current;
          onSend(blob, dur);
        };
        startRef.current = Date.now();
        rec.start();
        setReady(true);
        tickRef.current = window.setInterval(() => {
          const e = Date.now() - startRef.current;
          setElapsed(e);
          if (e >= MAX_MS) stop();
        }, 200);
      } catch (err: any) {
        toast({
          title: 'Microphone unavailable',
          description: err?.message || 'Please allow microphone access.',
          variant: 'destructive',
        });
        onCancel();
      }
    })();
    return () => {
      cancelled = true;
      if (tickRef.current) clearInterval(tickRef.current);
      try { recorderRef.current?.state === 'recording' && recorderRef.current.stop(); } catch {}
      streamRef.current?.getTracks().forEach(t => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stop = () => {
    if (tickRef.current) clearInterval(tickRef.current);
    cancelledRef.current = false;
    try { recorderRef.current?.state === 'recording' && recorderRef.current.stop(); } catch {}
  };

  const cancel = () => {
    cancelledRef.current = true;
    if (tickRef.current) clearInterval(tickRef.current);
    try { recorderRef.current?.state === 'recording' && recorderRef.current.stop(); } catch {}
    onCancel();
  };

  return (
    <div className="flex items-center gap-2 flex-1 min-w-0 rounded-full bg-secondary/50 px-3 py-1.5">
      <span className="relative flex h-2.5 w-2.5 shrink-0">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-destructive opacity-75" />
        <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-destructive" />
      </span>
      <Mic className="h-4 w-4 text-destructive shrink-0" />
      <span className="text-sm tabular-nums flex-1 min-w-0">
        {ready ? fmt(elapsed) : 'Starting…'}
      </span>
      <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" onClick={cancel} aria-label="Cancel recording">
        <X className="h-4 w-4" />
      </Button>
      <Button size="icon" className="h-8 w-8 shrink-0 rounded-full" onClick={stop} aria-label="Send voice message" disabled={!ready}>
        <Send className="h-4 w-4" />
      </Button>
    </div>
  );
};

export default VoiceRecorder;
