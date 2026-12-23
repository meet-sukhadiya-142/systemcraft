import { ArrowLeft, BookOpen, ServerCrash } from 'lucide-react';
import { useEffect } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useReference } from '@/shared/api/queries';
import { Button, EmptyState, Skeleton } from '@/shared/ui';
import { EngineReference } from './run-inspector/EngineReference';

/** `/reference` (RES-06): the engine's formulas, registries, pricing snapshot and assumptions. */
export function ReferencePage() {
  const reference = useReference();
  const [params, setParams] = useSearchParams();
  const query = params.get('q') ?? '';

  useEffect(() => {
    document.title = 'Engine reference · SystemCraft';
    return () => void (document.title = 'SystemCraft');
  }, []);

  return (
    <div className="min-h-full bg-page text-text">
      <header className="flex items-center gap-3 border-b border-line bg-surface px-4 py-3">
        <Button asChild variant="ghost" size="sm">
          <Link to="/">
            <ArrowLeft className="size-3.5" aria-hidden /> Projects
          </Link>
        </Button>
        <BookOpen className="size-4 text-accent" aria-hidden />
        <h1 className="text-[15px] font-semibold">Engine reference</h1>
      </header>
      <main className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-6">
        <p className="max-w-3xl text-sm text-muted">
          Every formula the engine uses, every capacity and latency entry with its source, the
          pricing snapshot and the assumptions register. Each number in a result links back to
          these.
        </p>
        {reference.isPending ? (
          <div className="flex flex-col gap-3" role="status" aria-label="Loading the reference">
            <Skeleton className="h-9 w-80" />
            <Skeleton className="h-48" />
            <Skeleton className="h-48" />
          </div>
        ) : reference.isError ? (
          <EmptyState
            icon={<ServerCrash className="size-6" />}
            title="Could not load the reference"
            action={<Button onClick={() => void reference.refetch()}>Retry</Button>}
          >
            {reference.error.message}
          </EmptyState>
        ) : (
          <EngineReference
            data={reference.data}
            query={query}
            onQuery={(q) => setParams(q ? { q } : {}, { replace: true })}
          />
        )}
      </main>
    </div>
  );
}
