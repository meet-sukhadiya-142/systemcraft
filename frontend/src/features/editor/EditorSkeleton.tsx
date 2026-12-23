import { Skeleton, Spinner, cn } from '@/shared/ui';

export function EditorSkeleton() {
  return (
    <div className="flex h-full flex-col bg-page" aria-busy="true" aria-label="Loading the editor">
      <div className="flex h-12 items-center gap-3 border-b border-line px-3">
        <Skeleton className="h-7 w-7" />
        <Skeleton className="h-5 w-48" />
      </div>
      <div className="flex h-14 items-center gap-3 border-b border-line px-4">
        {['w-32', 'w-24', 'w-24', 'w-32', 'w-28'].map((w, i) => (
          <Skeleton key={i} className={cn('h-8', w)} />
        ))}
      </div>
      <div className="flex min-h-0 flex-1">
        <div className="hidden w-64 flex-col gap-2 border-r border-line p-3 lg:flex">
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="h-10" />
          ))}
        </div>
        <div className="flex flex-1 items-center justify-center">
          <Spinner className="h-6 w-6" />
        </div>
        <div className="hidden w-80 flex-col gap-3 border-l border-line p-4 lg:flex">
          <Skeleton className="h-6 w-40" />
          <Skeleton className="h-24" />
          <Skeleton className="h-40" />
        </div>
      </div>
    </div>
  );
}
