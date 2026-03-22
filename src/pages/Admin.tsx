import { useState, useEffect } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';
import { Navigate } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Badge } from '@/components/ui/badge';
import { Users, MessageCircle, Activity, Shield, ArrowLeft } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { Tables } from '@/integrations/supabase/types';

type Profile = Tables<'profiles'>;

const Admin = () => {
  const { isAdmin, isLoading } = useAuth();
  const [users, setUsers] = useState<Profile[]>([]);
  const [stats, setStats] = useState({ users: 0, messages: 0, conversations: 0, stories: 0 });

  useEffect(() => {
    if (!isAdmin) return;

    const fetchData = async () => {
      const { data: profiles } = await supabase.from('profiles').select('*').order('created_at', { ascending: false });
      setUsers(profiles || []);

      const { count: userCount } = await supabase.from('profiles').select('id', { count: 'exact', head: true });
      const { count: msgCount } = await supabase.from('messages').select('id', { count: 'exact', head: true });
      const { count: convCount } = await supabase.from('conversations').select('id', { count: 'exact', head: true });
      const { count: storyCount } = await supabase.from('stories').select('id', { count: 'exact', head: true });

      setStats({
        users: userCount || 0,
        messages: msgCount || 0,
        conversations: convCount || 0,
        stories: storyCount || 0,
      });
    };

    fetchData();
  }, [isAdmin]);

  if (isLoading) return <div className="flex h-screen items-center justify-center"><p>Loading...</p></div>;
  if (!isAdmin) return <Navigate to="/" />;

  return (
    <div className="min-h-screen bg-background p-4 md:p-8">
      <div className="mx-auto max-w-6xl">
        <div className="flex items-center gap-3 mb-8">
          <Link to="/">
            <Button variant="ghost" size="icon"><ArrowLeft className="h-4 w-4" /></Button>
          </Link>
          <div>
            <h1 className="text-2xl font-bold font-display text-foreground flex items-center gap-2">
              <Shield className="h-6 w-6 text-primary" /> Admin Dashboard
            </h1>
            <p className="text-sm text-muted-foreground">Manage your ChatVibe platform</p>
          </div>
        </div>

        {/* Stats */}
        <div className="grid gap-4 md:grid-cols-4 mb-8">
          {[
            { label: 'Total Users', value: stats.users, icon: Users, color: 'text-primary' },
            { label: 'Messages', value: stats.messages, icon: MessageCircle, color: 'text-online' },
            { label: 'Conversations', value: stats.conversations, icon: Activity, color: 'text-typing' },
            { label: 'Active Stories', value: stats.stories, icon: Activity, color: 'text-destructive' },
          ].map((stat) => (
            <Card key={stat.label} className="bg-card border-border">
              <CardContent className="p-6">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm text-muted-foreground">{stat.label}</p>
                    <p className="text-3xl font-bold font-display text-foreground">{stat.value}</p>
                  </div>
                  <stat.icon className={`h-8 w-8 ${stat.color} opacity-50`} />
                </div>
              </CardContent>
            </Card>
          ))}
        </div>

        {/* User list */}
        <Card className="bg-card border-border">
          <CardHeader>
            <CardTitle className="font-display">All Users</CardTitle>
          </CardHeader>
          <CardContent>
            <ScrollArea className="h-[500px]">
              <div className="space-y-3">
                {users.map((u) => (
                  <div key={u.id} className="flex items-center justify-between rounded-lg bg-secondary/30 p-4">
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
                        <p className="font-medium text-sm text-foreground">{u.username}</p>
                        <p className="text-xs text-muted-foreground font-mono">{u.unique_id}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant={u.is_online ? 'default' : 'secondary'} className="text-xs">
                        {u.is_online ? 'Online' : 'Offline'}
                      </Badge>
                    </div>
                  </div>
                ))}
              </div>
            </ScrollArea>
          </CardContent>
        </Card>
      </div>
    </div>
  );
};

export default Admin;
