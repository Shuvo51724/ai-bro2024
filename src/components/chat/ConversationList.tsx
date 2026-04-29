import { useState, useEffect, useRef, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Search, Plus, Moon, Sun, LogOut, Users, EyeOff, Eye, Lock, Unlock, MoreVertical } from 'lucide-react';
import { useTheme } from '@/contexts/ThemeContext';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { formatDistanceToNow } from 'date-fns';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import SearchUsersDialog from './SearchUsersDialog';
import CreateGroupDialog from './CreateGroupDialog';
import UserProfileSheet from './UserProfileSheet';
import PinLockDialog from './PinLockDialog';
import { useToast } from '@/hooks/use-toast';

interface ConversationItem {
  id: string;
  type: 'direct' | 'group';
  name?: string | null;
  avatarUrl?: string | null;
  isHidden?: boolean;
  isLocked?: boolean;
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
  const { toast } = useToast();
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [showSearch, setShowSearch] = useState(false);
  const [showGroup, setShowGroup] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const [showPinDialog, setShowPinDialog] = useState(false);
  const [pinMode, setPinMode] = useState<'set' | 'verify' | 'change'>('set');
  const [pendingAction, setPendingAction] = useState<(() => void) | null>(null);

  const convIdsRef = useRef<Set<string>>(new Set());

