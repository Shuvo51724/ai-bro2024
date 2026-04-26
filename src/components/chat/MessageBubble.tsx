import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { cn } from '@/lib/utils';
import { format } from 'date-fns';
import { Check, CheckCheck, Reply, Trash2, Ban } from 'lucide-react';
import { motion } from 'framer-motion';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import type { Database } from '@/integrations/supabase/types';
import LazyImage from '@/components/ui/LazyImage';
import MediaEmbed from './MediaEmbed';
import { findFirstEmbed } from '@/lib/media-utils';

type MessageStatus = Database['public']['Enums']['message_status'];

export interface ChatMessage {
  id: string;
  content: string | null;
  sender_id: string;
  created_at: string;
  message_type: string;
  file_url: string | null;
  file_name: string | null;
  status: MessageStatus;
  reply_to: string | null;
  is_deleted: boolean;
}

interface SeenByUser {
  user_id: string;
  username: string;
  avatar_url: string | null;
}

interface MessageBubbleProps {
  msg: ChatMessage;
  isMine: boolean;
  isGroup: boolean;
  senderName: string;
  replyMessage?: ChatMessage | null;
  seenBy?: SeenByUser[];
  onReply: (msg: ChatMessage) => void;
  onUnsend: (msgId: string) => void;
  onDeleteForMe: (msgId: string) => void;
  onScrollToMessage?: (msgId: string) => void;
  userId?: string;
  mentionedUsernames?: string[];
}

const renderMentions = (text: string, mentionedUsernames: string[]) => {
  if (!mentionedUsernames.length) return text;
  const regex = new RegExp(`(@(?:${mentionedUsernames.join('|')}))`, 'gi');
  const parts = text.split(regex);
  return parts.map((part, i) =>
    regex.test(part) ? (
      <span key={i} className="font-semibold text-primary">{part}</span>
    ) : part
  );
};

