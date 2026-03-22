import { useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Search, MessageCircle } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { relationshipLabels } from '@/lib/relationship-themes';
import type { Database } from '@/integrations/supabase/types';

type RelationshipType = Database['public']['Enums']['relationship_type'];

interface SearchUsersDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConversationCreated: (conversationId: string) => void;
}

interface UserResult {
  user_id: string;
  username: string;
  avatar_url: string | null;
  unique_id: string;
  is_online: boolean | null;
  bio: string | null;
}

const SearchUsersDialog = ({ open, onOpenChange, onConversationCreated }: SearchUsersDialogProps) => {
  const { user } = useAuth();
  const { toast } = useToast();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<UserResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedRelationship, setSelectedRelationship] = useState<RelationshipType>('friend');

  const searchUsers = async () => {
    if (!query.trim() || !user) return;
    setLoading(true);

    let q = supabase
      .from('profiles')
      .select('user_id, username, avatar_url, unique_id, is_online, bio')
      .neq('user_id', user.id)
      .limit(20);

    if (query.startsWith('#')) {
      q = q.ilike('unique_id', `%${query}%`);
    } else {
      q = q.ilike('username', `%${query}%`);
    }

    const { data } = await q;
    setResults(data || []);
    setLoading(false);
  };

  const startConversation = async (otherUserId: string) => {
    if (!user) return;

    // Check if conversation already exists
    const { data: myConvs } = await supabase
      .from('conversation_participants')
      .select('conversation_id')
      .eq('user_id', user.id);

    if (myConvs) {
      for (const conv of myConvs) {
        const { data: otherPart } = await supabase
          .from('conversation_participants')
          .select('user_id')
          .eq('conversation_id', conv.conversation_id)
          .eq('user_id', otherUserId)
          .single();

        if (otherPart) {
          // Add contact relationship if not exists
          await supabase.from('contacts').upsert({
            user_id: user.id,
            contact_id: otherUserId,
            relationship: selectedRelationship,
          }, { onConflict: 'user_id,contact_id' });

          onConversationCreated(conv.conversation_id);
          onOpenChange(false);
          return;
        }
      }
    }

    // Create new conversation — generate ID client-side to avoid SELECT policy issue
    const convId = crypto.randomUUID();
    const { error: convError } = await supabase
      .from('conversations')
      .insert({ id: convId, type: 'direct' });

    if (convError) {
      toast({ title: 'Error', description: 'Could not create conversation', variant: 'destructive' });
      return;
    }

    await supabase.from('conversation_participants').insert([
      { conversation_id: conv.id, user_id: user.id },
      { conversation_id: conv.id, user_id: otherUserId },
    ]);

    // Add contact
    await supabase.from('contacts').upsert({
      user_id: user.id,
      contact_id: otherUserId,
      relationship: selectedRelationship,
    }, { onConflict: 'user_id,contact_id' });

    onConversationCreated(conv.id);
    onOpenChange(false);
    toast({ title: 'Conversation started!' });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md bg-card">
        <DialogHeader>
          <DialogTitle className="font-display">Find Users</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Search by name or #UniqueID..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && searchUsers()}
                className="pl-9 bg-secondary/50"
              />
            </div>
            <Button onClick={searchUsers} disabled={loading} size="sm">
              Search
            </Button>
          </div>

          <div>
            <label className="text-xs text-muted-foreground mb-1 block">Relationship type</label>
            <Select value={selectedRelationship} onValueChange={(v) => setSelectedRelationship(v as RelationshipType)}>
              <SelectTrigger className="bg-secondary/50">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.entries(relationshipLabels) as [RelationshipType, string][]).map(([value, label]) => (
                  <SelectItem key={value} value={value}>{label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="max-h-60 overflow-y-auto space-y-2">
            {results.map((u) => (
              <div key={u.user_id} className="flex items-center justify-between rounded-lg p-3 bg-secondary/30 hover:bg-secondary/50 transition-colors">
                <div className="flex items-center gap-3">
                  <div className="relative">
                    <Avatar className="h-10 w-10">
                      <AvatarImage src={u.avatar_url || ''} />
                      <AvatarFallback className="bg-primary/20 text-primary text-sm">
                        {u.username.charAt(0).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    {u.is_online && (
                      <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-card bg-online" />
                    )}
                  </div>
                  <div>
                    <p className="text-sm font-medium text-foreground">{u.username}</p>
                    <p className="text-xs text-muted-foreground">{u.unique_id}</p>
                  </div>
                </div>
                <Button size="sm" variant="ghost" onClick={() => startConversation(u.user_id)}>
                  <MessageCircle className="h-4 w-4" />
                </Button>
              </div>
            ))}
            {results.length === 0 && query && !loading && (
              <p className="text-center text-sm text-muted-foreground py-4">No users found</p>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default SearchUsersDialog;
