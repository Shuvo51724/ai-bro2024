import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

const EMOJIS = ['❤️', '😂', '👍', '😮', '😢', '🔥'];

interface ReactionPickerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (emoji: string) => void;
  align?: 'start' | 'center' | 'end';
  side?: 'top' | 'bottom' | 'left' | 'right';
  children: React.ReactNode;
}

const ReactionPicker = ({
  open,
  onOpenChange,
  onPick,
  align = 'center',
  side = 'top',
  children,
}: ReactionPickerProps) => {
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent
        side={side}
        align={align}
        className="w-auto rounded-full border border-border bg-card/95 backdrop-blur p-1 shadow-lg"
      >
        <div className="flex items-center gap-0.5">
          {EMOJIS.map((e) => (
            <button
              key={e}
              type="button"
              onClick={() => {
                onPick(e);
                onOpenChange(false);
              }}
              className={cn(
                'h-9 w-9 flex items-center justify-center rounded-full text-xl',
                'hover:bg-accent transition-transform active:scale-90 hover:scale-110',
              )}
              aria-label={`React ${e}`}
            >
              {e}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
};

export default ReactionPicker;