const MessageBubble = ({
  msg, isMine, isGroup, senderName, replyMessage, seenBy,
  onReply, onUnsend, onDeleteForMe, onScrollToMessage, userId, mentionedUsernames = [],
}: MessageBubbleProps) => {
  const renderStatus = () => {
    if (msg.sender_id !== userId) return null;
    switch (msg.status) {
      case 'sent': return <Check className="h-3 w-3 text-muted-foreground" />;
      case 'delivered': return <CheckCheck className="h-3 w-3 text-muted-foreground" />;
      case 'seen': return <CheckCheck className="h-3 w-3 text-primary" />;
    }
  };

  if (msg.is_deleted) {
    return (
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        className={cn('flex w-full min-w-0', isMine ? 'justify-end' : 'justify-start')}
      >
        <div className="max-w-[85%] sm:max-w-[70%] min-w-0 w-fit rounded-2xl px-3.5 sm:px-4 py-2.5 text-[15px] sm:text-sm bg-muted/50 italic text-muted-foreground rounded-br-md">
          <p className="flex items-center gap-1.5 break-words [overflow-wrap:anywhere]">
            <Ban className="h-3.5 w-3.5" />
            This message was removed
          </p>
          <span className="text-[10px] opacity-70 block text-right mt-1">
            {format(new Date(msg.created_at), 'HH:mm')}
          </span>
        </div>
      </motion.div>
    );
  }

  const embed = msg.message_type === 'text' && msg.content ? findFirstEmbed(msg.content) : null;

  return (
    <motion.div
      id={`msg-${msg.id}`}
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className={cn('flex group/msg w-full min-w-0', isMine ? 'justify-end' : 'justify-start')}
    >
      {isGroup && !isMine && (
        <Avatar className="h-7 w-7 mr-2 mt-1 shrink-0">
          <AvatarFallback className="bg-secondary text-secondary-foreground text-[10px]">
            {senderName.charAt(0).toUpperCase()}
          </AvatarFallback>
        </Avatar>
      )}

      <div className="relative max-w-[85%] sm:max-w-[70%] min-w-0 w-fit">
        {/* Context menu — mobile: inside corner, sm+: outside the bubble */}
        <div className={cn(
          'absolute z-10 flex items-center gap-0.5 opacity-0 group-hover/msg:opacity-100 focus-within:opacity-100 transition-opacity',
          isMine
            ? 'top-1 right-1 sm:top-0 sm:right-auto sm:-left-20'
            : 'top-1 left-1 sm:top-0 sm:left-auto sm:-right-20'
        )}>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="h-7 w-7 rounded-full bg-card/80 backdrop-blur flex items-center justify-center shadow-sm border border-border hover:bg-accent transition-colors">
                <span className="text-xs">⋯</span>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align={isMine ? 'end' : 'start'} className="w-40">
              <DropdownMenuItem onClick={() => onReply(msg)}>
                <Reply className="h-3.5 w-3.5 mr-2" /> Reply
              </DropdownMenuItem>
              {isMine && (
                <DropdownMenuItem onClick={() => onUnsend(msg.id)} className="text-destructive">
                  <Ban className="h-3.5 w-3.5 mr-2" /> Unsend
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onClick={() => onDeleteForMe(msg.id)} className="text-destructive">
                <Trash2 className="h-3.5 w-3.5 mr-2" /> Delete for me
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <div
          className={cn(
            'rounded-2xl px-3.5 sm:px-4 py-2.5 text-[15px] sm:text-sm leading-relaxed min-w-0',
            isMine
              ? 'bg-chat-bubble-sent text-chat-bubble-sent-fg rounded-br-md'
              : 'bg-chat-bubble-received text-chat-bubble-received-fg rounded-bl-md'
          )}
        >
          {isGroup && !isMine && (
            <p className="text-[11px] font-semibold text-primary mb-0.5">{senderName}</p>
          )}

          {/* Reply preview */}
          {replyMessage && (
            <button
              onClick={() => onScrollToMessage?.(replyMessage.id)}
              className={cn(
                'w-full min-w-0 text-left rounded-lg px-3 py-1.5 mb-2 border-l-2 border-primary/60 text-[11px] leading-snug',
                isMine ? 'bg-black/10' : 'bg-white/10'
              )}
            >
              <p className="font-semibold text-primary/80 break-words [overflow-wrap:anywhere] line-clamp-1">
                {replyMessage.sender_id === userId ? 'You' : senderName}
              </p>
              <p className="opacity-80 break-words [overflow-wrap:anywhere] line-clamp-2">
                {replyMessage.is_deleted ? 'This message was removed' : (replyMessage.content || `📎 ${replyMessage.message_type}`)}
              </p>
            </button>
          )}

          {msg.message_type === 'image' && msg.file_url && (
            <LazyImage
              src={msg.file_url}
              alt={msg.file_name || 'Image'}
              wrapperClassName="rounded-lg mb-1 max-w-[260px] sm:max-w-[320px]"
              aspectRatio={4 / 3}
              className="object-cover"
              sizes="(max-width: 640px) 70vw, 320px"
            />
          )}
          {embed && (
            <div className="mt-1 mb-1 w-full max-w-[260px] sm:max-w-[360px] min-w-0">
              <MediaEmbed embed={embed} />
            </div>
          )}
          {msg.message_type === 'file' && msg.file_url && (
            <a href={msg.file_url} target="_blank" rel="noreferrer" className="underline text-xs break-all [overflow-wrap:anywhere]">
              📎 {msg.file_name || 'File'}
            </a>
          )}
          {msg.content && msg.message_type === 'text' && (
            <p className="whitespace-normal break-words [overflow-wrap:anywhere] [word-break:break-word]">
              {renderMentions(msg.content, mentionedUsernames)}
            </p>
          )}

          <div className={cn('flex items-center gap-1 mt-1', isMine ? 'justify-end' : 'justify-start')}>
            <span className="text-[10px] opacity-70">
              {format(new Date(msg.created_at), 'HH:mm')}
            </span>
            {renderStatus()}
          </div>
        </div>

        {/* Seen by avatars (Messenger style) */}
        {isMine && seenBy && seenBy.length > 0 && (
          <div className="flex justify-end -space-x-1 mt-1 pr-1">
            {seenBy.slice(0, 5).map(u => (
              <Avatar key={u.user_id} className="h-4 w-4 border border-card">
                <AvatarImage src={u.avatar_url || ''} />
                <AvatarFallback className="text-[6px] bg-secondary">
                  {u.username.charAt(0).toUpperCase()}
                </AvatarFallback>
              </Avatar>
            ))}
            {seenBy.length > 5 && (
              <span className="text-[9px] text-muted-foreground ml-1">+{seenBy.length - 5}</span>
            )}
          </div>
        )}
      </div>
    </motion.div>
  );
};

export default MessageBubble;
