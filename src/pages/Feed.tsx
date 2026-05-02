import { lazy, Suspense } from 'react';
import { useFeed } from '@/hooks/useFeed';
import PostCard from '@/components/feed/PostCard';
import PostCardSkeleton from '@/components/feed/PostCardSkeleton';
import { useAuth } from '@/contexts/AuthContext';
import { Navigate } from 'react-router-dom';
import AppShell from '@/components/layout/AppShell';

const PostComposer = lazy(() => import('@/components/feed/PostComposer'));

const Feed = () => {
  const { user, isLoading } = useAuth();
  const { posts, initialLoading } = useFeed();

  if (isLoading) {
    return (
      <div className="flex h-screen items-center justify-center bg-background">
        <div className="h-10 w-10 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      </div>
    );
  }
  if (!user) return <Navigate to="/login" />;

  return (
    <AppShell>
      <main className="h-full overflow-y-auto pb-[calc(env(safe-area-inset-bottom)+72px)] md:pb-6">
        <div className="mx-auto w-full max-w-xl px-4 sm:px-5 pt-4">
          <header className="flex items-center justify-between gap-3 mb-4 pr-14">
            <div className="min-w-0">
              <h1 className="text-xl sm:text-2xl font-display font-bold tracking-tight bg-gradient-to-r from-primary to-foreground bg-clip-text text-transparent truncate">ChatVibe Feed</h1>
              <p className="text-[11px] sm:text-xs text-muted-foreground mt-0.5 truncate">What's new with your circle</p>
            </div>
            <Suspense fallback={null}>
              <PostComposer />
            </Suspense>
          </header>

          {initialLoading ? (
            <div className="flex flex-col gap-3 sm:gap-4">
              <PostCardSkeleton />
              <PostCardSkeleton />
            </div>
          ) : posts.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border p-8 sm:p-10 text-center text-muted-foreground">
              <p className="text-sm">No posts yet. Share the first photo or reel!</p>
            </div>
          ) : (
            <div className="flex flex-col gap-3 sm:gap-4">
              {posts.map((p, i) => <PostCard key={p.id} post={p} eager={i === 0} />)}
            </div>
          )}
        </div>
      </main>
    </AppShell>
  );
};

export default Feed;