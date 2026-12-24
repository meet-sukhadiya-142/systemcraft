import { Columns3 } from 'lucide-react';
import { Button } from '@/shared/ui';
import { openCompare, useOptions } from './options';

/** Opens the comparison of the options chosen so far. */
export function CompareButton() {
  const count = useOptions((s) => s.picked.length);
  return (
    <Button size="sm" variant="ghost" onClick={openCompare}>
      <Columns3 className="size-3.5" aria-hidden /> Compare{count > 0 ? ` (${count})` : ''}
    </Button>
  );
}