  const fetchConversations = useCallback(async () => {
    if (!user) return;

    const { data: participations } = await supabase
      .from('conversation_participants')
      .select('conversation_id, is_hidden, is_locked')
      .eq('user_id', user.id);

    if (!participations?.length) return;

    const convIds = participations.map(p => p.conversation_id);
    const participationMap = new Map(participations.map(p => [p.conversation_id, p]));
    convIdsRef.current = new Set(convIds);

    // Batch all related queries in parallel instead of N+1
    const [convosRes, allPartsRes, lastMsgsRes] = await Promise.all([
      supabase.from('conversations').select('id, type, name, avatar_url').in('id', convIds),
      supabase.from('conversation_participants').select('conversation_id, user_id').in('conversation_id', convIds),
      // One row per conversation (latest message) via the database view —
      // avoids loading the entire message history of every chat.
      supabase
        .from('conversation_last_message' as any)
        .select('conversation_id, content, created_at, sender_id')
        .in('conversation_id', convIds),
    ]);

    const convoMap = new Map((convosRes.data || []).map(c => [c.id, c]));
    const partsByConv = new Map<string, string[]>();
    for (const p of allPartsRes.data || []) {
      if (p.user_id === user.id) continue;
      const arr = partsByConv.get(p.conversation_id) || [];
      arr.push(p.user_id);
      partsByConv.set(p.conversation_id, arr);
    }
    const lastMsgByConv = new Map<string, { content: string | null; created_at: string; sender_id: string }>();
    for (const m of (lastMsgsRes.data as any[] | null) || []) {
      lastMsgByConv.set(m.conversation_id, {
        content: m.content,
        created_at: m.created_at,
        sender_id: m.sender_id,
      });
    }

    // Fetch every relevant profile in one query
    const allOtherIds = Array.from(new Set(Array.from(partsByConv.values()).flat()));
    const { data: allProfiles } = allOtherIds.length
      ? await supabase
          .from('profiles')
          .select('user_id, username, avatar_url, is_online, last_seen, unique_id')
          .in('user_id', allOtherIds)
      : { data: [] as any[] };
    const profileMap = new Map((allProfiles || []).map(p => [p.user_id, p]));

    const items: ConversationItem[] = [];
    for (const convId of convIds) {
      const convo = convoMap.get(convId);
      const participation = participationMap.get(convId);
      const isGroup = convo?.type === 'group';
      const otherIds = partsByConv.get(convId) || [];
      if (!otherIds.length && !isGroup) continue;

      const lastMessage = lastMsgByConv.get(convId);
      if (isGroup) {
        items.push({
          id: convId,
          type: 'group',
          name: convo?.name,
          avatarUrl: convo?.avatar_url,
          isHidden: participation?.is_hidden || false,
          isLocked: participation?.is_locked || false,
          participantNames: otherIds.map(id => profileMap.get(id)?.username || 'Unknown'),
          lastMessage,
        });
      } else {
        const otherProfile = profileMap.get(otherIds[0]);
        if (otherProfile) {
          items.push({
            id: convId,
            type: 'direct',
            otherUser: otherProfile as ConversationItem['otherUser'],
            isHidden: participation?.is_hidden || false,
            isLocked: participation?.is_locked || false,
            lastMessage,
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
  }, [user]);

  useEffect(() => {
    fetchConversations();

    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const debouncedFetch = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(fetchConversations, 400);
    };

    const channel = supabase
      .channel('conversations-list')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (payload) => {
        // Only refresh if the message belongs to one of my conversations
        const convId = (payload.new as any)?.conversation_id as string | undefined;
        if (convId && convIdsRef.current.has(convId)) debouncedFetch();
      })
      .subscribe();

    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      supabase.removeChannel(channel);
    };
  }, [user, fetchConversations]);

  const getDisplayName = (conv: ConversationItem) => {
    if (conv.type === 'group') return conv.name || 'Group Chat';
    return conv.otherUser?.username || 'Unknown';
  };

  const toggleHide = async (convId: string, currentlyHidden: boolean) => {
    await supabase
      .from('conversation_participants')
      .update({ is_hidden: !currentlyHidden })
      .eq('conversation_id', convId)
      .eq('user_id', user!.id);
    toast({ title: currentlyHidden ? 'Chat unhidden' : 'Chat hidden' });
    fetchConversations();
  };

  const toggleLock = async (convId: string, currentlyLocked: boolean) => {
    if (!profile?.chat_pin) {
      setPinMode('set');
      setPendingAction(() => async () => {
        await supabase
          .from('conversation_participants')
          .update({ is_locked: !currentlyLocked, is_hidden: true })
          .eq('conversation_id', convId)
          .eq('user_id', user!.id);
        toast({ title: 'Chat locked & hidden' });
        fetchConversations();
      });
      setShowPinDialog(true);
      return;
    }

    await supabase
      .from('conversation_participants')
      .update({ is_locked: !currentlyLocked, is_hidden: !currentlyLocked ? true : false })
      .eq('conversation_id', convId)
      .eq('user_id', user!.id);
    toast({ title: currentlyLocked ? 'Chat unlocked' : 'Chat locked & hidden' });
    fetchConversations();
  };

  const handleShowHidden = () => {
    if (!profile?.chat_pin) {
      setShowHidden(true);
      return;
    }
    setPinMode('verify');
    setPendingAction(() => () => setShowHidden(true));
    setShowPinDialog(true);
  };

  const visibleConversations = conversations.filter(c =>
    showHidden ? c.isHidden : !c.isHidden
  );

  const filtered = visibleConversations.filter(c =>
    getDisplayName(c).toLowerCase().includes(searchQuery.toLowerCase())
  );

  const hiddenCount = conversations.filter(c => c.isHidden).length;

  return (
    <div className="flex h-full flex-col border-r border-border bg-card">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 p-3 sm:p-4 border-b border-border">
        <div className="flex items-center gap-3 cursor-pointer min-w-0" onClick={() => setShowProfile(true)}>
          <Avatar className="h-10 w-10 shrink-0">
            <AvatarImage src={profile?.avatar_url || ''} />
            <AvatarFallback className="bg-primary text-primary-foreground text-sm">
              {profile?.username?.charAt(0)?.toUpperCase() || '?'}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <p className="font-semibold text-sm text-foreground truncate">{profile?.username}</p>
            <p className="text-xs text-muted-foreground truncate">{profile?.unique_id}</p>
          </div>
        </div>
        <div className="flex items-center gap-0.5 shrink-0">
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

      {/* Search + Hidden toggle */}
      <div className="p-3 space-y-2">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search conversations..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9 bg-secondary/50 border-0 h-9"
          />
        </div>
        {hiddenCount > 0 && (
          <button
            onClick={() => showHidden ? setShowHidden(false) : handleShowHidden()}
            className="flex items-center gap-2 w-full rounded-lg bg-secondary/30 px-3 py-2 text-xs text-muted-foreground hover:bg-secondary/50 transition-colors"
          >
            {showHidden ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            {showHidden ? 'Back to chats' : `${hiddenCount} hidden chat${hiddenCount > 1 ? 's' : ''}`}
          </button>
        )}
      </div>

      {/* Conversation items */}
      <ScrollArea className="flex-1 scrollbar-thin">
        <div className="px-2">
          {filtered.map((conv) => (
            <div key={conv.id} className="group relative">
              <button
                onClick={() => {
                  if (conv.isLocked && !showHidden) return;
                  if (conv.isLocked && showHidden) {
                    if (!profile?.chat_pin) { onSelectConversation(conv.id); return; }
                    setPinMode('verify');
                    setPendingAction(() => () => onSelectConversation(conv.id));
                    setShowPinDialog(true);
                    return;
                  }
                  onSelectConversation(conv.id);
                }}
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
                    <p className="font-medium text-sm text-foreground truncate flex items-center gap-1.5">
                      {getDisplayName(conv)}
                      {conv.isLocked && <Lock className="h-3 w-3 text-muted-foreground" />}
                    </p>
                    {conv.lastMessage && (
                      <span className="text-[10px] text-muted-foreground whitespace-nowrap">
                        {formatDistanceToNow(new Date(conv.lastMessage.created_at), { addSuffix: false })}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground truncate mt-0.5">
                    {conv.isLocked ? '🔒 Locked chat' :
                      conv.type === 'group' && conv.participantNames
                        ? conv.participantNames.slice(0, 3).join(', ') + (conv.participantNames.length > 3 ? '...' : '')
                        : conv.lastMessage?.content || 'No messages yet'}
                  </p>
                </div>
              </button>

              {/* Context menu */}
              <div className="absolute right-2 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 transition-opacity">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" className="h-7 w-7">
                      <MoreVertical className="h-3.5 w-3.5" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-40">
                    <DropdownMenuItem onClick={() => toggleHide(conv.id, conv.isHidden || false)}>
                      {conv.isHidden ? <Eye className="h-3.5 w-3.5 mr-2" /> : <EyeOff className="h-3.5 w-3.5 mr-2" />}
                      {conv.isHidden ? 'Unhide' : 'Hide'}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => toggleLock(conv.id, conv.isLocked || false)}>
                      {conv.isLocked ? <Unlock className="h-3.5 w-3.5 mr-2" /> : <Lock className="h-3.5 w-3.5 mr-2" />}
                      {conv.isLocked ? 'Unlock' : 'Lock'}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>
          ))}
          {filtered.length === 0 && (
            <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
              <p className="text-sm">{showHidden ? 'No hidden chats' : 'No conversations yet'}</p>
              {!showHidden && (
                <Button variant="link" size="sm" onClick={() => setShowSearch(true)} className="mt-1">
                  Find someone to chat with
                </Button>
              )}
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
      <PinLockDialog
        open={showPinDialog}
        onOpenChange={setShowPinDialog}
        mode={pinMode}
        onSuccess={() => pendingAction?.()}
      />
    </div>
  );
};

export default ConversationList;
