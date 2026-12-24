// The app-side hard cap (T-16): no paid attempt is sent unless its upper-bound reservation fits.
// In-memory stand-in for module 08's ledger port: it is per process, so the shared ledger replaces it (JOB-03).

export interface BudgetSummary {
  capMicroUsd: number;
  committedMicroUsd: number;
  openReservations: number;
}

export interface Budget {
  /** Reserves the amount if it fits; null means blocked. Synchronous, so concurrent callers cannot overshoot. */
  reserve(amountMicroUsd: number): string | null;
  /** Replaces the reservation with the known cost; `null` (unknown) keeps the full reservation. */
  settle(id: string, actualMicroUsd: number | null): void;
  /** Drops a reservation whose attempt was never charged. */
  release(id: string): void;
  summary(): BudgetSummary;
}

export function createMemoryBudget(capUsd: number): Budget {
  const capMicroUsd = Math.round(capUsd * 1_000_000);
  const open = new Map<string, number>();
  let settled = 0;
  let next = 0;
  const committed = () => settled + [...open.values()].reduce((a, b) => a + b, 0);

  return {
    reserve(amount) {
      if (!Number.isSafeInteger(amount) || amount < 0)
        throw new RangeError('bad reservation amount');
      if (committed() + amount > capMicroUsd) return null;
      const id = `res_${++next}`;
      open.set(id, amount);
      return id;
    },
    settle(id, actual) {
      const reserved = open.get(id);
      if (reserved === undefined) return;
      open.delete(id);
      settled += actual ?? reserved;
    },
    release(id) {
      open.delete(id);
    },
    summary: () => ({ capMicroUsd, committedMicroUsd: committed(), openReservations: open.size }),
  };
}
