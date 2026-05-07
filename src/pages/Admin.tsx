import { useState, useEffect } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';
import { Navigate } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Users, MessageCircle, Activity, Shield, ArrowLeft, Ban, Eye, Search, UserCog, Lock, Unlock, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useToast } from '@/hooks/use-toast';
import type { Tables } from '@/integrations/supabase/types';
import { safeFormat } from '@/lib/date-utils';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import StorageManager from '@/components/admin/StorageManager';
import AdminPasswordGate from '@/components/admin/AdminPasswordGate';
import AnalyticsPanel from '@/components/admin/AnalyticsPanel';
import SystemHealthPanel from '@/components/admin/SystemHealthPanel';
import FeatureFlagsPanel from '@/components/admin/FeatureFlagsPanel';

type Profile = Tables<'profiles'>;

const Admin = () => {
  const { user, isAdmin, isLoading } = useAuth();
  const { toast } = useToast();
  const [users, setUsers] = useState<(Profile & { is_banned?: boolean })[]>([]);
  const [stats, setStats] = useState({ users: 0, messages: 0, conversations: 0, stories: 0 });
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedUser, setSelectedUser] = useState<(Profile & { is_banned?: boolean }) | null>(null);
  const [showUserDialog, setShowUserDialog] = useState(false);
  const [showBanConfirm, setShowBanConfirm] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);

  useEffect(() => {
    if (!isAdmin) return;
    fetchData();
  }, [isAdmin]);

  const fetchData = async () => {
    const { data: profiles } = await supabase.from('profiles').select('*').order('created_at', { ascending: false });
    setUsers((profiles as any[]) || []);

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

  const toggleBan = async (user: Profile & { is_banned?: boolean }) => {
    const newBanned = !user.is_banned;
    const { error } = await supabase
      .from('profiles')
      .update({ is_banned: newBanned } as any)
      .eq('user_id', user.user_id);

    if (error) {
      toast({ title: 'Error', description: error.message, variant: 'destructive' });
      return;
    }

    toast({ title: newBanned ? 'User banned' : 'User unbanned' });
    setShowBanConfirm(false);
    setShowUserDialog(false);
    fetchData();
  };

  const deleteUser = async (target: Profile) => {
    setIsDeleting(true);
    const { data, error } = await supabase.functions.invoke('admin-delete-user', {
      body: { target_user_id: target.user_id, confirm_username: target.username },
    });
    setIsDeleting(false);
    if (error || (data as any)?.error) {
      toast({
        title: 'Delete failed',
        description: (data as any)?.error || error?.message || 'Unknown error',
        variant: 'destructive',
      });
      return;
    }
    toast({ title: 'User deleted', description: `${target.username} has been permanently removed.` });
    setShowDeleteConfirm(false);
    setShowUserDialog(false);
    setDeleteConfirmText('');
    fetchData();
  };

  if (isLoading) {
    return (
      <div className="flex h-screen items-center justify-center bg-background">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          <p className="text-muted-foreground">Loading...</p>
        </div>
      </div>
    );
  }

  if (!user) return <Navigate to="/login?redirect=/admin" />;
  if (!isAdmin) {
    return (
      <div className="flex h-screen flex-col items-center justify-center bg-background gap-4">
        <Shield className="h-16 w-16 text-muted-foreground" />
        <h1 className="text-xl font-bold text-foreground">Access Denied</h1>
        <p className="text-muted-foreground text-sm">You don't have admin privileges.</p>
        <Link to="/">
          <Button variant="outline">
            <ArrowLeft className="h-4 w-4 mr-2" /> Back to Chat
          </Button>
        </Link>
      </div>
    );
  }

  const filtered = users.filter(u =>
    u.username.toLowerCase().includes(searchQuery.toLowerCase()) ||
    u.unique_id.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const onlineCount = users.filter(u => u.is_online).length;
  const bannedCount = users.filter(u => u.is_banned).length;

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <div className="border-b border-border bg-card sticky top-0 z-10">
        <div className="mx-auto max-w-6xl flex items-center gap-3 p-4">
          <Link to="/">
            <Button variant="ghost" size="icon"><ArrowLeft className="h-4 w-4" /></Button>
          </Link>
          <div className="flex-1">
            <h1 className="text-xl font-bold font-display text-foreground flex items-center gap-2">
              <Shield className="h-5 w-5 text-primary" /> Admin Dashboard
            </h1>
            <p className="text-xs text-muted-foreground">Manage your ChatVibe platform</p>
          </div>
        </div>
      </div>

      <AdminPasswordGate>
      <div className="mx-auto max-w-6xl p-4 space-y-6">
        <Tabs defaultValue="users" className="w-full">
          <TabsList className="bg-secondary/30">
            <TabsTrigger value="users">Users</TabsTrigger>
            <TabsTrigger value="storage">Storage</TabsTrigger>
            <TabsTrigger value="analytics">Analytics</TabsTrigger>
            <TabsTrigger value="health">System Health</TabsTrigger>
            <TabsTrigger value="features">Features</TabsTrigger>
          </TabsList>

          <TabsContent value="users" className="space-y-6 mt-4">
            {/* Stats */}
            <div className="grid gap-3 grid-cols-2 md:grid-cols-4">
          {[
            { label: 'Total Users', value: stats.users, icon: Users, color: 'text-primary', sub: `${onlineCount} online` },
            { label: 'Messages', value: stats.messages, icon: MessageCircle, color: 'text-online' },
            { label: 'Conversations', value: stats.conversations, icon: Activity, color: 'text-typing' },
            { label: 'Banned', value: bannedCount, icon: Ban, color: 'text-destructive' },
          ].map((stat) => (
            <Card key={stat.label} className="bg-card border-border">
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-xs text-muted-foreground">{stat.label}</p>
                    <p className="text-2xl font-bold font-display text-foreground">{stat.value}</p>
                    {stat.sub && <p className="text-[10px] text-muted-foreground">{stat.sub}</p>}
                  </div>
                  <stat.icon className={`h-6 w-6 ${stat.color} opacity-40`} />
                </div>
              </CardContent>
            </Card>
          ))}
            </div>

        {/* User Management */}
        <Card className="bg-card border-border">
          <CardHeader className="pb-3">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <CardTitle className="font-display text-base">User Management</CardTitle>
              <div className="relative w-full sm:w-64">
                <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  placeholder="Search users..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-9 h-8 text-sm bg-secondary/50 border-0"
                />
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <ScrollArea className="h-[60vh] sm:h-[500px]">
              <div className="space-y-2">
                {filtered.map((u) => (
                  <div
                    key={u.id}
                    className="flex items-center justify-between rounded-lg bg-secondary/20 p-3 hover:bg-secondary/40 transition-colors cursor-pointer"
                    onClick={() => { setSelectedUser(u); setShowUserDialog(true); }}
                  >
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
                        <div className="flex items-center gap-2">
                          <p className="font-medium text-sm text-foreground">{u.username}</p>
                          {u.is_banned && (
                            <Badge variant="destructive" className="text-[10px] h-4 px-1.5">Banned</Badge>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground font-mono">{u.unique_id}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant={u.is_online ? 'default' : 'secondary'} className="text-[10px]">
                        {u.is_online ? 'Online' : 'Offline'}
                      </Badge>
                      <UserCog className="h-4 w-4 text-muted-foreground" />
                    </div>
                  </div>
                ))}
              </div>
            </ScrollArea>
          </CardContent>
        </Card>
          </TabsContent>

          <TabsContent value="storage" className="mt-4">
            <StorageManager />
          </TabsContent>

          <TabsContent value="analytics" className="mt-4">
            <AnalyticsPanel />
          </TabsContent>

          <TabsContent value="health" className="mt-4">
            <SystemHealthPanel />
          </TabsContent>

          <TabsContent value="features" className="mt-4">
            <FeatureFlagsPanel />
          </TabsContent>
        </Tabs>
      </div>
      </AdminPasswordGate>

      {/* User Detail Dialog */}
      <Dialog open={showUserDialog} onOpenChange={setShowUserDialog}>
        <DialogContent className="sm:max-w-md bg-card">
          <DialogHeader>
            <DialogTitle className="font-display">User Details</DialogTitle>
          </DialogHeader>
          {selectedUser && (
            <div className="space-y-4">
              <div className="flex items-center gap-4">
                <Avatar className="h-16 w-16">
                  <AvatarImage src={selectedUser.avatar_url || ''} />
                  <AvatarFallback className="bg-primary/20 text-primary text-xl">
                    {selectedUser.username.charAt(0).toUpperCase()}
                  </AvatarFallback>
                </Avatar>
                <div>
                  <h3 className="font-semibold text-foreground">{selectedUser.username}</h3>
                  <p className="text-xs text-muted-foreground font-mono">{selectedUser.unique_id}</p>
                  <p className="text-xs text-muted-foreground">User ID: {selectedUser.user_id.slice(0, 8)}...</p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-lg bg-secondary/30 p-3">
                  <p className="text-[10px] text-muted-foreground uppercase tracking-wider">Status</p>
                  <p className="text-sm text-foreground mt-0.5">{selectedUser.status || 'No status'}</p>
                </div>
                <div className="rounded-lg bg-secondary/30 p-3">
                  <p className="text-[10px] text-muted-foreground uppercase tracking-wider">Online</p>
                  <p className="text-sm text-foreground mt-0.5">{selectedUser.is_online ? 'Yes' : 'No'}</p>
                </div>
                <div className="rounded-lg bg-secondary/30 p-3">
                  <p className="text-[10px] text-muted-foreground uppercase tracking-wider">Joined</p>
                  <p className="text-sm text-foreground mt-0.5">{safeFormat(selectedUser.created_at, 'MMM d, yyyy')}</p>
                </div>
                <div className="rounded-lg bg-secondary/30 p-3">
                  <p className="text-[10px] text-muted-foreground uppercase tracking-wider">Last Seen</p>
                  <p className="text-sm text-foreground mt-0.5">
                    {selectedUser.last_seen ? safeFormat(selectedUser.last_seen, 'MMM d, HH:mm') : 'Never'}
                  </p>
                </div>
              </div>

              {selectedUser.bio && (
                <div className="rounded-lg bg-secondary/30 p-3">
                  <p className="text-[10px] text-muted-foreground uppercase tracking-wider">Bio</p>
                  <p className="text-sm text-foreground mt-0.5">{selectedUser.bio}</p>
                </div>
              )}

              <div className="flex flex-col gap-2 pt-2">
                <Button
                  variant={selectedUser.is_banned ? 'default' : 'destructive'}
                  className="w-full"
                  onClick={() => setShowBanConfirm(true)}
                >
                  {selectedUser.is_banned ? (
                    <><Unlock className="h-4 w-4 mr-1" /> Unban User</>
                  ) : (
                    <><Ban className="h-4 w-4 mr-1" /> Ban User</>
                  )}
                </Button>
                {selectedUser.user_id !== user?.id && (
                  <Button
                    variant="outline"
                    className="w-full border-destructive text-destructive hover:bg-destructive hover:text-destructive-foreground"
                    onClick={() => { setDeleteConfirmText(''); setShowDeleteConfirm(true); }}
                  >
                    <Trash2 className="h-4 w-4 mr-1" /> Delete User Permanently
                  </Button>
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Ban Confirmation */}
      <Dialog open={showBanConfirm} onOpenChange={setShowBanConfirm}>
        <DialogContent className="sm:max-w-sm bg-card">
          <DialogHeader>
            <DialogTitle className="font-display">
              {selectedUser?.is_banned ? 'Unban User?' : 'Ban User?'}
            </DialogTitle>
            <DialogDescription>
              {selectedUser?.is_banned
                ? `Are you sure you want to unban ${selectedUser?.username}?`
                : `Are you sure you want to ban ${selectedUser?.username}? They won't be able to use the platform.`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setShowBanConfirm(false)}>Cancel</Button>
            <Button
              variant={selectedUser?.is_banned ? 'default' : 'destructive'}
              onClick={() => selectedUser && toggleBan(selectedUser)}
            >
              {selectedUser?.is_banned ? 'Unban' : 'Ban'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation */}
      <Dialog open={showDeleteConfirm} onOpenChange={(o) => { setShowDeleteConfirm(o); if (!o) setDeleteConfirmText(''); }}>
        <DialogContent className="sm:max-w-sm bg-card">
          <DialogHeader>
            <DialogTitle className="font-display text-destructive flex items-center gap-2">
              <Trash2 className="h-4 w-4" /> Delete User Permanently?
            </DialogTitle>
            <DialogDescription>
              This will permanently remove <span className="font-semibold text-foreground">{selectedUser?.username}</span> and ALL their data:
              account, profile, messages, stories, attachments, contacts, and reactions. This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label className="text-xs text-muted-foreground">
              Type <span className="font-mono text-foreground">{selectedUser?.username}</span> to confirm:
            </Label>
            <Input
              value={deleteConfirmText}
              onChange={(e) => setDeleteConfirmText(e.target.value)}
              placeholder="username"
              className="bg-secondary/50"
              autoFocus
            />
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setShowDeleteConfirm(false)} disabled={isDeleting}>Cancel</Button>
            <Button
              variant="destructive"
              disabled={isDeleting || deleteConfirmText !== selectedUser?.username}
              onClick={() => selectedUser && deleteUser(selectedUser)}
            >
              {isDeleting ? 'Deleting...' : 'Delete Forever'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default Admin;
