import { Skeleton } from '@/components/ui/skeleton';

const PostCardSkeleton = () => (
  <article className="rounded-2xl border border-border bg-card overflow-hidden">
    <header className="flex items-center gap-3 px-4 py-3">
      <Skeleton className="h-9 w-9 rounded-full" />
      <div className="flex-1 space-y-1.5">
        <Skeleton className="h-3 w-28" />
        <Skeleton className="h-2.5 w-16" />
      </div>
    </header>
    <Skeleton className="h-2.5 w-3/4 mx-4 mb-3" />
    <Skeleton className="w-full aspect-[4/5] rounded-none" />
    <div className="px-4 py-3 flex flex-col gap-2.5">
      <Skeleton className="h-7 w-40 rounded-full" />
      <Skeleton className="h-3 w-24" />
    </div>
  </article>
);

export default PostCardSkeleton;