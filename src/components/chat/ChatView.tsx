import { useState, useEffect, useRef, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Send, Paperclip, ArrowLeft, Check, CheckCheck, Settings2, Users, User } from 'lucide-react';
import { cn } from '@/lib/utils';
import { format } from 'date-fns';
import { relationshipThemeClass, relationshipEmojis, relationshipSmartReplies, relationshipLabels } from '@/lib/relationship-themes';
import { motion, AnimatePresence } from 'framer-motion';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import ViewProfileDialog from './ViewProfileDialog';
import type { Tables, Database } from '@/integrations/supabase/types';
import { useToast } from '@/hooks/use-toast';

type Message = Tables<'messages'>;
type RelationshipType = Database['public']['Enums']['relationship_type'];

interface ChatViewProps {
  conversationId: string;
  onBack?: () => void;
}

interface ParticipantProfile {
  user_id: string;
  username: string;
  avatar_url: string | null;
  is_online: boolean | null;
  last_seen: string | null;
}

const ChatView = ({ conversationId, onBack }: ChatViewProps) => {
  const { user } = useAuth();
  const { toast } = useToast();
  const [messages, setMessages] = useState<Message[]>([]);
  const [newMessage, setNewMessage] = useState('');
  const [otherUser, setOtherUser] = useState<Tables<'profiles'> | null>(null);
  const [relationship, setRelationship] = useState<RelationshipType>('friend');
  const [isTyping, setIsTyping] = useState(false);
  const [showRelSettings, setShowRelSettings] = useState(false);
  const [isGroup, setIsGroup] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [participants, setParticipants] = useState<ParticipantProfile[]>([]);
  const [showProfile, setShowProfile] = useState(false);
  const [viewingProfile, setViewingProfile] = useState<Tables<'profiles'> | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const typingTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const scrollToBottom = useCallback(() => {
    setTimeout(() => {
      scrollRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, 100);
  }, []);

  useEffect(() => {
    if (!user || !conversationId) return;

    const fetchData = async () => {
      // Get conversation type
      const { data: convo } = await supabase
        .from('conversations')
        .select('type, name, avatar_url')
        .eq('id', conversationId)
        .single();

      const convIsGroup = convo?.type === 'group';
      setIsGroup(convIsGroup);
      setGroupName(convo?.name || 'Group Chat');

      // Get other participants
      const { data: parts } = await supabase
        .from('conversation_participants')
        .select('user_id')
        .eq('conversation_id', conversationId)
        .neq('user_id', user.id);

      if (parts?.length) {
        const ids = parts.map(p => p.user_id);
        const { data: profiles } = await supabase
          .from('profiles')
          .select('*')
          .in('user_id', ids);

        if (profiles) {
          setParticipants(profiles);
          if (!convIsGroup && profiles.length === 1) {
            setOtherUser(profiles[0]);
            // Get relationship
            const { data: contact } = await supabase
              .from('contacts')
              .select('relationship')
              .eq('user_id', user.id)
              .eq('contact_id', profiles[0].user_id)
              .single();
            if (contact) setRelationship(contact.relationship);
          }
        }
      }

      // Get messages
      const { data: msgs } = await supabase
        .from('messages')
        .select('*')
        .eq('conversation_id', conversationId)
        .order('created_at', { ascending: true });
      setMessages(msgs || []);
      scrollToBottom();

      // Mark messages as seen
      await supabase
        .from('messages')
        .update({ status: 'seen' })
        .eq('conversation_id', conversationId)
        .neq('sender_id', user.id)
        .neq('status', 'seen');
    };

    fetchData();

    // Real-time messages
    const channel = supabase
      .channel(`chat-${conversationId}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'messages',
        filter: `conversation_id=eq.${conversationId}`,
      }, (payload) => {
        const msg = payload.new as Message;
        setMessages(prev => [...prev, msg]);
        scrollToBottom();
        if (msg.sender_id !== user.id) {
          supabase.from('messages').update({ status: 'seen' }).eq('id', msg.id);
        }
      })
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'messages',
        filter: `conversation_id=eq.${conversationId}`,
      }, (payload) => {
        const updated = payload.new as Message;
        setMessages(prev => prev.map(m => m.id === updated.id ? updated : m));
      })
      .subscribe();

    // Typing indicator
    const typingChannel = supabase.channel(`typing-${conversationId}`)
      .on('broadcast', { event: 'typing' }, ({ payload }) => {
        if (payload.user_id !== user.id) {
          setIsTyping(true);
          if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
          typingTimeoutRef.current = setTimeout(() => setIsTyping(false), 2000);
        }
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
      supabase.removeChannel(typingChannel);
    };
  }, [conversationId, user, scrollToBottom]);

  const sendMessage = async (content: string, type: 'text' | 'image' | 'file' = 'text', fileUrl?: string, fileName?: string) => {
    if (!user || (!content.trim() && type === 'text')) return;

    await supabase.from('messages').insert({
      conversation_id: conversationId,
      sender_id: user.id,
      content: type === 'text' ? content.trim() : content,
      message_type: type,
      file_url: fileUrl,
      file_name: fileName,
    });

    await supabase.from('conversations').update({ updated_at: new Date().toISOString() }).eq('id', conversationId);
    setNewMessage('');
  };

  const handleTyping = () => {
    supabase.channel(`typing-${conversationId}`).send({
      type: 'broadcast',
      event: 'typing',
      payload: { user_id: user?.id },
    });
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user) return;
    const path = `${user.id}/${Date.now()}-${file.name}`;
    const { error } = await supabase.storage.from('message-attachments').upload(path, file);
    if (error) {
      toast({ title: 'Upload failed', description: error.message, variant: 'destructive' });
      return;
    }
    const { data: { publicUrl } } = supabase.storage.from('message-attachments').getPublicUrl(path);
    const isImage = file.type.startsWith('image/');
    await sendMessage(file.name, isImage ? 'image' : 'file', publicUrl, file.name);
  };

  const updateRelationship = async (newRel: RelationshipType) => {
    if (!user || !otherUser) return;
    setRelationship(newRel);
    await supabase.from('contacts').upsert({
      user_id: user.id,
      contact_id: otherUser.user_id,
      relationship: newRel,
    }, { onConflict: 'user_id,contact_id' });
    setShowRelSettings(false);
  };

  const getSenderName = (senderId: string) => {
    if (senderId === user?.id) return 'You';
    const p = participants.find(p => p.user_id === senderId);
    return p?.username || 'Unknown';
  };

  const themeClass = isGroup ? '' : relationshipThemeClass[relationship];
  const quickEmojis = isGroup ? ['👍', '😂', '🔥', '💪', '🎉', '❤️'] : relationshipEmojis[relationship];
  const smartReplies = isGroup ? ['Hey everyone!', 'What\'s up?', 'Sounds good!', '😂😂'] : relationshipSmartReplies[relationship];

  const renderMessageStatus = (msg: Message) => {
    if (msg.sender_id !== user?.id) return null;
    switch (msg.status) {
      case 'sent':
        return <Check className="h-3 w-3 text-muted-foreground" />;
      case 'delivered':
        return <CheckCheck className="h-3 w-3 text-muted-foreground" />;
      case 'seen':
        return <CheckCheck className="h-3 w-3 text-primary" />;
    }
  };

  const onlineCount = participants.filter(p => p.is_online).length;

  return (
    <div className={cn('flex h-full flex-col', themeClass)} style={!isGroup ? { backgroundColor: 'hsl(var(--chat-bg))' } : undefined}>
      {/* Header */}
      <div className="flex items-center gap-3 border-b border-border bg-card p-3">
        {onBack && (
          <Button variant="ghost" size="icon" onClick={onBack} className="h-8 w-8 md:hidden">
            <ArrowLeft className="h-4 w-4" />
          </Button>
        )}

        {isGroup ? (
          <>
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/20">
              <Users className="h-5 w-5 text-primary" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="font-medium text-sm text-foreground">{groupName}</p>
              <p className="text-xs text-muted-foreground">
                {isTyping ? (
                  <span className="text-typing flex items-center gap-1">
                    typing
                    <span className="flex gap-0.5">
                      <span className="h-1 w-1 rounded-full bg-typing animate-pulse-dot" />
                      <span className="h-1 w-1 rounded-full bg-typing animate-pulse-dot [animation-delay:0.2s]" />
                      <span className="h-1 w-1 rounded-full bg-typing animate-pulse-dot [animation-delay:0.4s]" />
                    </span>
                  </span>
                ) : (
                  `${participants.length + 1} members${onlineCount > 0 ? `, ${onlineCount} online` : ''}`
                )}
              </p>
            </div>
          </>
        ) : (
          <>
            <div className="relative">
              <Avatar className="h-10 w-10">
                <AvatarImage src={otherUser?.avatar_url || ''} />
                <AvatarFallback className="bg-secondary text-secondary-foreground text-sm">
                  {otherUser?.username?.charAt(0)?.toUpperCase() || '?'}
                </AvatarFallback>
              </Avatar>
              {otherUser?.is_online && (
                <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-card bg-online" />
              )}
            </div>
            <div className="flex-1 min-w-0 cursor-pointer" onClick={() => { setViewingProfile(otherUser); setShowProfile(true); }}>
              <p className="font-medium text-sm text-foreground">{otherUser?.username}</p>
              <p className="text-xs text-muted-foreground">
                {isTyping ? (
                  <span className="text-typing flex items-center gap-1">
                    typing
                    <span className="flex gap-0.5">
                      <span className="h-1 w-1 rounded-full bg-typing animate-pulse-dot" />
                      <span className="h-1 w-1 rounded-full bg-typing animate-pulse-dot [animation-delay:0.2s]" />
                      <span className="h-1 w-1 rounded-full bg-typing animate-pulse-dot [animation-delay:0.4s]" />
                    </span>
                  </span>
                ) : otherUser?.is_online ? 'Online' : otherUser?.last_seen ? `Last seen ${format(new Date(otherUser.last_seen), 'HH:mm')}` : 'Offline'}
              </p>
            </div>

            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => { setViewingProfile(otherUser); setShowProfile(true); }}>
              <User className="h-4 w-4" />
            </Button>
                    <span className="flex gap-0.5">
                      <span className="h-1 w-1 rounded-full bg-typing animate-pulse-dot" />
                      <span className="h-1 w-1 rounded-full bg-typing animate-pulse-dot [animation-delay:0.2s]" />
                      <span className="h-1 w-1 rounded-full bg-typing animate-pulse-dot [animation-delay:0.4s]" />
                    </span>
                  </span>
                ) : otherUser?.is_online ? 'Online' : otherUser?.last_seen ? `Last seen ${format(new Date(otherUser.last_seen), 'HH:mm')}` : 'Offline'}
              </p>
            </div>

            <Popover open={showRelSettings} onOpenChange={setShowRelSettings}>
              <PopoverTrigger asChild>
                <Button variant="ghost" size="icon" className="h-8 w-8">
                  <Settings2 className="h-4 w-4" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-48 p-2" align="end">
                <p className="text-xs text-muted-foreground mb-2 px-2">Relationship</p>
                {(Object.entries(relationshipLabels) as [RelationshipType, string][]).map(([value, label]) => (
                  <button
                    key={value}
                    onClick={() => updateRelationship(value)}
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

      {/* Messages */}
      <ScrollArea className="flex-1 p-4 scrollbar-thin">
        <div className="space-y-3">
          <AnimatePresence>
            {messages.map((msg) => {
              const isMine = msg.sender_id === user?.id;
              return (
                <motion.div
                  key={msg.id}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className={cn('flex', isMine ? 'justify-end' : 'justify-start')}
                >
                  {/* Show avatar for other users in group */}
                  {isGroup && !isMine && (
                    <Avatar className="h-7 w-7 mr-2 mt-1 shrink-0">
                      <AvatarFallback className="bg-secondary text-secondary-foreground text-[10px]">
                        {getSenderName(msg.sender_id).charAt(0).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                  )}
                  <div
                    className={cn(
                      'max-w-[75%] rounded-2xl px-4 py-2.5 text-sm',
                      isMine
                        ? 'bg-chat-bubble-sent text-chat-bubble-sent-fg rounded-br-md'
                        : 'bg-chat-bubble-received text-chat-bubble-received-fg rounded-bl-md'
                    )}
                  >
                    {/* Show sender name in group */}
                    {isGroup && !isMine && (
                      <p className="text-[11px] font-semibold text-primary mb-0.5">{getSenderName(msg.sender_id)}</p>
                    )}
                    {msg.message_type === 'image' && msg.file_url && (
                      <img src={msg.file_url} alt="" className="rounded-lg mb-1 max-w-full max-h-60 object-cover" />
                    )}
                    {msg.message_type === 'file' && msg.file_url && (
                      <a href={msg.file_url} target="_blank" rel="noreferrer" className="underline text-xs">
                        📎 {msg.file_name || 'File'}
                      </a>
                    )}
                    {msg.content && msg.message_type === 'text' && <p className="break-words">{msg.content}</p>}
                    <div className={cn('flex items-center gap-1 mt-1', isMine ? 'justify-end' : 'justify-start')}>
                      <span className="text-[10px] opacity-70">
                        {format(new Date(msg.created_at), 'HH:mm')}
                      </span>
                      {renderMessageStatus(msg)}
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>
          <div ref={scrollRef} />
        </div>
      </ScrollArea>

      {/* Smart replies */}
      <div className="flex gap-2 px-4 py-2 overflow-x-auto scrollbar-thin">
        {smartReplies.map((reply) => (
          <button
            key={reply}
            onClick={() => sendMessage(reply)}
            className="shrink-0 rounded-full bg-secondary px-3 py-1 text-xs text-secondary-foreground hover:bg-secondary/80 transition-colors"
          >
            {reply}
          </button>
        ))}
      </div>

      {/* Input */}
      <div className="border-t border-border bg-card p-3">
        <div className="flex gap-1 mb-2">
          {quickEmojis.map((emoji) => (
            <button
              key={emoji}
              onClick={() => setNewMessage(prev => prev + emoji)}
              className="rounded-md p-1.5 hover:bg-secondary transition-colors text-lg"
            >
              {emoji}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0" onClick={() => fileInputRef.current?.click()}>
            <Paperclip className="h-4 w-4" />
          </Button>
          <input ref={fileInputRef} type="file" onChange={handleFileUpload} className="hidden" />
          <Input
            placeholder="Type a message..."
            value={newMessage}
            onChange={(e) => {
              setNewMessage(e.target.value);
              handleTyping();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                sendMessage(newMessage);
              }
            }}
            className="bg-secondary/50 border-0"
          />
          <Button
            size="icon"
            className="h-9 w-9 shrink-0 rounded-full"
            onClick={() => sendMessage(newMessage)}
            disabled={!newMessage.trim()}
          >
            <Send className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
  );
};

export default ChatView;
