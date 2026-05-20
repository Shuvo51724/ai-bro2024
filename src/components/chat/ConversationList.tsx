import { useState, useEffect, useRef, useCallback, lazy, Suspense } from 'react';
import { usePresenceTick, isUserOnline } from '@/lib/presence';
import { useOnlineUsers } from '@/lib/online-presence';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Search, Plus, Moon, Sun, LogOut, Users, EyeOff, Eye, Lock, Unlock, MoreVertical } from 'lucide-react';
import { useTheme } from '@/contexts/ThemeContext';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { safeDistanceToNow } from '@/lib/date-utils';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
const SearchUsersDialog = lazy(() => import('./SearchUsersDialog'));
const CreateGroupDialog = lazy(() => import('./CreateGroupDialog'));
const UserProfileSheet = lazy(() => import('./UserProfileSheet'));
const PinLockDialog = lazy(() => import('./PinLockDialog'));
import { useToast } from '@/hooks/use-toast';
import {
  relationshipIcon,
  relationshipAccentVar,
  relationshipShortLabel,
  relationshipDecor,
} from '@/lib/relationship-themes';
import type { Database } from '@/integrations/supabase/types';

type RelationshipType = Database['public']['Enums']['relationship_type'];

interface ConversationItem {
  id: string;
  type: 'direct' | 'group';
  name?: string | null;
  avatarUrl?: string | null;
  isHidden?: boolean;
  isLocked?: boolean;
  relationship?: RelationshipType;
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
  usePresenceTick();
  const { user, profile, signOut } = useAuth();
  const onlineSnap = useOnlineUsers(user?.id ?? null);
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
  const lastFetchRef = useRef<number>(0);
  const inflightRef = useRef<Promise<void> | null>(null);

  const fetchConversations = useCallback(async () => {
    if (!user) return;
    // Coalesce concurrent calls (StrictMode double-mount, focus + initial mount, etc.)
    if (inflightRef.current) return inflightRef.current;
    if (Date.now() - lastFetchRef.current < 1500) return;
    lastFetchRef.current = Date.now();
    const run = (async () => {
      const [{ data, error }, contactsRes] = await Promise.all([
        supabase.rpc('get_conversation_summaries' as any),
        supabase.from('contacts').select('contact_id, relationship').eq('user_id', user.id),
      ]);
    if (error) {
      console.error('[chat-list] bootstrap failed', error);
      toast({
        title: 'Could not load conversations',
        description: error.message,
        variant: 'destructive',
      });
      return;
    }
    const nextRelMap: Record<string, RelationshipType> = {};
    for (const row of (contactsRes.data as any[] | null) || []) {
      nextRelMap[row.contact_id] = row.relationship as RelationshipType;
    }
    const rows = (data as any[]) || [];
    const items: ConversationItem[] = [];
    const ids: string[] = [];
    for (const row of rows) {
      ids.push(row.id);
      const isGroup = row.type === 'group';
      const others = (row.other_users || []) as Array<ConversationItem['otherUser']>;
      if (isGroup) {
        items.push({
          id: row.id,
          type: 'group',
          name: row.name,
          avatarUrl: row.avatar_url,
          isHidden: !!row.is_hidden,
          isLocked: !!row.is_locked,
          participantNames: others.map((p) => p?.username || 'Unknown'),
          lastMessage: row.last_message || undefined,
        });
      } else if (others.length) {
        const partner = others[0];
        const rel = (partner && nextRelMap[partner.user_id]) || 'friend';
        items.push({
          id: row.id,
          type: 'direct',
          otherUser: partner,
          relationship: rel,
          isHidden: !!row.is_hidden,
          isLocked: !!row.is_locked,
          lastMessage: row.last_message || undefined,
        });
      }
    }
    convIdsRef.current = new Set(ids);
    setConversations(items);
    })();
    inflightRef.current = run.finally(() => { inflightRef.current = null; });
    return inflightRef.current;
  }, [user, toast]);

