import { Bot } from 'lucide-react';

export const SIMULATED_AI_TEXT =
  'Simulated AI — responses are synthetic and are not evidence of model quality';

/** CONTRACTS §5.2: shown on every page while `/api/meta` reports `aiMode: "simulated"`. */
export function SimulatedAiBanner() {
  return (
    <div
      role="note"
      aria-label="Simulated AI"
      className="flex items-center justify-center gap-2 border-b border-amber-300 bg-amber-50 px-4 py-1.5 text-sm font-medium text-amber-950"
    >
      <Bot aria-hidden className="size-4" />
      <span>{SIMULATED_AI_TEXT}</span>
    </div>
  );
}
