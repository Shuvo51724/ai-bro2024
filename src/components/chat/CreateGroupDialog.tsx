import { useState, useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Search, Users, X } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';

interface CreateGroupDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onGroupCreated: (conversationId: string) => void;
}

interface UserResult {
  user_id: string;
  username: string;
  avatar_url: string | null;
  unique_id: string;
  is_online: boolean | null;
}

const CreateGroupDialog = ({ open, onOpenChange, onGroupCreated }: CreateGroupDialogProps) => {
  const { user } = useAuth();
  const { toast } = useToast();
  const [step, setStep] = useState<'select' | 'name'>('select');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<UserResult[]>([]);
  const [selected, setSelected] = useState<UserResult[]>([]);
  const [groupName, setGroupName] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) {
      setStep('select');
      setQuery('');
      setResults([]);
      setSelected([]);
      setGroupName('');
    }
  }, [open]);

  const searchUsers = async () => {
    if (!query.trim() || !user) return;
    setLoading(true);
    let q = supabase
      .from('profiles')
      .select('user_id, username, avatar_url, unique_id, is_online')
      .neq('user_id', user.id)
      .limit(20);

    if (query.startsWith('#')) {
      q = q.ilike('unique_id', `%${query}%`);
    } else {
      q = q.ilike('username', `%${query}%`);
    }

    const { data } = await q;
    setResults((data || []).filter(u => !selected.some(s => s.user_id === u.user_id)));
    setLoading(false);
  };

  const toggleUser = (u: UserResult) => {
    setSelected(prev =>
      prev.some(s => s.user_id === u.user_id)
        ? prev.filter(s => s.user_id !== u.user_id)
        : [...prev, u]
    );
  };

  const createGroup = async () => {
    if (!user || selected.length < 2 || !groupName.trim()) return;
    setLoading(true);

    const { data: conv, error } = await supabase
      .from('conversations')
      .insert({ type: 'group' as const, name: groupName.trim() })
      .select()
      .single();

    if (error || !conv) {
      toast({ title: 'Error', description: 'Could not create group', variant: 'destructive' });
      setLoading(false);
      return;
    }

    const participants = [
      { conversation_id: conv.id, user_id: user.id },
      ...selected.map(u => ({ conversation_id: conv.id, user_id: u.user_id })),
    ];

    await supabase.from('conversation_participants').insert(participants);

    onGroupCreated(conv.id);
    onOpenChange(false);
    toast({ title: `Group "${groupName}" created!` });
    setLoading(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md bg-card">
        <DialogHeader>
          <DialogTitle className="font-display flex items-center gap-2">
            <Users className="h-5 w-5" />
            {step === 'select' ? 'Create Group' : 'Name Your Group'}
          </DialogTitle>
          <DialogDescription>
            {step === 'select' ? 'Select at least 2 members for your group chat.' : 'Give your group a name to get started.'}
          </DialogDescription>
        </DialogHeader>

        {step === 'select' ? (
          <div className="space-y-4">
            {/* Selected users */}
            {selected.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {selected.map(u => (
                  <Badge key={u.user_id} variant="secondary" className="gap-1 pr-1">
                    {u.username}
                    <button onClick={() => toggleUser(u)} className="ml-1 rounded-full p-0.5 hover:bg-muted">
                      <X className="h-3 w-3" />
                    </button>
                  </Badge>
                ))}
              </div>
            )}

            {/* Search */}
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  placeholder="Search users..."
                  value={query}
                  onChange={e => setQuery(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && searchUsers()}
                  className="pl-9 bg-secondary/50"
                />
              </div>
              <Button onClick={searchUsers} disabled={loading} size="sm">Search</Button>
            </div>

            {/* Results */}
            <ScrollArea className="max-h-48">
              <div className="space-y-1">
                {results.map(u => {
                  const isSelected = selected.some(s => s.user_id === u.user_id);
                  return (
                    <button
                      key={u.user_id}
                      onClick={() => toggleUser(u)}
                      className={cn(
                        'flex w-full items-center gap-3 rounded-lg p-2.5 text-left transition-colors',
                        isSelected ? 'bg-primary/10' : 'hover:bg-secondary/50'
                      )}
                    >
                      <Avatar className="h-9 w-9">
                        <AvatarImage src={u.avatar_url || ''} />
                        <AvatarFallback className="bg-primary/20 text-primary text-xs">
                          {u.username.charAt(0).toUpperCase()}
                        </AvatarFallback>
                      </Avatar>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-foreground truncate">{u.username}</p>
                        <p className="text-xs text-muted-foreground">{u.unique_id}</p>
                      </div>
                      <div className={cn(
                        'h-5 w-5 rounded-full border-2 flex items-center justify-center transition-colors',
                        isSelected ? 'bg-primary border-primary' : 'border-muted-foreground/30'
                      )}>
                        {isSelected && <span className="text-primary-foreground text-xs">✓</span>}
                      </div>
                    </button>
                  );
                })}
              </div>
            </ScrollArea>

            <Button
              onClick={() => setStep('name')}
              disabled={selected.length < 2}
              className="w-full"
            >
              Next — {selected.length} selected
            </Button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex -space-x-2 justify-center py-2">
              {selected.slice(0, 5).map(u => (
                <Avatar key={u.user_id} className="h-10 w-10 border-2 border-card">
                  <AvatarImage src={u.avatar_url || ''} />
                  <AvatarFallback className="bg-primary/20 text-primary text-xs">
                    {u.username.charAt(0).toUpperCase()}
                  </AvatarFallback>
                </Avatar>
              ))}
              {selected.length > 5 && (
                <div className="flex h-10 w-10 items-center justify-center rounded-full border-2 border-card bg-muted text-xs font-medium">
                  +{selected.length - 5}
                </div>
              )}
            </div>

            <Input
              placeholder="Group name..."
              value={groupName}
              onChange={e => setGroupName(e.target.value)}
              autoFocus
              className="bg-secondary/50"
            />

            <div className="flex gap-2">
              <Button variant="outline" onClick={() => setStep('select')} className="flex-1">Back</Button>
              <Button onClick={createGroup} disabled={loading || !groupName.trim()} className="flex-1">
                Create Group
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default CreateGroupDialog;