  useEffect(() => {
    fetchConversations();

    // Patch the conversation list in place when a new message arrives in one of
    // my conversations — no full RPC re-fetch. Falls back to a lightweight RPC
    // to fetch the last message details if the realtime payload is incomplete.
    const channel = supabase
      .channel('conversations-list')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, async (payload) => {
        const row = payload.new as {
          conversation_id?: string;
          content?: string | null;
          created_at?: string;
          sender_id?: string;
          message_type?: string;
        };
        const convId = row?.conversation_id;
        if (!convId || !convIdsRef.current.has(convId)) return;

        // Patch in place using the realtime payload (preferred — zero DB reads).
        setConversations((prev) => {
          const next = prev.map((c) =>
            c.id === convId
              ? {
                  ...c,
                  lastMessage: {
                    content: row.content ?? null,
                    created_at: row.created_at ?? new Date().toISOString(),
                    sender_id: row.sender_id ?? '',
                  },
                }
              : c,
          );
          // Move the touched conversation to the top.
          next.sort((a, b) => {
            const ta = a.lastMessage?.created_at ? Date.parse(a.lastMessage.created_at) : 0;
            const tb = b.lastMessage?.created_at ? Date.parse(b.lastMessage.created_at) : 0;
            return tb - ta;
          });
          return next;
        });
      })
      .subscribe();

    // Refetch on focus, but at most once every 5 minutes — was every 45s.
    const onFocus = () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastFetchRef.current < 5 * 60 * 1000) return;
      void fetchConversations();
    };
    document.addEventListener('visibilitychange', onFocus);
    window.addEventListener('focus', onFocus);

    // Live-update relationship chip when user changes a relationship in ChatView.
    const contactsChannel = supabase
      .channel('conversations-contacts')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'contacts', filter: `user_id=eq.${user!.id}` },
        (payload) => {
          const row = (payload.new || payload.old) as { contact_id: string } | null;
          if (!row?.contact_id) return;
          const newRel = (payload.new as any)?.relationship as RelationshipType | undefined;
          setConversations((prev) => prev.map((c) =>
            c.type === 'direct' && c.otherUser?.user_id === row.contact_id
              ? { ...c, relationship: newRel ?? 'friend' }
              : c,
          ));
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
      supabase.removeChannel(contactsChannel);
      document.removeEventListener('visibilitychange', onFocus);
      window.removeEventListener('focus', onFocus);
    };
  }, [user, fetchConversations]);

  // Overlay the shared online-presence snapshot onto each conversation row.
  useEffect(() => {
    setConversations((prev) =>
      prev.map((c) =>
        c.otherUser
          ? { ...c, otherUser: { ...c.otherUser, is_online: onlineSnap.has(c.otherUser.user_id) || c.otherUser.is_online } }
          : c,
      ),
    );
  }, [onlineSnap]);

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
      <div className="flex items-center justify-between gap-2 px-3 sm:px-4 py-2.5 sm:py-3 border-b border-border pr-12 md:pr-4">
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
      <div className="px-3 sm:px-4 py-2.5 space-y-2">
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
        <div className="px-2 pb-[calc(env(safe-area-inset-bottom)+72px)] md:pb-2">
          {filtered.map((conv) => (
            <div key={conv.id} className="group relative">
              {(() => {
                const rel = conv.type === 'direct' ? (conv.relationship || 'friend') : null;
                const accent = rel ? `hsl(var(${relationshipAccentVar[rel]}))` : 'transparent';
                const RelIcon = rel ? relationshipIcon[rel] : null;
                const isActive = activeConversation === conv.id;
                const decor = rel ? relationshipDecor[rel] : undefined;
                const isOnline = conv.type === 'direct' && isUserOnline(conv.otherUser);
                return (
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
                style={rel ? {
                  borderLeft: `2px solid ${isActive ? accent : 'transparent'}`,
                  backgroundImage: decor ? `var(${isActive ? decor.bgActiveVar : decor.bgVar})` : undefined,
                } : undefined}
                className={cn(
                  'relative overflow-hidden flex w-full items-center gap-3 rounded-xl p-3 text-left transition-all hover:bg-muted/60',
                  isActive && 'bg-primary/10 text-foreground shadow-sm'
                )}
              >
                {decor && (
                  <span className="pointer-events-none absolute inset-0 rounded-xl" aria-hidden>
                    {(() => {
                      const [I1, I2, I3] = decor.microIcons;
                      return (
                        <>
                          <I1 className="absolute right-3 top-1.5 h-3 w-3 opacity-25 animate-pulse" style={{ animationDuration: '4s', color: accent }} fill={rel === 'girlfriend' || rel === 'boyfriend' ? 'currentColor' : 'none'} strokeWidth={2} />
                          <I2 className="absolute right-12 top-1/2 -translate-y-1/2 h-2.5 w-2.5 opacity-20 animate-pulse" style={{ animationDuration: '5s', animationDelay: '0.6s', color: accent }} strokeWidth={2} />
                          <I3 className="absolute right-6 bottom-1.5 h-2.5 w-2.5 opacity-20 animate-pulse" style={{ animationDuration: '6s', animationDelay: '1.2s', color: accent }} fill={rel === 'girlfriend' || rel === 'boyfriend' ? 'currentColor' : 'none'} strokeWidth={2} />
                        </>
                      );
                    })()}
                  </span>
                )}
                <div className="relative">
                  {conv.type === 'group' ? (
                    <div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/20">
                      <Users className="h-5 w-5 text-primary" />
                    </div>
                  ) : (
                    <>
                      <Avatar
                        className="h-12 w-12"
                        style={{ boxShadow: `0 0 0 2px ${accent}, 0 0 0 4px hsl(var(--card))` }}
                      >
                        <AvatarImage src={conv.otherUser?.avatar_url || ''} />
                        <AvatarFallback className="bg-secondary text-secondary-foreground">
                          {conv.otherUser?.username.charAt(0).toUpperCase()}
                        </AvatarFallback>
                      </Avatar>
                      {isOnline && (
                        <span className="absolute -top-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-card bg-online" />
                      )}
                      {RelIcon && (
                        <span
                          className="absolute -bottom-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full border-2 border-card"
                          style={{ background: accent }}
                          title={relationshipShortLabel[rel!]}
                        >
                          <RelIcon
                            className="h-2.5 w-2.5 text-white"
                            strokeWidth={2.5}
                            fill={rel === 'girlfriend' || rel === 'boyfriend' ? 'currentColor' : 'none'}
                          />
                        </span>
                      )}
                    </>
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-medium text-sm text-foreground truncate flex items-center gap-1.5 min-w-0">
                      <span className="truncate">{getDisplayName(conv)}</span>
                      {conv.isLocked && <Lock className="h-3 w-3 text-muted-foreground" />}
                      {rel && (
                        <span
                          className="shrink-0 rounded-full px-1.5 py-px text-[9px] font-semibold uppercase tracking-wide"
                          style={{
                            background: `hsl(var(${relationshipAccentVar[rel]}) / 0.18)`,
                            color: accent,
                          }}
                        >
                          {relationshipShortLabel[rel]}
                        </span>
                      )}
                    </p>
                    {conv.lastMessage && (
                      <span className="text-[10px] text-muted-foreground whitespace-nowrap">
                        {safeDistanceToNow(conv.lastMessage.created_at, { addSuffix: false })}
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
                );
              })()}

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

      <Suspense fallback={null}>
        {showSearch && (
          <SearchUsersDialog open={showSearch} onOpenChange={setShowSearch} onConversationCreated={(id) => {
            onSelectConversation(id);
            fetchConversations();
          }} />
        )}
        {showGroup && (
          <CreateGroupDialog open={showGroup} onOpenChange={setShowGroup} onGroupCreated={(id) => {
            onSelectConversation(id);
            fetchConversations();
          }} />
        )}
        {showProfile && <UserProfileSheet open={showProfile} onOpenChange={setShowProfile} />}
        {showPinDialog && (
          <PinLockDialog
            open={showPinDialog}
            onOpenChange={setShowPinDialog}
            mode={pinMode}
            onSuccess={() => pendingAction?.()}
          />
        )}
      </Suspense>
    </div>
  );
};

export default ConversationList;
