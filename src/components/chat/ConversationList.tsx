import { useState, useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Search, Plus, Moon, Sun, LogOut, Users } from 'lucide-react';
import { useTheme } from '@/contexts/ThemeContext';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { formatDistanceToNow } from 'date-fns';
import SearchUsersDialog from './SearchUsersDialog';
import CreateGroupDialog from './CreateGroupDialog';
import UserProfileSheet from './UserProfileSheet';

interface ConversationItem {
  id: string;
  type: 'direct' | 'group';
  name?: string | null;
  avatarUrl?: string | null;
  otherUser?: {
    user_id: string;
    username: string;
    avatar_url: string | null;
    is_online: boolean | null;
    last_seen: string | null;
    unique_id: string;
  };
  participantNames?: string[];
  lastMessage?: {
    content: string | null;
    created_at: string;
    sender_id: string;
  };
}

interface ConversationListProps {
  activeConversation: string | null;
  onSelectConversation: (id: string) => void;
}

const ConversationList = ({ activeConversation, onSelectConversation }: ConversationListProps) => {
  const { user, profile, signOut } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [showSearch, setShowSearch] = useState(false);
  const [showGroup, setShowGroup] = useState(false);
  const [showProfile, setShowProfile] = useState(false);

  const fetchConversations = async () => {
    if (!user) return;

    const { data: participations } = await supabase
      .from('conversation_participants')
      .select('conversation_id')
      .eq('user_id', user.id);

    if (!participations?.length) return;

    const convIds = participations.map(p => p.conversation_id);
    const items: ConversationItem[] = [];

    // Fetch conversation metadata
    const { data: convos } = await supabase
      .from('conversations')
      .select('id, type, name, avatar_url')
      .in('id', convIds);

    const convoMap = new Map((convos || []).map(c => [c.id, c]));

    for (const convId of convIds) {
      const convo = convoMap.get(convId);
      const isGroup = convo?.type === 'group';

      const { data: otherParticipants } = await supabase
        .from('conversation_participants')
        .select('user_id')
        .eq('conversation_id', convId)
        .neq('user_id', user.id);

      if (!otherParticipants?.length && !isGroup) continue;

      const { data: lastMsg } = await supabase
        .from('messages')
        .select('content, created_at, sender_id')
        .eq('conversation_id', convId)
        .order('created_at', { ascending: false })
        .limit(1)
        .single();

      if (isGroup) {
        // Get participant names for group display
        const otherIds = (otherParticipants || []).map(p => p.user_id);
        const { data: profiles } = await supabase
          .from('profiles')
          .select('username')
          .in('user_id', otherIds);

        items.push({
          id: convId,
          type: 'group',
          name: convo?.name,
          avatarUrl: convo?.avatar_url,
          participantNames: (profiles || []).map(p => p.username),
          lastMessage: lastMsg || undefined,
        });
      } else {
        const otherUserId = otherParticipants![0].user_id;
        const { data: otherProfile } = await supabase
          .from('profiles')
          .select('user_id, username, avatar_url, is_online, last_seen, unique_id')
          .eq('user_id', otherUserId)
          .single();

        if (otherProfile) {
          items.push({
            id: convId,
            type: 'direct',
            otherUser: otherProfile,
            lastMessage: lastMsg || undefined,
          });
        }
      }
    }

    items.sort((a, b) => {
      const aTime = a.lastMessage?.created_at || '0';
      const bTime = b.lastMessage?.created_at || '0';
      return bTime.localeCompare(aTime);
    });

    setConversations(items);
  };

  useEffect(() => {
    fetchConversations();

    const channel = supabase
      .channel('conversations-list')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, () => {
        fetchConversations();
      })
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [user]);

  const getDisplayName = (conv: ConversationItem) => {
    if (conv.type === 'group') return conv.name || 'Group Chat';
    return conv.otherUser?.username || 'Unknown';
  };

  const filtered = conversations.filter(c =>
    getDisplayName(c).toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="flex h-full flex-col border-r border-border bg-card">
      {/* Header */}
      <div className="flex items-center justify-between p-4 border-b border-border">
        <div className="flex items-center gap-3 cursor-pointer" onClick={() => setShowProfile(true)}>
          <Avatar className="h-10 w-10">
            <AvatarImage src={profile?.avatar_url || ''} />
            <AvatarFallback className="bg-primary text-primary-foreground text-sm">
              {profile?.username?.charAt(0)?.toUpperCase() || '?'}
            </AvatarFallback>
          </Avatar>
          <div>
            <p className="font-semibold text-sm text-foreground">{profile?.username}</p>
            <p className="text-xs text-muted-foreground">{profile?.unique_id}</p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon" onClick={toggleTheme} className="h-8 w-8">
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </Button>
          <Button variant="ghost" size="icon" onClick={() => setShowGroup(true)} className="h-8 w-8" title="Create group">
            <Users className="h-4 w-4" />
          </Button>
          <Button variant="ghost" size="icon" onClick={() => setShowSearch(true)} className="h-8 w-8">
            <Plus className="h-4 w-4" />
          </Button>
          <Button variant="ghost" size="icon" onClick={signOut} className="h-8 w-8">
            <LogOut className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* Search */}
      <div className="p-3">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search conversations..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9 bg-secondary/50 border-0 h-9"
          />
        </div>
      </div>

      {/* Conversation items */}
      <ScrollArea className="flex-1 scrollbar-thin">
        <div className="px-2">
          {filtered.map((conv) => (
            <button
              key={conv.id}
              onClick={() => onSelectConversation(conv.id)}
              className={cn(
                'flex w-full items-center gap-3 rounded-lg p-3 text-left transition-colors hover:bg-accent/50',
                activeConversation === conv.id && 'bg-accent'
              )}
            >
              <div className="relative">
                {conv.type === 'group' ? (
                  <div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/20">
                    <Users className="h-5 w-5 text-primary" />
                  </div>
                ) : (
                  <>
                    <Avatar className="h-12 w-12">
                      <AvatarImage src={conv.otherUser?.avatar_url || ''} />
                      <AvatarFallback className="bg-secondary text-secondary-foreground">
                        {conv.otherUser?.username.charAt(0).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    {conv.otherUser?.is_online && (
                      <span className="absolute bottom-0 right-0 h-3.5 w-3.5 rounded-full border-2 border-card bg-online" />
                    )}
                  </>
                )}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between">
                  <p className="font-medium text-sm text-foreground truncate">
                    {getDisplayName(conv)}
                  </p>
                  {conv.lastMessage && (
                    <span className="text-[10px] text-muted-foreground whitespace-nowrap">
                      {formatDistanceToNow(new Date(conv.lastMessage.created_at), { addSuffix: false })}
                    </span>
                  )}
                </div>
                <p className="text-xs text-muted-foreground truncate mt-0.5">
                  {conv.type === 'group' && conv.participantNames
                    ? conv.participantNames.slice(0, 3).join(', ') + (conv.participantNames.length > 3 ? '...' : '')
                    : conv.lastMessage?.content || 'No messages yet'}
                </p>
              </div>
            </button>
          ))}
          {filtered.length === 0 && (
            <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
              <p className="text-sm">No conversations yet</p>
              <Button variant="link" size="sm" onClick={() => setShowSearch(true)} className="mt-1">
                Find someone to chat with
              </Button>
            </div>
          )}
        </div>
      </ScrollArea>

      <SearchUsersDialog open={showSearch} onOpenChange={setShowSearch} onConversationCreated={(id) => {
        onSelectConversation(id);
        fetchConversations();
      }} />
      <CreateGroupDialog open={showGroup} onOpenChange={setShowGroup} onGroupCreated={(id) => {
        onSelectConversation(id);
        fetchConversations();
      }} />
      <UserProfileSheet open={showProfile} onOpenChange={setShowProfile} />
    </div>
  );
};

export default ConversationList;
