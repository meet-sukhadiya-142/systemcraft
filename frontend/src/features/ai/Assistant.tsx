import { Sparkles } from 'lucide-react';
import { lazy, Suspense } from 'react';
import { Button, Tooltip } from '@/shared/ui';
import type { AssistantPanelProps } from './AssistantPanel';
import { useAssistant } from './store';

const Panel = lazy(() => import('./AssistantPanel').then((m) => ({ default: m.AssistantPanel })));

/** The panel's code loads when it is first opened. */
export function Assistant(props: AssistantPanelProps) {
  const open = useAssistant((s) => s.open);
  if (!open) return null;
  return (
    <Suspense fallback={null}>
      <Panel {...props} />
    </Suspense>
  );
}

/** The Assistant is the product's main feature, so its button is the one filled button in the header. */
export function AssistantButton() {
  const { open, set } = useAssistant();
  return (
    <Tooltip content="Ask about the design, or draft one from a description">
      <Button
        variant={open ? 'secondary' : 'primary'}
        size="sm"
        aria-label="Assistant"
        aria-pressed={open}
        className="h-8 gap-1.5"
        onClick={() => set({ open: !open, view: 'assistant' })}
      >
        <Sparkles className="h-3.5 w-3.5" aria-hidden />
        <span className="hidden sm:inline">AI Assistant</span>
      </Button>
    </Tooltip>
  );
}
